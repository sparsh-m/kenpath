// Intake duplicate (AI3) and emergency / other-agency (AI4) flag analysis.
// Every step tolerates missing OpenRouter keys or upstream errors (T1).
import { db, transaction } from '@/lib/db';
import { detectEmergencyAndAgency, embedText, hasOpenRouterKey } from '@/lib/openrouter';
import { readPhotoDataUrlSafe } from '@/lib/photos';

type IntakeRow = {
  id: string;
  ward: string;
  description: string | null;
  description_en: string | null;
  effective_type: string | null;
  created_at: Date;
};

type CandidateMatch = {
  candidate_id: string;
  similarity: number | null;
  distance_m: number;
  match_method: 'vector_spatial' | 'spatial_type';
};

/**
 * Runs AI4 emergency/other-agency check, stores text embedding (when OpenRouter & text exist),
 * and finds AI3 duplicate candidates via pgvector + PostGIS with a spatial+type fallback.
 */
export async function analyzeFlags(complaintId: string) {
  const sql = db();
  try {
    const [c] = await sql<IntakeRow[]>`
      SELECT id, ward::text AS ward, description, description_en,
             coalesce(type::text, suggested_type::text) AS effective_type, created_at
        FROM complaints
       WHERE id = ${complaintId}`;
    if (!c) return;

    const description = c.description?.trim() || null;
    const embeddingText = (c.description_en ?? c.description)?.trim() || null;
    let vectorLiteral: string | null = null;

    if (hasOpenRouterKey()) {
      const photoRows = await sql<{ id: string; content_type: string }[]>`
        SELECT id, content_type FROM complaint_photos
         WHERE complaint_id = ${complaintId} AND kind = 'complaint'
         ORDER BY created_at, id`;
      const photos = (await Promise.all(photoRows.map((p) => readPhotoDataUrlSafe(p.id, p.content_type))))
        .filter((url): url is string => url !== null);

      const [flagRes, embRes] = await Promise.allSettled([
        description || photos.length > 0
          ? detectEmergencyAndAgency({ description, photos })
          : Promise.resolve(null),
        embeddingText ? embedText(embeddingText) : Promise.resolve(null),
      ]);

      if (flagRes.status === 'fulfilled') {
        const res = flagRes.value;
        await sql`
          UPDATE complaints
             SET ai_flag_status = 'done',
                 ai_emergency = ${res?.emergency ?? false},
                 ai_emergency_reason = ${res?.emergencyReason ?? null},
                 ai_other_agency = ${res?.otherAgency ?? false},
                 ai_other_agency_name = ${res?.otherAgencyName ?? null},
                 ai_other_agency_reason = ${res?.otherAgencyReason ?? null},
                 ai_flag_model = ${res?.model ?? null},
                 ai_flags_checked_at = now()
           WHERE id = ${complaintId}`;
      } else {
        console.error('AI4 flag detection failed:', flagRes.reason instanceof Error ? flagRes.reason.message : flagRes.reason);
        await sql`
          UPDATE complaints
             SET ai_flag_status = 'failed', ai_flags_checked_at = now()
           WHERE id = ${complaintId} AND ai_flag_status = 'pending'`;
      }

      if (embRes.status === 'fulfilled' && embRes.value) {
        vectorLiteral = `[${embRes.value.vector.join(',')}]`;
        await sql`
          UPDATE complaints
             SET embedding = ${vectorLiteral}::vector,
                 embedding_model = ${embRes.value.model}
           WHERE id = ${complaintId}`;
      } else if (embRes.status === 'rejected') {
        console.error('AI3 embedding failed:', embRes.reason instanceof Error ? embRes.reason.message : embRes.reason);
      }
    } else {
      await sql`
        UPDATE complaints
           SET ai_flag_status = 'off'
         WHERE id = ${complaintId} AND ai_flag_status = 'pending'`;
    }

    // Always run AI3 duplicate candidate matching (vector+spatial when embedding exists, else spatial+type fallback).
    const matches = vectorLiteral
      ? await sql<CandidateMatch[]>`
          WITH target AS (
            SELECT ward, location, coalesce(type::text, suggested_type::text) AS eff_type, created_at
              FROM complaints
             WHERE id = ${complaintId}
          )
          SELECT c2.id::text AS candidate_id,
                 CASE
                   WHEN c2.embedding IS NOT NULL
                    AND ST_DWithin(c2.location::geography, target.location::geography, 150)
                    AND (1 - (c2.embedding <=> ${vectorLiteral}::vector)) >= 0.72
                   THEN (1 - (c2.embedding <=> ${vectorLiteral}::vector))::real
                   ELSE NULL
                 END AS similarity,
                 ST_Distance(c2.location::geography, target.location::geography)::real AS distance_m,
                 CASE
                   WHEN c2.embedding IS NOT NULL
                    AND ST_DWithin(c2.location::geography, target.location::geography, 150)
                    AND (1 - (c2.embedding <=> ${vectorLiteral}::vector)) >= 0.72
                   THEN 'vector_spatial'
                   ELSE 'spatial_type'
                 END AS match_method
            FROM complaints c2
            CROSS JOIN target
           WHERE c2.id <> ${complaintId}
             AND c2.ward = target.ward
             AND c2.status <> 'rejected'
             AND c2.created_at >= target.created_at - interval '30 days'
             AND c2.created_at <= target.created_at + interval '1 day'
             AND ST_DWithin(c2.location::geography, target.location::geography, 150)
             AND (
               (
                 c2.embedding IS NOT NULL
                 AND ST_DWithin(c2.location::geography, target.location::geography, 150)
                 AND (1 - (c2.embedding <=> ${vectorLiteral}::vector)) >= 0.72
               )
               OR (
                 target.eff_type IS NOT NULL
                 AND coalesce(c2.type::text, c2.suggested_type::text) = target.eff_type
                 AND ST_DWithin(c2.location::geography, target.location::geography, 50)
               )
               OR (
                 target.eff_type IS NULL
                 AND ST_DWithin(c2.location::geography, target.location::geography, 25)
               )
             )
           ORDER BY (c2.duplicate_of_id IS NULL) DESC,
                    (c2.status <> 'closed') DESC,
                    similarity DESC NULLS LAST,
                    distance_m ASC,
                    c2.created_at DESC
           LIMIT 5`
      : await sql<CandidateMatch[]>`
          WITH target AS (
            SELECT ward, location, coalesce(type::text, suggested_type::text) AS eff_type, created_at
              FROM complaints
             WHERE id = ${complaintId}
          )
          SELECT c2.id::text AS candidate_id,
                 NULL::real AS similarity,
                 ST_Distance(c2.location::geography, target.location::geography)::real AS distance_m,
                 'spatial_type' AS match_method
            FROM complaints c2
            CROSS JOIN target
           WHERE c2.id <> ${complaintId}
             AND c2.ward = target.ward
             AND c2.status <> 'rejected'
             AND c2.created_at >= target.created_at - interval '30 days'
             AND c2.created_at <= target.created_at + interval '1 day'
             AND ST_DWithin(c2.location::geography, target.location::geography, 50)
             AND (
               (
                 target.eff_type IS NOT NULL
                 AND coalesce(c2.type::text, c2.suggested_type::text) = target.eff_type
                 AND ST_DWithin(c2.location::geography, target.location::geography, 50)
               )
               OR (
                 target.eff_type IS NULL
                 AND ST_DWithin(c2.location::geography, target.location::geography, 25)
               )
             )
           ORDER BY (c2.duplicate_of_id IS NULL) DESC,
                    (c2.status <> 'closed') DESC,
                    distance_m ASC,
                    c2.created_at DESC
           LIMIT 5`;

    await transaction(async (tx) => {
      await tx`DELETE FROM complaint_duplicate_candidates WHERE complaint_id = ${complaintId}`;
      if (matches.length > 0) {
        await tx`
          INSERT INTO complaint_duplicate_candidates (complaint_id, candidate_id, similarity, distance_m, match_method)
          SELECT ${complaintId}, x.candidate_id, x.similarity, x.distance_m, x.match_method
            FROM jsonb_to_recordset(${tx.json(matches)})
              AS x(candidate_id bigint, similarity real, distance_m real, match_method text)
          ON CONFLICT (complaint_id, candidate_id) DO UPDATE
            SET similarity = excluded.similarity,
                distance_m = excluded.distance_m,
                match_method = excluded.match_method`;
      }
    });
  } catch (error) {
    console.error('flag analysis failed:', error instanceof Error ? error.message : error);
  }
}
