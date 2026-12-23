// What the Complaint Officer sees and does. Every query is limited to the officer's wards.
import { record } from '@/lib/audit';
import { db, transaction } from '@/lib/db';

export const TABS = {
  queue: ['filed', 'returned'],
  held: ['on_hold'],
  flagged: ['flagged'],
  assigned: ['assigned'],
} as const;
export type Tab = keyof typeof TABS;
export const CO_PAGE_SIZE = 50;

export const SEVERITIES = ['low', 'medium', 'high'] as const;
export const FLAG_REASONS = ['spam', 'duplicate', 'other_agency', 'other'] as const;
export const EMERGENCY_SERVICES = ['1916', '112', '101', '100', '108'] as const;

export type DuplicateCandidateInfo = {
  candidate_id: string;
  tracking_number: string;
  status: string;
  type: string | null;
  suggested_type: string | null;
  description: string | null;
  distance_m: number;
  similarity: number | null;
  match_method: 'vector_spatial' | 'spatial_type';
};

export type CaseRow = {
  id: string;
  tracking_number: string;
  status: string;
  source: 'online' | 'walk_in' | 'phone';
  description: string | null;
  description_en: string | null;
  ward: string;
  lng: number;
  lat: number;
  accuracy_m: number | null;
  created_at: Date;
  phone: string | null;
  caller_name: string | null;
  suggestion: string;
  suggested_type: string | null;
  suggested_severity: (typeof SEVERITIES)[number] | null;
  suggested_deadline_urgent: boolean | null;
  urgency: number | null;
  urgency_model: string | null;
  priority_score: number;
  priority_override: (typeof SEVERITIES)[number] | null;
  priority_override_reason: string | null;
  repeat_count: number;
  duplicate_count: number;
  type: string | null;
  severity: string | null;
  officer: string | null;
  deadline_at: Date | null;
  deadline_hours: number | null;
  deadline_urgent: boolean;
  overdue_at: Date | null;
  overdue: boolean;
  time_left_seconds: number | null;
  hold_reason: string | null;
  return_reason: string | null;
  ward_return_reason: string | null;
  flag_reason: (typeof FLAG_REASONS)[number] | null;
  flag_note: string | null;
  ai_flag_status: string;
  ai_emergency: boolean;
  ai_emergency_reason: string | null;
  ai_other_agency: boolean;
  ai_other_agency_name: string | null;
  ai_other_agency_reason: string | null;
  emergency_referred_at: Date | null;
  emergency_service: string | null;
  emergency_note: string | null;
  emergency_referred_by_label: string | null;
  rule_match_status: string;
  duplicate_candidates: DuplicateCandidateInfo[];
  photos: string[];
};

/** Most urgent first by combined priority score (AI15, D60); unrated cases follow, ordered by DB facts. */
export async function listCases(wards: string[], tab: Tab, page = 1) {
  const safePage = Math.max(1, Math.floor(page));
  const offset = (safePage - 1) * CO_PAGE_SIZE;
  const sql = db();
  const rows = await sql<Omit<CaseRow, 'duplicate_candidates'>[]>`
    SELECT c.id, c.tracking_number, c.status, c.source, c.description, c.description_en, c.ward::text AS ward,
           ST_X(c.location) AS lng, ST_Y(c.location) AS lat, c.accuracy_m, c.created_at,
           coalesce(c.caller_phone, u.whatsapp_number) AS phone, c.caller_name,
           c.suggestion, c.suggested_type, c.suggested_severity, c.suggested_deadline_urgent,
           c.urgency, c.urgency_model,
           prio.priority_score, c.priority_override::text AS priority_override, c.priority_override_reason,
           c.repeat_count, c.duplicate_count,
           c.type, c.severity, o.staff_id || ' · ' || o.name AS officer,
           c.deadline_at, c.deadline_hours, c.deadline_urgent, c.overdue_at,
           (c.status NOT IN ('rejected', 'closed') AND c.deadline_at IS NOT NULL AND (c.overdue_at IS NOT NULL OR c.deadline_at <= now())) AS overdue,
           case_time_left_seconds(c.status, c.deadline_at) AS time_left_seconds,
           c.hold_reason, c.return_reason, c.ward_return_reason, c.flag_reason, c.flag_note,
           c.ai_flag_status::text AS ai_flag_status, c.ai_emergency, c.ai_emergency_reason,
           c.ai_other_agency, c.ai_other_agency_name, c.ai_other_agency_reason,
           c.emergency_referred_at, c.emergency_service, c.emergency_note,
           CASE WHEN er.id IS NOT NULL THEN er.staff_id || ' · ' || er.name ELSE NULL END AS emergency_referred_by_label,
           c.rule_match_status::text AS rule_match_status
      FROM complaints c
      CROSS JOIN LATERAL (
        SELECT case_priority_score(c.urgency, c.priority_override, c.status, c.deadline_at, c.deadline_hours, c.repeat_count, c.duplicate_count) AS priority_score
      ) prio
      LEFT JOIN users u ON u.id = c.citizen_id
      LEFT JOIN users o ON o.id = c.officer_id
      LEFT JOIN users er ON er.id = c.emergency_referred_by
     WHERE c.ward = ANY(${wards}::ward_code[]) AND c.status = ANY(${[...TABS[tab]]}::complaint_status[])
     ORDER BY (c.status NOT IN ('rejected', 'closed') AND c.deadline_at IS NOT NULL AND (c.overdue_at IS NOT NULL OR c.deadline_at <= now())) DESC,
              CASE c.priority_override WHEN 'high' THEN 2 WHEN 'low' THEN 0 ELSE 1 END DESC,
              (c.urgency IS NOT NULL OR c.priority_override IS NOT NULL) DESC,
              prio.priority_score DESC,
              c.deadline_at ASC NULLS LAST,
              c.created_at ASC
     LIMIT ${CO_PAGE_SIZE} OFFSET ${offset}`;

  const byCase = new Map<string, DuplicateCandidateInfo[]>();
  const photosByCase = new Map<string, string[]>();
  if (rows.length > 0) {
    const caseIds = rows.map((r) => r.id);
    const [dupRows, photoRows] = await Promise.all([
      sql<(DuplicateCandidateInfo & { complaint_id: string })[]>`
        SELECT cdc.complaint_id::text AS complaint_id,
               cdc.candidate_id::text AS candidate_id,
               cand.tracking_number,
               cand.status::text AS status,
               cand.type::text AS type,
               cand.suggested_type::text AS suggested_type,
               left(cand.description, 120) AS description,
               cdc.distance_m,
               cdc.similarity,
               cdc.match_method
          FROM complaint_duplicate_candidates cdc
          JOIN complaints cand ON cand.id = cdc.candidate_id
         WHERE cdc.complaint_id = ANY(${caseIds}::bigint[])
         ORDER BY cdc.similarity DESC NULLS LAST, cdc.distance_m ASC`,
      sql<{ complaint_id: string; id: string }[]>`
        SELECT complaint_id::text AS complaint_id, id::text AS id
          FROM complaint_photos
         WHERE complaint_id = ANY(${caseIds}::bigint[])
           AND kind = 'complaint'
         ORDER BY created_at, id`,
    ]);
    for (const { complaint_id, ...cand } of dupRows) {
      const list = byCase.get(complaint_id) ?? [];
      list.push(cand);
      byCase.set(complaint_id, list);
    }
    for (const { complaint_id, id } of photoRows) {
      const list = photosByCase.get(complaint_id) ?? [];
      list.push(id);
      photosByCase.set(complaint_id, list);
    }
  }

  return rows.map((r) => ({
    ...r,
    photos: photosByCase.get(r.id) ?? [],
    duplicate_candidates: byCase.get(r.id) ?? [],
  }));
}

export async function countCases(wards: string[]) {
  const rows = await db()<{ status: string; n: number }[]>`
    SELECT status::text AS status, count(*)::int AS n FROM complaints WHERE ward = ANY(${wards}::ward_code[]) GROUP BY 1`;
  const of = new Map(rows.map((r) => [r.status, r.n]));
  return Object.fromEntries(
    Object.entries(TABS).map(([tab, statuses]) => [tab, statuses.reduce((sum, s) => sum + (of.get(s) ?? 0), 0)]),
  ) as Record<Tab, number>;
}

export type Officer = { id: string; label: string; department: string; open: number; metres: number | null };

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

/**
 * Field officers who cover each case's ward, in the order to offer them: fewest open cases,
 * then the one with an open case nearest to this one.
 */
export async function officersFor(caseIds: string[]) {
  if (caseIds.length === 0) return {} as Record<string, Officer[]>;
  const sql = db();
  const targetCases = await sql<{ id: string; ward: string; lng: number; lat: number }[]>`
    SELECT id::text AS id, ward::text AS ward, ST_X(location) AS lng, ST_Y(location) AS lat
      FROM complaints
     WHERE id = ANY(${caseIds}::bigint[])`;
  if (targetCases.length === 0) return {} as Record<string, Officer[]>;

  const wards = [...new Set(targetCases.map((tc) => tc.ward))];
  const eligibleRows = await sql<{
    id: string;
    staff_id: string;
    label: string;
    department: string;
    ward: string;
  }[]>`
    SELECT DISTINCT u.id::text AS id,
           u.staff_id,
           u.staff_id || ' · ' || u.name AS label,
           u.department::text AS department,
           w.ward::text AS ward
      FROM user_wards w
      JOIN users u ON u.id = w.user_id
     WHERE w.ward = ANY(${wards}::ward_code[])
       AND u.role = 'field_officer'
       AND u.active`;
  if (eligibleRows.length === 0) return {} as Record<string, Officer[]>;

  const officerIds = [...new Set(eligibleRows.map((o) => o.id))];
  const openCoordRows = await sql<{ id: string; officer_id: string; lng: number; lat: number }[]>`
    SELECT id::text AS id, officer_id::text AS officer_id, ST_X(location) AS lng, ST_Y(location) AS lat
      FROM complaints
     WHERE officer_id = ANY(${officerIds}::bigint[])
       AND status IN ('assigned','inspected','approved','completion_review')`;

  const openCoordsByOfficer = new Map<string, { id: string; lng: number; lat: number }[]>();
  const openOwnerByCaseId = new Map<string, string>();
  for (const row of openCoordRows) {
    let list = openCoordsByOfficer.get(row.officer_id);
    if (!list) {
      list = [];
      openCoordsByOfficer.set(row.officer_id, list);
    }
    list.push({ id: row.id, lng: row.lng, lat: row.lat });
    openOwnerByCaseId.set(row.id, row.officer_id);
  }

  type EligibleOfficer = (typeof eligibleRows)[number];
  const officersByWard = new Map<string, EligibleOfficer[]>();
  for (const o of eligibleRows) {
    let list = officersByWard.get(o.ward);
    if (!list) {
      list = [];
      officersByWard.set(o.ward, list);
    }
    list.push(o);
  }

  const byCase: Record<string, Officer[]> = {};
  for (const tc of targetCases) {
    const wardOfficers = officersByWard.get(tc.ward);
    if (!wardOfficers || wardOfficers.length === 0) continue;
    const excludedOwner = openOwnerByCaseId.get(tc.id);
    const list: (Officer & { staff_id: string })[] = wardOfficers.map((eo) => {
      const coords = openCoordsByOfficer.get(eo.id);
      const rawOpen = coords?.length ?? 0;
      const open = excludedOwner === eo.id ? Math.max(0, rawOpen - 1) : rawOpen;
      let metres: number | null = null;
      if (coords && open > 0) {
        let best = Infinity;
        for (const pt of coords) {
          if (pt.id === tc.id) continue;
          const d = haversineMeters(tc.lng, tc.lat, pt.lng, pt.lat);
          if (d < best) best = d;
        }
        if (best !== Infinity) metres = best;
      }
      return {
        id: eo.id,
        label: eo.label,
        department: eo.department,
        open,
        metres,
        staff_id: eo.staff_id,
      };
    });
    list.sort((a, b) => {
      if (a.open !== b.open) return a.open - b.open;
      const am = a.metres ?? Infinity;
      const bm = b.metres ?? Infinity;
      if (am !== bm) return am - bm;
      return a.staff_id < b.staff_id ? -1 : a.staff_id > b.staff_id ? 1 : 0;
    });
    byCase[tc.id] = list.map(({ staff_id: _s, ...officer }) => officer);
  }
  return byCase;
}

type Actor = { id: string; staffId: string; wards: { code: string }[] };
type Locked = {
  tracking_number: string;
  status: string;
  ward: string;
  created_at: Date;
  ai_emergency: boolean;
  ai_other_agency: boolean;
  suggested_type: string | null;
  type: string | null;
  suggested_deadline_urgent: boolean | null;
};

/** Runs `change` on a case in the officer's wards, if it is in one of the `from` states. */
function onCase<T>(actor: Actor, caseId: string, from: readonly string[], change: (sql: Parameters<Parameters<typeof transaction>[0]>[0], c: Locked) => Promise<T>, fallback: T): Promise<T> {
  if (!/^\d+$/.test(caseId)) return Promise.resolve(fallback);
  return transaction(async (sql) => {
    const [c] = await sql<Locked[]>`
      SELECT tracking_number, status, ward::text AS ward, created_at, ai_emergency, ai_other_agency,
             suggested_type::text AS suggested_type, type::text AS type, suggested_deadline_urgent FROM complaints
       WHERE id = ${caseId} AND ward = ANY(${actor.wards.map((w) => w.code)}::ward_code[]) FOR UPDATE`;
    return c && from.includes(c.status) ? change(sql, c) : fallback;
  });
}

type Assignment = { type: string; department: string; severity: string; officerId: string; deadlineUrgent?: boolean };

/** Confirms what the case is and gives it to a field officer, with its own copy of the rules for that type. */
export function assignCase(actor: Actor, caseId: string, a: Assignment, address: string) {
  return onCase(actor, caseId, TABS.queue, async (sql, c) => {
    const [type] = await sql<{ deadline_hours: number; checklist: string[] }[]>`
      SELECT t.deadline_hours, cat.checklist FROM complaint_types t JOIN categories cat ON cat.code = t.category
       WHERE t.code::text = ${a.type}`;
    const [officer] = await sql<{ staff_id: string }[]>`
      SELECT u.staff_id FROM users u JOIN user_wards w ON w.user_id = u.id
       WHERE u.id::text = ${a.officerId} AND u.role = 'field_officer' AND u.active
         AND u.department::text = ${a.department} AND w.ward = ${c.ward}::ward_code`;
    if (!type || !officer || !(SEVERITIES as readonly string[]).includes(a.severity)) return { ok: false, typeChanged: false };

    const deadlineUrgent = Boolean(a.deadlineUrgent);
    const effectiveHours = deadlineUrgent ? Math.max(1, Math.floor(type.deadline_hours / 2)) : type.deadline_hours;

    // The deadline counts from filing (K2), and re-assignment clears overdue_at only if the new deadline is still ahead (D51).
    await sql`UPDATE complaints SET status = 'assigned', type = ${a.type}::complaint_type_code,
                department = ${a.department}::department_code, severity = ${a.severity}::severity,
                officer_id = ${a.officerId}, assigned_at = now(), checklist = ${type.checklist},
                deadline_hours = ${effectiveHours}, deadline_urgent = ${deadlineUrgent},
                deadline_at = created_at + make_interval(hours => ${effectiveHours}),
                overdue_at = CASE
                  WHEN created_at + make_interval(hours => ${effectiveHours}) > now() THEN NULL
                  ELSE overdue_at
                END,
                hold_reason = NULL, return_reason = NULL, ward_return_reason = NULL
              WHERE id = ${caseId}`;
    await record(sql, {
      actor, action: 'case_assigned', target: c.tracking_number, address,
      new: {
        type: a.type,
        department: a.department,
        severity: a.severity,
        officer: officer.staff_id,
        deadline_hours: effectiveHours,
        ...(deadlineUrgent && { deadline_urgent: true }),
        ...(c.suggested_deadline_urgent !== null && { suggested_deadline_urgent: c.suggested_deadline_urgent }),
      },
    });
    return { ok: true, typeChanged: a.type !== (c.type ?? c.suggested_type) };
  }, { ok: false, typeChanged: false });
}

export function holdCase(actor: Actor, caseId: string, reason: string, address: string) {
  return onCase(actor, caseId, TABS.queue, async (sql, c) => {
    await sql`UPDATE complaints SET status = 'on_hold', hold_reason = ${reason} WHERE id = ${caseId}`;
    await record(sql, { actor, action: 'case_held', target: c.tracking_number, new: { reason }, address });
    return true;
  }, false);
}

export function resumeCase(actor: Actor, caseId: string, address: string) {
  return onCase(actor, caseId, TABS.held, async (sql, c) => {
    await sql`UPDATE complaints SET status = 'filed' WHERE id = ${caseId}`;
    await record(sql, { actor, action: 'case_resumed', target: c.tracking_number, address });
    return true;
  }, false);
}

/** The officer cannot close a case. Flagging hands it to the Ward Officer. */
export function flagCase(actor: Actor, caseId: string, reason: string, note: string, address: string) {
  return onCase(actor, caseId, [...TABS.queue, ...TABS.held], async (sql, c) => {
    if (!(FLAG_REASONS as readonly string[]).includes(reason)) return false;
    const [{ has_dup }] = await sql<{ has_dup: boolean }[]>`
      SELECT EXISTS(SELECT 1 FROM complaint_duplicate_candidates WHERE complaint_id = ${caseId}) AS has_dup`;
    const aiFlagged =
      (reason === 'duplicate' && has_dup) ||
      (reason === 'other_agency' && c.ai_other_agency) ||
      (reason === 'other' && c.ai_emergency);

    await sql`UPDATE complaints SET status = 'flagged', flag_reason = ${reason}::flag_reason, flag_note = ${note}
              WHERE id = ${caseId}`;
    await record(sql, {
      actor,
      action: 'case_flagged',
      target: c.tracking_number,
      new: { reason, note, ai_flagged: aiFlagged },
      address,
    });
    return true;
  }, false);
}

/** Logs an emergency referral to 1916 or emergency services without closing or changing case status (K3, D54). */
export function referEmergency(actor: Actor, caseId: string, service: string, note: string, address: string) {
  return onCase(actor, caseId, [...TABS.queue, ...TABS.held], async (sql, c) => {
    if (!(EMERGENCY_SERVICES as readonly string[]).includes(service) || !note.trim()) return false;
    await sql`
      UPDATE complaints
         SET emergency_referred_at = now(),
             emergency_referred_by = ${actor.id},
             emergency_service = ${service},
             emergency_note = ${note}
       WHERE id = ${caseId}`;
    await record(sql, {
      actor,
      action: 'emergency_referred',
      target: c.tracking_number,
      new: { service, note, ai_flagged: c.ai_emergency },
      address,
    });
    return true;
  }, false);
}
