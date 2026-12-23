import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { record } from '@/lib/audit';
import { db, transaction } from '@/lib/db';
import { suggestType } from '@/lib/jev';

export const MAX_PHOTOS = 3;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const DAILY_LIMIT = 10;

const uploadDir = () => process.env.UPLOAD_DIR ?? '/data/uploads';

export type Photo = { id: string; type: 'image/jpeg' | 'image/png'; data: Buffer };

/** Reads an upload, judging its kind by its first bytes and not by its name. */
export function toPhoto(data: Buffer): Photo | null {
  if (data.length > MAX_PHOTO_BYTES) return null;
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return { id: randomUUID(), type: 'image/jpeg', data };
  if (data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return { id: randomUUID(), type: 'image/png', data };
  return null;
}

export async function wardAt(lng: number, lat: number) {
  const [row] = await db()<{ code: string }[]>`
    SELECT code FROM wards WHERE ST_Intersects(boundary, ST_SetSRID(ST_Point(${lng}, ${lat}), 4326))
     ORDER BY code LIMIT 1`;
  return row?.code ?? null;
}

type NewComplaint = {
  /** A citizen filing for themselves, or an officer registering a walk-in or caller. */
  by:
    | { citizenId: string }
    | { officer: { id: string; staffId: string }; source: 'walk_in' | 'phone'; callerName: string | null; callerPhone: string | null };
  description: string | null;
  lng: number;
  lat: number;
  accuracy: number | null;
  ward: string;
  photos: Photo[];
  address: string;
};

export async function fileComplaint(c: NewComplaint) {
  await mkdir(uploadDir(), { recursive: true });
  const paths = c.photos.map((p) => `${uploadDir()}/${p.id}`);
  try {
    await Promise.all(c.photos.map((p, i) => writeFile(paths[i], p.data)));
    const filed = await transaction(async (sql) => {
      const officer = 'officer' in c.by ? c.by : null;
      const citizenId = 'citizenId' in c.by ? c.by.citizenId : null;
      if (citizenId) {
        // Holding the citizen's row stops two submissions from both passing the limit.
        await sql`SELECT 1 FROM users WHERE id = ${citizenId} FOR UPDATE`;
        const [{ today }] = await sql<{ today: number }[]>`
          SELECT count(*)::int AS today FROM complaints
           WHERE citizen_id = ${citizenId} AND created_at > now() - interval '1 day'`;
        if (today >= DAILY_LIMIT) return null;
      }

      const [row] = await sql<{ id: string; tracking_number: string }[]>`
        INSERT INTO complaints (tracking_number, citizen_id, description, location, accuracy_m, ward, suggestion,
                                source, registered_by, caller_name, caller_phone)
        VALUES ('WP-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('tracking_numbers')::text, 6, '0'),
                ${citizenId}, ${c.description}, ST_SetSRID(ST_Point(${c.lng}, ${c.lat}), 4326),
                ${c.accuracy}, ${c.ward}::ward_code, ${process.env.OPENROUTER_API_KEY ? 'pending' : 'off'},
                ${officer?.source ?? 'online'}, ${officer?.officer.id ?? null}, ${officer?.callerName ?? null},
                ${officer?.callerPhone ?? null})
        RETURNING id, tracking_number`;
      for (const p of c.photos) {
        await sql`INSERT INTO complaint_photos (id, complaint_id, content_type, bytes, sha256)
                  VALUES (${p.id}, ${row.id}, ${p.type}, ${p.data.length}, ${createHash('sha256').update(p.data).digest()})`;
      }
      await record(sql, {
        actor: officer ? officer.officer : { id: citizenId!, staffId: 'citizen' },
        action: officer ? 'complaint_registered' : 'complaint_filed',
        target: row.tracking_number,
        new: { ward: c.ward, photos: c.photos.length, ...(officer && { source: officer.source }) },
        address: c.address,
      });
      return { id: row.id, trackingNumber: row.tracking_number };
    });
    if (!filed) await Promise.all(paths.map((p) => rm(p, { force: true })));
    return filed;
  } catch (error) {
    await Promise.all(paths.map((p) => rm(p, { force: true })));
    throw error;
  }
}

/** Asks the decision model for the type and notes its answer. The complaint stands either way. */
export async function addSuggestion(complaintId: string) {
  if (!process.env.OPENROUTER_API_KEY) return;
  const sql = db();
  try {
    const [c] = await sql<{ tracking_number: string; description: string | null }[]>`
      SELECT tracking_number, description FROM complaints WHERE id = ${complaintId}`;
    const rows = await sql<{ id: string; content_type: string }[]>`
      SELECT id, content_type FROM complaint_photos WHERE complaint_id = ${complaintId} ORDER BY id`;
    const photos = await Promise.all(
      rows.map(async (p) => `data:${p.content_type};base64,${(await readFile(`${uploadDir()}/${p.id}`)).toString('base64')}`),
    );
    const types = await sql<{ code: string; name: string; category: string }[]>`
      SELECT t.code, t.name, c.name AS category FROM complaint_types t JOIN categories c ON c.code = t.category ORDER BY t.code`;

    const answer = await suggestType({ description: c.description, photos, types: [...types] });
    await transaction(async (tx) => {
      await tx`UPDATE complaints SET suggestion = ${answer.type ? 'done' : 'unclear'}, suggested_type = ${answer.type},
                 suggestion_confidence = ${answer.confidence}, suggestion_model = ${answer.model},
                 suggested_severity = ${answer.severity}, urgency = ${answer.urgency},
                 urgency_model = ${answer.urgency === null ? null : answer.model}
               WHERE id = ${complaintId}`;
      await record(tx, {
        actor: null, action: 'type_suggested', target: c.tracking_number,
        new: { type: answer.type, confidence: answer.confidence, severity: answer.severity, urgency: answer.urgency, model: answer.model },
      });
    });
  } catch (error) {
    console.error('type suggestion failed:', (error as Error).message);
    await sql`UPDATE complaints SET suggestion = 'failed' WHERE id = ${complaintId} AND suggestion = 'pending'`;
  }
}
