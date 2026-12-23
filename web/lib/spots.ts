// Repeat complaint spot clustering (AI10, W4, D86). Works offline with PostGIS and enriches with embeddings when present.
import { db } from '@/lib/db';

export const SPOT_WINDOWS = ['30d', '90d', 'all'] as const;
export type SpotWindow = (typeof SPOT_WINDOWS)[number];

export const MAX_SPOTS = 50;
export const MAX_CASES_PER_SPOT = 5;

export type SpotCaseItem = {
  id: string;
  tracking_number: string;
  status: string;
  type: string | null;
  suggested_type: string | null;
  department: string | null;
  description: string | null;
  created_at: Date;
  overdue: boolean;
  lng: number;
  lat: number;
};

export type RepeatSpot = {
  spot_id: string;
  ward: string;
  dominant_type: string | null;
  dominant_suggested_type: string | null;
  dominant_department: string | null;
  total_count: number;
  active_count: number;
  overdue_count: number;
  centroid_lng: number;
  centroid_lat: number;
  radius_m: number;
  match_methods: Array<'spatial_type' | 'vector_spatial'>;
  max_similarity: number | null;
  first_seen: Date;
  last_seen: Date;
  cases: SpotCaseItem[];
};

export type RepeatSpotList = {
  spots: RepeatSpot[];
  totalSpots: number;
  activeSpots: number;
  totalComplaintsInSpots: number;
};

type RawSpotRow = SpotCaseItem & {
  ward: string;
  spatial_cid: number | null;
};

type PairRow = {
  a_id: string;
  b_id: string;
  match_method: 'spatial_type' | 'vector_spatial';
  similarity: number | null;
};

function haversineMeters(lng1: number, lat1: number, lng2: number, lat2: number): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

function mostFrequent(values: Array<string | null>): string | null {
  const counts = new Map<string, number>();
  for (const v of values) {
    if (!v) continue;
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [value, count] of counts) {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

/**
 * Finds repeat complaint spots in `wards` within `window` (`30d`, `90d`, or `all`).
 * Uses PostGIS DBSCAN (50 m in EPSG:32643, same effective type, minpoints = 2) and merges
 * `complaint_duplicate_candidates` / vector-spatial matches (`<= 150 m`, cosine `>= 0.72`).
 */
export async function listRepeatSpots(wards: string[], window: SpotWindow = '90d'): Promise<RepeatSpotList> {
  if (wards.length === 0) {
    return { spots: [], totalSpots: 0, activeSpots: 0, totalComplaintsInSpots: 0 };
  }
  const days = window === '30d' ? 30 : window === '90d' ? 90 : null;
  const sql = db();

  const rows = await sql<RawSpotRow[]>`
    SELECT c.id::text AS id,
           c.tracking_number,
           c.status::text AS status,
           c.ward::text AS ward,
           c.type::text AS type,
           c.suggested_type::text AS suggested_type,
           c.department::text AS department,
           left(c.description, 160) AS description,
           c.created_at,
           (c.status NOT IN ('rejected', 'closed') AND c.deadline_at IS NOT NULL AND (c.overdue_at IS NOT NULL OR c.deadline_at <= now())) AS overdue,
           ST_X(c.location) AS lng,
           ST_Y(c.location) AS lat,
           ST_ClusterDBSCAN(ST_Transform(c.location, 32643), eps := 50, minpoints := 2)
             OVER (PARTITION BY c.ward, coalesce(c.type::text, c.suggested_type::text, '_unknown')) AS spatial_cid
      FROM complaints c
     WHERE c.ward = ANY(${wards}::ward_code[])
       AND c.status <> 'rejected'
       AND (${days}::integer IS NULL OR c.created_at >= now() - make_interval(days => ${days ?? 0}))
     ORDER BY c.created_at DESC, c.id DESC`;

  if (rows.length < 2) {
    return { spots: [], totalSpots: 0, activeSpots: 0, totalComplaintsInSpots: 0 };
  }

  const ids = rows.map((r) => r.id);
  const [candPairs, embPairs] = await Promise.all([
    sql<PairRow[]>`
      SELECT cdc.complaint_id::text AS a_id,
             cdc.candidate_id::text AS b_id,
             cdc.match_method,
             cdc.similarity
        FROM complaint_duplicate_candidates cdc
        JOIN complaints c1 ON c1.id = cdc.complaint_id
        JOIN complaints c2 ON c2.id = cdc.candidate_id
       WHERE cdc.complaint_id = ANY(${ids}::bigint[])
         AND cdc.candidate_id = ANY(${ids}::bigint[])
         AND c1.ward = c2.ward`,
    sql<PairRow[]>`
      SELECT c1.id::text AS a_id,
             c2.id::text AS b_id,
             'vector_spatial'::text AS match_method,
             (1 - (c1.embedding <=> c2.embedding))::real AS similarity
        FROM complaints c1
        JOIN complaints c2 ON c2.id > c1.id
       WHERE c1.ward = ANY(${wards}::ward_code[])
         AND c2.ward = c1.ward
         AND c1.id = ANY(${ids}::bigint[])
         AND c2.id = ANY(${ids}::bigint[])
         AND c1.embedding IS NOT NULL
         AND c2.embedding IS NOT NULL
         AND ST_DWithin(c1.location::geography, c2.location::geography, 150)
         AND (1 - (c1.embedding <=> c2.embedding)) >= 0.72`,
  ]);

  const parent = new Map<string, string>(rows.map((r) => [r.id, r.id]));
  const find = (x: string): string => {
    let p = parent.get(x)!;
    while (p !== parent.get(p)!) p = parent.get(p)!;
    let cur = x;
    while (cur !== p) {
      const next = parent.get(cur)!;
      parent.set(cur, p);
      cur = next;
    }
    return p;
  };
  const unite = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };

  // 1. Merge PostGIS spatial DBSCAN clusters (same ward + effective type, <= 50m).
  const spatialGroups = new Map<string, string>();
  const spatialClusterRoots = new Set<string>();
  for (const r of rows) {
    if (r.spatial_cid === null) continue;
    const key = `${r.ward}|${r.type ?? r.suggested_type ?? '_unknown'}|${r.spatial_cid}`;
    const first = spatialGroups.get(key);
    if (first) unite(first, r.id);
    else spatialGroups.set(key, r.id);
    spatialClusterRoots.add(r.id);
  }

  // 2. Merge semantic/duplicate pairs within the same ward (vector_spatial <= 150m or spatial_type).
  const pairMethods = new Map<string, Set<'spatial_type' | 'vector_spatial'>>();
  const pairMaxSim = new Map<string, number>();
  for (const p of [...candPairs, ...embPairs]) {
    unite(p.a_id, p.b_id);
  }

  const byRoot = new Map<string, RawSpotRow[]>();
  for (const r of rows) {
    const root = find(r.id);
    let list = byRoot.get(root);
    if (!list) {
      list = [];
      byRoot.set(root, list);
    }
    list.push(r);
  }

  for (const p of [...candPairs, ...embPairs]) {
    const root = find(p.a_id);
    let methods = pairMethods.get(root);
    if (!methods) {
      methods = new Set();
      pairMethods.set(root, methods);
    }
    methods.add(p.match_method);
    if (typeof p.similarity === 'number') {
      const prev = pairMaxSim.get(root);
      if (prev === undefined || p.similarity > prev) pairMaxSim.set(root, p.similarity);
    }
  }

  const spots: RepeatSpot[] = [];
  for (const [root, members] of byRoot) {
    if (members.length < 2) continue;

    const sortedCases = [...members].sort((a, b) => {
      const aActive = a.status !== 'closed' ? 1 : 0;
      const bActive = b.status !== 'closed' ? 1 : 0;
      if (aActive !== bActive) return bActive - aActive;
      return b.created_at.getTime() - a.created_at.getTime();
    });

    const centroidLng = members.reduce((sum, m) => sum + m.lng, 0) / members.length;
    const centroidLat = members.reduce((sum, m) => sum + m.lat, 0) / members.length;
    const radiusM = Math.round(
      Math.max(...members.map((m) => haversineMeters(centroidLng, centroidLat, m.lng, m.lat))),
    );

    const methods = new Set<'spatial_type' | 'vector_spatial'>(pairMethods.get(root) ?? []);
    if (members.some((m) => m.spatial_cid !== null && spatialClusterRoots.has(m.id))) {
      methods.add('spatial_type');
    }

    const oldest = [...members].sort((a, b) => a.created_at.getTime() - b.created_at.getTime() || Number(a.id) - Number(b.id))[0];
    const firstSeen = new Date(Math.min(...members.map((m) => m.created_at.getTime())));
    const lastSeen = new Date(Math.max(...members.map((m) => m.created_at.getTime())));

    spots.push({
      spot_id: `SPOT-${oldest.tracking_number}`,
      ward: members[0].ward,
      dominant_type: mostFrequent(members.map((m) => m.type)),
      dominant_suggested_type: mostFrequent(members.map((m) => m.suggested_type)),
      dominant_department: mostFrequent(members.map((m) => m.department)),
      total_count: members.length,
      active_count: members.filter((m) => m.status !== 'closed').length,
      overdue_count: members.filter((m) => m.overdue).length,
      centroid_lng: centroidLng,
      centroid_lat: centroidLat,
      radius_m: radiusM,
      match_methods: Array.from(methods),
      max_similarity: pairMaxSim.get(root) ?? null,
      first_seen: firstSeen,
      last_seen: lastSeen,
      cases: sortedCases.slice(0, MAX_CASES_PER_SPOT).map(({ ward: _w, spatial_cid: _s, ...c }) => c),
    });
  }

  spots.sort((a, b) => {
    if ((a.active_count > 0) !== (b.active_count > 0)) return b.active_count - a.active_count;
    if (a.total_count !== b.total_count) return b.total_count - a.total_count;
    if (a.overdue_count !== b.overdue_count) return b.overdue_count - a.overdue_count;
    return b.last_seen.getTime() - a.last_seen.getTime();
  });

  return {
    spots: spots.slice(0, MAX_SPOTS),
    totalSpots: spots.length,
    activeSpots: spots.filter((s) => s.active_count > 0).length,
    totalComplaintsInSpots: spots.reduce((sum, s) => sum + s.total_count, 0),
  };
}
