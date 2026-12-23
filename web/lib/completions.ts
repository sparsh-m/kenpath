// Work completion photo upload and case closure (F5, X10).
import { record } from '@/lib/audit';
import { transaction } from '@/lib/db';
import { MAX_PHOTOS, type Photo, removePhotoFiles, writePhotos } from '@/lib/photos';

type Actor = { id: string; staffId: string; wards: { code: string }[] };

export type CompletionError = 'caseInvalid' | 'needCompletionPhoto' | 'tooManyPhotos';
export type CompletionResult = { ok: true; trackingNumber: string } | { ok: false; error: CompletionError };

/** Uploads 1–3 permanent completion photos + optional note on an approved case and closes it (F5). */
export async function completeCase(params: {
  actor: Actor;
  caseId: string;
  note: string;
  photos: Photo[];
  address: string;
}): Promise<CompletionResult> {
  const { actor, caseId, note, photos, address } = params;
  if (!/^\d+$/.test(caseId)) return { ok: false, error: 'caseInvalid' };
  if (photos.length < 1) return { ok: false, error: 'needCompletionPhoto' };
  if (photos.length > MAX_PHOTOS) return { ok: false, error: 'tooManyPhotos' };

  const cleanNote = note.trim().slice(0, 2000) || null;
  const wards = actor.wards.map((w) => w.code);
  const paths = await writePhotos(photos);

  try {
    const result = await transaction<CompletionResult>(async (sql) => {
      const [c] = await sql<{ id: string; tracking_number: string; status: string; completion_proof: string | null }[]>`
        SELECT c.id, c.tracking_number, c.status, t.completion_proof::text AS completion_proof
          FROM complaints c
          LEFT JOIN complaint_types t ON t.code = c.type
         WHERE c.id = ${caseId} AND c.officer_id = ${actor.id} AND c.ward::text = ANY(${wards})
         FOR UPDATE OF c`;
      if (!c || c.status !== 'approved') return { ok: false, error: 'caseInvalid' };

      const [completion] = await sql<{ id: string }[]>`
        INSERT INTO completions (complaint_id, officer_id, note)
        VALUES (${caseId}, ${actor.id}, ${cleanNote})
        RETURNING id`;

      for (const p of photos) {
        await sql`
          INSERT INTO complaint_photos (id, complaint_id, content_type, bytes, sha256, kind, completion_id, uploaded_by)
          VALUES (${p.id}, ${caseId}, ${p.type}, ${p.data.length}, ${p.sha256}, 'completion', ${completion.id}, ${actor.id})`;
      }

      await sql`UPDATE complaints SET status = 'closed', closed_at = now() WHERE id = ${caseId}`;

      await record(sql, {
        actor,
        action: 'case_closed',
        target: c.tracking_number,
        old: { status: 'approved' },
        new: {
          photos: photos.length,
          ...(c.completion_proof && { completion_proof: c.completion_proof }),
          ...(cleanNote && { note: cleanNote }),
        },
        address,
      });

      return { ok: true, trackingNumber: c.tracking_number };
    });

    if (!result.ok) await removePhotoFiles(paths);
    return result;
  } catch (error) {
    await removePhotoFiles(paths);
    throw error;
  }
}
