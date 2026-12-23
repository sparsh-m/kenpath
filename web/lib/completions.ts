// Work completion photo upload, AI9 improvement check, AI14 authenticity checks, and case closure (F5, X10, AI9, AI14, D79-D81).
import { record } from '@/lib/audit';
import { db, transaction } from '@/lib/db';
import type { Lang } from '@/lib/i18n';
import {
  compareCompletionPhotos,
  type CompletionImprovementVerdict,
  hasOpenRouterKey,
} from '@/lib/openrouter';
import {
  type AuthenticityFlagCode,
  type CaptureMetaInput,
  hasHoldAuthenticityFlag,
  inspectPhotoBuffer,
  persistCheckedPhotos,
} from '@/lib/photo-checks';
import { MAX_PHOTOS, type Photo, photoToDataUrl, readPhotoDataUrl, removePhotoFiles, writePhotos } from '@/lib/photos';

type Actor = { id: string; staffId: string; wards: { code: string }[] };

export type CompletionError = 'caseInvalid' | 'needCompletionPhoto' | 'tooManyPhotos';
export type CompletionResult =
  | { ok: true; trackingNumber: string; heldForReview: boolean }
  | { ok: false; error: CompletionError };

/**
 * Runs AI14 metadata/location checks + synchronous AI9 vision comparison outside any DB transaction,
 * then atomically checks SHA-256 reuse, persists completion + photos, and either closes the case
 * or holds it in `'completion_review'` for Ward Officer review (`W3`, `D79`, `D81`).
 */
export async function completeCase(params: {
  actor: Actor;
  caseId: string;
  note: string;
  photos: Photo[];
  captureMeta?: CaptureMetaInput[];
  lang?: Lang;
  address: string;
}): Promise<CompletionResult> {
  const { actor, caseId, note, photos, address } = params;
  const lang: Lang = params.lang === 'en' ? 'en' : 'mr';
  if (!/^\d+$/.test(caseId)) return { ok: false, error: 'caseInvalid' };
  if (photos.length < 1) return { ok: false, error: 'needCompletionPhoto' };
  if (photos.length > MAX_PHOTOS) return { ok: false, error: 'tooManyPhotos' };

  const cleanNote = note.replace(/\r\n/g, '\n').trim().slice(0, 2000) || null;
  const wards = actor.wards.map((w) => w.code);
  const sql = db();

  // 1. Read-only pre-check & context load before running AI9 outside DB transactions.
  const [c] = await sql<{
    id: string;
    tracking_number: string;
    status: string;
    description: string | null;
    description_en: string | null;
    ward_name: string;
    type_name: string;
    category_name: string;
    completion_proof: string | null;
    lng: number;
    lat: number;
  }[]>`
    SELECT c.id, c.tracking_number, c.status::text AS status, c.description, c.description_en,
           w.name AS ward_name,
           coalesce(t.name, c.type::text, '') AS type_name,
           coalesce(cat.name, '') AS category_name,
           t.completion_proof::text AS completion_proof,
           ST_X(c.location) AS lng, ST_Y(c.location) AS lat
      FROM complaints c
      JOIN wards w ON w.code = c.ward
      LEFT JOIN complaint_types t ON t.code = c.type
      LEFT JOIN categories cat ON cat.code = t.category
     WHERE c.id = ${caseId} AND c.officer_id = ${actor.id} AND c.ward = ANY(${wards}::ward_code[])`;
  if (!c || c.status !== 'approved') return { ok: false, error: 'caseInvalid' };

  // 2. Pure-Node AI14 buffer inspection (EXIF, XMP, C2PA, editing markers, capture/EXIF GPS distance).
  const captureMeta = params.captureMeta ?? [];
  const checks = photos.map((p, idx) =>
    inspectPhotoBuffer({
      data: p.data,
      contentType: p.type,
      capture: captureMeta[idx] ?? {
        source: 'file_fallback',
        capturedAt: null,
        lng: null,
        lat: null,
        accuracyM: null,
      },
      complaintLocation: { lng: c.lng, lat: c.lat },
    }),
  );

  // 3. Synchronous AI9 before/after vision comparison outside any DB transaction (D79, T1).
  let aiStatus: 'done' | 'off' | 'failed' = 'off';
  let aiImprovement: CompletionImprovementVerdict | null = null;
  let aiImprovementNote: string | null = null;
  let aiModel: string | null = null;

  if (hasOpenRouterKey()) {
    const beforeRows = await sql<{ id: string; content_type: string }[]>`
      SELECT p.id::text AS id, p.content_type
        FROM complaint_photos p
        LEFT JOIN inspections i ON i.id = p.inspection_id
       WHERE p.complaint_id = ${caseId}
         AND (p.kind = 'complaint' OR (p.kind = 'inspection' AND i.submitted_at IS NOT NULL))
       ORDER BY CASE p.kind WHEN 'complaint' THEN 0 ELSE 1 END, p.created_at, p.id`;
    const beforeDataUrls = (
      await Promise.all(
        beforeRows.map((r) =>
          readPhotoDataUrl(r.id, r.content_type).catch(() => null),
        ),
      )
    ).filter((u): u is string => u !== null);
    const afterDataUrls = photos.map(photoToDataUrl);

    try {
      const aiRes = await compareCompletionPhotos({
        trackingNumber: c.tracking_number,
        typeName: c.type_name,
        categoryName: c.category_name,
        wardName: c.ward_name,
        description: c.description,
        descriptionEn: c.description_en,
        completionNote: cleanNote,
        nightPhotoRequired: c.completion_proof === 'night_photo',
        beforePhotos: beforeDataUrls,
        afterPhotos: afterDataUrls,
        lang,
      });
      aiStatus = 'done';
      aiImprovement = aiRes.verdict;
      aiImprovementNote = aiRes.note;
      aiModel = aiRes.model;
    } catch (error) {
      console.error('completion AI9 check failed:', error instanceof Error ? error.message : error);
      aiStatus = 'failed';
    }
  }

  // 4. Write photo files, then commit one atomic DB transaction checking SHA-256 reuse and status.
  const paths = await writePhotos(photos);
  try {
    const result = await transaction<CompletionResult>(async (tx) => {
      const [locked] = await tx<{ id: string; tracking_number: string; status: string; completion_proof: string | null }[]>`
        SELECT c.id, c.tracking_number, c.status::text AS status, t.completion_proof::text AS completion_proof
          FROM complaints c
          LEFT JOIN complaint_types t ON t.code = c.type
         WHERE c.id = ${caseId} AND c.officer_id = ${actor.id} AND c.ward = ANY(${wards}::ward_code[])
         FOR UPDATE OF c`;
      if (!locked || locked.status !== 'approved') return { ok: false, error: 'caseInvalid' };

      const [completion] = await tx<{ id: string }[]>`
        INSERT INTO completions (
          complaint_id, officer_id, note, ai_status, ai_improvement, ai_improvement_note, ai_model
        )
        VALUES (
          ${caseId}, ${actor.id}, ${cleanNote}, ${aiStatus}::suggestion_status,
          ${aiImprovement}, ${aiImprovementNote}, ${aiModel}
        )
        RETURNING id`;

      const finalFlagsPerPhoto = await persistCheckedPhotos(tx, {
        complaintId: caseId,
        kind: 'completion',
        completionId: completion.id,
        uploadedBy: actor.id,
        photos,
        checks,
      });

      const allFlags = finalFlagsPerPhoto.flat();
      const uniqueFlagCodes = [...new Set(allFlags.map((f) => f.code))] as AuthenticityFlagCode[];
      const ai14Hold = finalFlagsPerPhoto.some((flags) => hasHoldAuthenticityFlag(flags));
      const ai9Hold = aiImprovement === 'not_improved' || aiImprovement === 'cannot_tell';
      const holdForReview = ai14Hold || ai9Hold;

      if (holdForReview) {
        await tx`
          UPDATE complaints
             SET status = 'completion_review', completion_return_reason = NULL
           WHERE id = ${caseId}`;

        await record(tx, {
          actor,
          action: 'completion_flagged',
          target: locked.tracking_number,
          old: { status: 'approved' },
          new: {
            photos: photos.length,
            ...(aiImprovement && { ai_improvement: aiImprovement }),
            ...(uniqueFlagCodes.length > 0 && { flags: uniqueFlagCodes }),
            ...(cleanNote && { note: cleanNote }),
          },
          address,
        });

        return { ok: true, trackingNumber: locked.tracking_number, heldForReview: true };
      }

      await tx`
        UPDATE complaints
           SET status = 'closed', closed_at = now(), completion_return_reason = NULL
         WHERE id = ${caseId}`;

      await record(tx, {
        actor,
        action: 'case_closed',
        target: locked.tracking_number,
        old: { status: 'approved' },
        new: {
          photos: photos.length,
          ...(locked.completion_proof && { completion_proof: locked.completion_proof }),
          ...(aiImprovement && { ai_improvement: aiImprovement }),
          ...(cleanNote && { note: cleanNote }),
        },
        address,
      });

      return { ok: true, trackingNumber: locked.tracking_number, heldForReview: false };
    });

    if (!result.ok) await removePhotoFiles(paths);
    return result;
  } catch (error) {
    await removePhotoFiles(paths);
    throw error;
  }
}
