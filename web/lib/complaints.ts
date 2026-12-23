import { createHash } from 'node:crypto';
import { record } from '@/lib/audit';
import { db, transaction } from '@/lib/db';
import { analyzeFlags } from '@/lib/flags';
import { suggestType } from '@/lib/jev';
import { containsDevanagari, hasOpenRouterKey, translateToEnglish } from '@/lib/openrouter';
import { MAX_PHOTO_BYTES, MAX_PHOTOS, type Photo, readPhotoDataUrlSafe, removePhotoFiles, toPhoto, writePhotos } from '@/lib/photos';
import { matchComplaintRules } from '@/lib/rules';

export { MAX_PHOTO_BYTES, MAX_PHOTOS, toPhoto, type Photo };
const DAILY_LIMIT = 10;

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
  const paths = await writePhotos(c.photos);
  try {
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

      const aiInit = process.env.OPENROUTER_API_KEY ? 'pending' : 'off';
      const [row] = await sql<{ id: string; tracking_number: string }[]>`
        INSERT INTO complaints (tracking_number, citizen_id, description, location, accuracy_m, ward, suggestion, ai_flag_status,
                                rule_match_status, source, registered_by, caller_name, caller_phone)
        VALUES ('WP-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('tracking_numbers')::text, 6, '0'),
                ${citizenId}, ${c.description}, ST_SetSRID(ST_Point(${c.lng}, ${c.lat}), 4326),
                ${c.accuracy}, ${c.ward}::ward_code, ${aiInit}, ${aiInit}, ${aiInit},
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
    if (!filed) await removePhotoFiles(paths);
    return filed;
  } catch (error) {
    await removePhotoFiles(paths);
    throw error;
  }
}

/** Asks the decision model for the type and notes its answer. The complaint stands either way. */
export async function addSuggestion(complaintId: string) {
  if (!hasOpenRouterKey()) return;
  const sql = db();
  try {
    const [c] = await sql<{ tracking_number: string; description: string | null }[]>`
      SELECT tracking_number, description FROM complaints WHERE id = ${complaintId}`;
    if (!c) return;
    const rows = await sql<{ id: string; content_type: string }[]>`
      SELECT id, content_type FROM complaint_photos
       WHERE complaint_id = ${complaintId} AND kind = 'complaint'
       ORDER BY created_at, id`;
    const photos = (await Promise.all(rows.map((p) => readPhotoDataUrlSafe(p.id, p.content_type))))
      .filter((url): url is string => url !== null);
    const types = await sql<{ code: string; name: string; category: string }[]>`
      SELECT t.code, t.name, c.name AS category FROM complaint_types t JOIN categories c ON c.code = t.category ORDER BY t.code`;

    let descriptionEn: string | null = null;
    if (c.description && process.env.JEV_TRANSLATE_MARATHI !== 'false' && containsDevanagari(c.description)) {
      try {
        const translated = await translateToEnglish(c.description);
        descriptionEn = translated.englishText;
        await sql`
          UPDATE complaints
             SET description_en = ${descriptionEn}, translation_model = ${translated.model}
           WHERE id = ${complaintId}`;
      } catch (err) {
        console.error('Marathi translation failed (falling back to original):', err instanceof Error ? err.message : err);
      }
    }

    const answer = await suggestType({ description: descriptionEn ?? c.description, photos, types: [...types] });
    await transaction(async (tx) => {
      await tx`UPDATE complaints SET suggestion = ${answer.type ? 'done' : 'unclear'}, suggested_type = ${answer.type},
                 suggestion_confidence = ${answer.confidence}, suggestion_model = ${answer.model},
                 suggested_severity = ${answer.severity}, urgency = ${answer.urgency},
                 urgency_model = ${answer.urgency === null ? null : answer.model},
                 suggested_deadline_urgent = ${answer.deadlineUrgent}
               WHERE id = ${complaintId}`;
      await record(tx, {
        actor: null, action: 'type_suggested', target: c.tracking_number,
        new: {
          type: answer.type,
          confidence: answer.confidence,
          severity: answer.severity,
          urgency: answer.urgency,
          deadline_urgent: answer.deadlineUrgent,
          ...(descriptionEn !== null && { translated: true }),
          model: answer.model,
        },
      });
    });
  } catch (error) {
    console.error('type suggestion failed:', (error as Error).message);
    await sql`UPDATE complaints SET suggestion = 'failed' WHERE id = ${complaintId} AND suggestion = 'pending'`;
  }
}

/** Runs intake AI suggestions, duplicate/emergency/agency flags, and rule matching (AI2-AI4, AI17-AI18). */
export async function processComplaintIntake(complaintId: string) {
  await addSuggestion(complaintId);
  await analyzeFlags(complaintId);
  await matchComplaintRules(complaintId);
}
