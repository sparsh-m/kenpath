// What the Field Officer sees and does. Every query is limited to cases assigned to the officer in their wards.
import { record } from '@/lib/audit';
import { SEVERITIES } from '@/lib/cases';
import { db, transaction } from '@/lib/db';
import { getI18n } from '@/lib/i18n';
import { generateInspectionDraft, hasOpenRouterKey } from '@/lib/openrouter';
import { MAX_PHOTOS, type Photo, readPhotoDataUrlSafe, removePhotoFiles, writePhotos } from '@/lib/photos';
import {
  type CaptureMetaInput,
  inspectPhotoBuffer,
  persistCheckedPhotos,
  type PhotoCheckSummary,
} from '@/lib/photo-checks';
import { getComplaintRules } from '@/lib/rules';

export const FIELD_TABS = {
  pending: ['assigned'],
  approved: ['approved'],
  submitted: ['inspected', 'completion_review'],
  closed: ['closed'],
} as const;
export type FieldTab = keyof typeof FIELD_TABS;

export type ChecklistEntry = { item: string; checked: boolean; note?: string };

export type FieldCaseSummary = {
  id: string;
  tracking_number: string;
  status: string;
  description: string | null;
  ward: string;
  type: string;
  department: string;
  severity: (typeof SEVERITIES)[number];
  completion_proof: 'photo' | 'night_photo';
  urgency: number | null;
  urgency_model: string | null;
  priority_score: number;
  priority_override: (typeof SEVERITIES)[number] | null;
  priority_override_reason: string | null;
  repeat_count: number;
  duplicate_count: number;
  created_at: Date;
  assigned_at: Date | null;
  deadline_at: Date | null;
  approved_at: Date | null;
  closed_at: Date | null;
  overdue: boolean;
  time_left_seconds: number | null;
  has_draft: boolean;
  ward_return_reason: string | null;
  completion_return_reason: string | null;
  submitted_at: Date | null;
  photos: string[];
};

export type InspectionRecord = {
  id: string;
  checklist_results: ChecklistEntry[];
  remarks: string | null;
  severity: (typeof SEVERITIES)[number];
  estimated_cost: string | null;
  supplier_ref: string | null;
  ai_gaps: unknown;
  ai_draft: string | null;
  ai_model: string | null;
  report: string | null;
  submitted_at: Date | null;
  updated_at: Date;
};

export type ApprovedReviewSummary = {
  order_text: string | null;
  reason: string | null;
  ward_officer: string | null;
  decided_at: Date | null;
};

export type CompletionRecord = {
  id: string;
  note: string | null;
  submitted_at: Date;
  ai_status: string;
  ai_improvement: string | null;
  ai_improvement_note: string | null;
  ai_model: string | null;
  ward_decision: string | null;
  ward_reason: string | null;
  ward_decided_at: Date | null;
  photos: PhotoCheckSummary[];
};

export type FieldCaseDetail = FieldCaseSummary & {
  source: 'online' | 'walk_in' | 'phone';
  lng: number;
  lat: number;
  accuracy_m: number | null;
  phone: string | null;
  caller_name: string | null;
  checklist: string[];
  inspection: InspectionRecord | null;
  inspection_photos: string[];
  inspection_photo_checks: PhotoCheckSummary[];
  prior_inspection: InspectionRecord | null;
  prior_photos: string[];
  approved_review: ApprovedReviewSummary | null;
  completion: CompletionRecord | null;
  completions: CompletionRecord[];
  completion_photos: string[];
  rule_match_status: string;
};

/** Assigned, approved, inspected, or closed cases for this officer (F1, F5, X4). */
export async function listFieldCases(officerId: string, wards: string[], tab: FieldTab) {
  const rows = await db()<FieldCaseSummary[]>`
    SELECT c.id, c.tracking_number, c.status, c.description, c.ward::text AS ward,
           c.type::text AS type, c.department::text AS department, c.severity::text AS severity,
           coalesce(t.completion_proof::text, 'photo') AS completion_proof,
           c.urgency, c.urgency_model,
           prio.priority_score, c.priority_override::text AS priority_override, c.priority_override_reason,
           counts.repeat_count, counts.duplicate_count,
           c.created_at, c.assigned_at, c.deadline_at,
           app.decided_at AS approved_at, c.closed_at,
           (c.status NOT IN ('closed', 'rejected') AND c.deadline_at IS NOT NULL AND (c.overdue_at IS NOT NULL OR c.deadline_at <= now())) AS overdue,
           case_time_left_seconds(c.status, c.deadline_at) AS time_left_seconds,
           (draft.id IS NOT NULL) AS has_draft,
           c.ward_return_reason,
           c.completion_return_reason,
           coalesce(comp.submitted_at, sub.submitted_at) AS submitted_at,
           ARRAY(
             SELECT id::text FROM complaint_photos
              WHERE complaint_id = c.id
                AND (kind = 'complaint' OR (c.status IN ('closed', 'completion_review') AND kind = 'completion'))
              ORDER BY CASE kind WHEN 'completion' THEN 0 ELSE 1 END, created_at, id
           ) AS photos
      FROM complaints c
      CROSS JOIN LATERAL (
        SELECT case_spot_repeat_count(c.id, c.ward, c.location, c.created_at) AS repeat_count,
               case_duplicate_count(c.id) AS duplicate_count
      ) counts
      CROSS JOIN LATERAL (
        SELECT case_priority_score(c.urgency, c.priority_override, c.status, c.deadline_at, c.deadline_hours, counts.repeat_count, counts.duplicate_count) AS priority_score
      ) prio
      LEFT JOIN complaint_types t ON t.code = c.type
      LEFT JOIN inspections draft ON draft.complaint_id = c.id AND draft.officer_id = ${officerId} AND draft.submitted_at IS NULL
      LEFT JOIN LATERAL (
        SELECT submitted_at FROM inspections
         WHERE complaint_id = c.id AND officer_id = ${officerId} AND submitted_at IS NOT NULL
         ORDER BY submitted_at DESC LIMIT 1
      ) sub ON true
      LEFT JOIN LATERAL (
        SELECT submitted_at FROM completions
         WHERE complaint_id = c.id
         ORDER BY submitted_at DESC, id DESC LIMIT 1
      ) comp ON c.status = 'completion_review'
      LEFT JOIN LATERAL (
        SELECT decided_at FROM ward_reviews
         WHERE complaint_id = c.id AND decision = 'approved' AND decided_at IS NOT NULL
         ORDER BY decided_at DESC, id DESC LIMIT 1
      ) app ON true
     WHERE c.officer_id = ${officerId} AND c.ward::text = ANY(${wards}) AND c.status::text = ANY(${[...FIELD_TABS[tab]]})
     ORDER BY (c.status NOT IN ('closed', 'rejected') AND c.deadline_at IS NOT NULL AND (c.overdue_at IS NOT NULL OR c.deadline_at <= now())) DESC,
              CASE WHEN c.status = 'closed' THEN c.closed_at END DESC NULLS LAST,
              CASE WHEN c.status IN ('inspected', 'completion_review') THEN coalesce(comp.submitted_at, sub.submitted_at) END DESC NULLS LAST,
              CASE c.priority_override WHEN 'high' THEN 2 WHEN 'low' THEN 0 ELSE 1 END DESC,
              (c.urgency IS NOT NULL OR c.priority_override IS NOT NULL) DESC,
              prio.priority_score DESC,
              c.deadline_at ASC NULLS LAST,
              c.assigned_at ASC NULLS LAST,
              c.created_at ASC
     LIMIT 50`;
  return [...rows];
}

export async function countFieldCases(officerId: string, wards: string[]) {
  const rows = await db()<{ status: string; n: number }[]>`
    SELECT status::text AS status, count(*)::int AS n
      FROM complaints
     WHERE officer_id = ${officerId} AND ward::text = ANY(${wards})
       AND status IN ('assigned', 'approved', 'inspected', 'completion_review', 'closed')
     GROUP BY 1`;
  const of = new Map(rows.map((r) => [r.status, r.n]));
  return Object.fromEntries(
    Object.entries(FIELD_TABS).map(([tab, statuses]) => [tab, statuses.reduce((sum, s) => sum + (of.get(s) ?? 0), 0)]),
  ) as Record<FieldTab, number>;
}

export async function getFieldCase(officerId: string, wards: string[], caseId: string): Promise<FieldCaseDetail | null> {
  if (!/^\d+$/.test(caseId)) return null;
  const sql = db();
  const [c] = await sql<
    Omit<
      FieldCaseDetail,
      | 'inspection'
      | 'inspection_photos'
      | 'inspection_photo_checks'
      | 'prior_inspection'
      | 'prior_photos'
      | 'has_draft'
      | 'submitted_at'
      | 'approved_at'
      | 'approved_review'
      | 'completion'
      | 'completions'
      | 'completion_photos'
    >[]
  >`
    SELECT c.id, c.tracking_number, c.status, c.source, c.description, c.ward::text AS ward,
           c.type::text AS type, c.department::text AS department, c.severity::text AS severity,
           coalesce(t.completion_proof::text, 'photo') AS completion_proof,
           c.urgency, c.urgency_model,
           prio.priority_score, c.priority_override::text AS priority_override, c.priority_override_reason,
           counts.repeat_count, counts.duplicate_count,
           ST_X(c.location) AS lng, ST_Y(c.location) AS lat, c.accuracy_m,
           c.created_at, c.assigned_at, c.deadline_at, c.closed_at,
           (c.status NOT IN ('closed', 'rejected') AND c.deadline_at IS NOT NULL AND (c.overdue_at IS NOT NULL OR c.deadline_at <= now())) AS overdue,
           case_time_left_seconds(c.status, c.deadline_at) AS time_left_seconds,
           c.ward_return_reason,
           c.completion_return_reason,
           coalesce(c.caller_phone, u.whatsapp_number) AS phone, c.caller_name,
           coalesce(c.checklist, '{}') AS checklist,
           c.rule_match_status::text AS rule_match_status,
           ARRAY(SELECT id::text FROM complaint_photos WHERE complaint_id = c.id AND kind = 'complaint' ORDER BY created_at, id) AS photos
      FROM complaints c
      CROSS JOIN LATERAL (
        SELECT case_spot_repeat_count(c.id, c.ward, c.location, c.created_at) AS repeat_count,
               case_duplicate_count(c.id) AS duplicate_count
      ) counts
      CROSS JOIN LATERAL (
        SELECT case_priority_score(c.urgency, c.priority_override, c.status, c.deadline_at, c.deadline_hours, counts.repeat_count, counts.duplicate_count) AS priority_score
      ) prio
      LEFT JOIN complaint_types t ON t.code = c.type
      LEFT JOIN users u ON u.id = c.citizen_id
     WHERE c.id = ${caseId} AND c.officer_id = ${officerId} AND c.ward::text = ANY(${wards})
       AND c.status IN ('assigned', 'inspected', 'approved', 'completion_review', 'closed')`;
  if (!c) return null;

  const [inspection] = await sql<InspectionRecord[]>`
    SELECT id, checklist_results, remarks, severity::text AS severity, estimated_cost::text AS estimated_cost,
           supplier_ref, ai_gaps, ai_draft, ai_model, report, submitted_at, updated_at
      FROM inspections
     WHERE complaint_id = ${caseId} AND officer_id = ${officerId}
       AND ((${c.status} = 'assigned' AND submitted_at IS NULL) OR (${c.status} <> 'assigned' AND submitted_at IS NOT NULL))
     ORDER BY submitted_at DESC NULLS FIRST, id DESC
     LIMIT 1`;

  const [priorInspection] =
    c.status === 'assigned'
      ? await sql<InspectionRecord[]>`
          SELECT id, checklist_results, remarks, severity::text AS severity, estimated_cost::text AS estimated_cost,
                 supplier_ref, ai_gaps, ai_draft, ai_model, report, submitted_at, updated_at
            FROM inspections
           WHERE complaint_id = ${caseId} AND officer_id = ${officerId} AND submitted_at IS NOT NULL
           ORDER BY submitted_at DESC, id DESC
           LIMIT 1`
      : [];

  const inspectionPhotoChecks: PhotoCheckSummary[] =
    c.status !== 'assigned'
      ? [
          ...(await sql<PhotoCheckSummary[]>`
            SELECT p.id::text AS id, p.capture_source, p.captured_at, p.capture_distance_m, p.capture_accuracy_m,
                   p.exif_meta, p.c2pa_present, p.ai_authenticity_flags, p.reused_from_photo_id::text AS reused_from_photo_id,
                   rc.tracking_number AS reused_from_tracking
              FROM complaint_photos p
              JOIN inspections i ON i.id = p.inspection_id
              LEFT JOIN complaint_photos rp ON rp.id = p.reused_from_photo_id
              LEFT JOIN complaints rc ON rc.id = rp.complaint_id
             WHERE p.complaint_id = ${caseId} AND p.kind = 'inspection' AND i.submitted_at IS NOT NULL
             ORDER BY p.created_at, p.id`),
        ]
      : inspection
        ? [
            ...(await sql<PhotoCheckSummary[]>`
              SELECT p.id::text AS id, p.capture_source, p.captured_at, p.capture_distance_m, p.capture_accuracy_m,
                     p.exif_meta, p.c2pa_present, p.ai_authenticity_flags, p.reused_from_photo_id::text AS reused_from_photo_id,
                     rc.tracking_number AS reused_from_tracking
                FROM complaint_photos p
                LEFT JOIN complaint_photos rp ON rp.id = p.reused_from_photo_id
                LEFT JOIN complaints rc ON rc.id = rp.complaint_id
               WHERE p.inspection_id = ${inspection.id} AND p.kind = 'inspection'
               ORDER BY p.created_at, p.id`),
          ]
        : [];
  const inspectionPhotos = inspectionPhotoChecks.map((p) => p.id);

  const priorPhotos = priorInspection
    ? (
        await sql<{ id: string }[]>`
          SELECT p.id::text AS id FROM complaint_photos p JOIN inspections i ON i.id = p.inspection_id
           WHERE p.complaint_id = ${caseId} AND p.kind = 'inspection' AND i.submitted_at IS NOT NULL
           ORDER BY p.created_at, p.id`
      ).map((p) => p.id)
    : [];

  const [approvedReview] =
    c.status === 'approved' || c.status === 'completion_review' || c.status === 'closed'
      ? await sql<ApprovedReviewSummary[]>`
          SELECT wr.order_text, wr.reason, wr.decided_at,
                 CASE WHEN wo.id IS NOT NULL THEN wo.staff_id || ' · ' || wo.name ELSE NULL END AS ward_officer
            FROM ward_reviews wr
            LEFT JOIN users wo ON wo.id = wr.ward_officer_id
           WHERE wr.complaint_id = ${caseId} AND wr.decision = 'approved' AND wr.decided_at IS NOT NULL
           ORDER BY wr.decided_at DESC, wr.id DESC
           LIMIT 1`
      : [];

  const rawCompletions =
    c.status === 'approved' || c.status === 'completion_review' || c.status === 'closed'
      ? await sql<Omit<CompletionRecord, 'photos'>[]>`
          SELECT id, note, submitted_at, ai_status::text AS ai_status,
                 ai_improvement, ai_improvement_note, ai_model,
                 ward_decision::text AS ward_decision, ward_reason, ward_decided_at
            FROM completions
           WHERE complaint_id = ${caseId}
           ORDER BY submitted_at DESC, id DESC`
      : [];

  const rawCompletionPhotos =
    rawCompletions.length > 0
      ? await sql<(PhotoCheckSummary & { completion_id: string | null })[]>`
          SELECT p.id::text AS id, p.completion_id::text AS completion_id,
                 p.capture_source, p.captured_at, p.capture_distance_m, p.capture_accuracy_m,
                 p.exif_meta, p.c2pa_present, p.ai_authenticity_flags, p.reused_from_photo_id::text AS reused_from_photo_id,
                 rc.tracking_number AS reused_from_tracking
            FROM complaint_photos p
            LEFT JOIN complaint_photos rp ON rp.id = p.reused_from_photo_id
            LEFT JOIN complaints rc ON rc.id = rp.complaint_id
           WHERE p.complaint_id = ${caseId} AND p.kind = 'completion'
           ORDER BY p.created_at, p.id`
      : [];

  const photosByCompletion = new Map<string, PhotoCheckSummary[]>();
  for (const row of rawCompletionPhotos) {
    if (!row.completion_id) continue;
    const { completion_id, ...summary } = row;
    const list = photosByCompletion.get(completion_id) ?? [];
    list.push(summary);
    photosByCompletion.set(completion_id, list);
  }
  const completions: CompletionRecord[] = rawCompletions.map((comp) => ({
    ...comp,
    photos: photosByCompletion.get(comp.id) ?? [],
  }));
  const latestCompletion = completions[0] ?? null;
  const completionPhotos = latestCompletion ? latestCompletion.photos.map((p) => p.id) : [];

  return {
    ...c,
    has_draft: Boolean(inspection && !inspection.submitted_at),
    submitted_at: inspection?.submitted_at ?? priorInspection?.submitted_at ?? null,
    approved_at: approvedReview?.decided_at ?? null,
    inspection: inspection ?? null,
    inspection_photos: inspectionPhotos,
    inspection_photo_checks: inspectionPhotoChecks,
    prior_inspection: priorInspection ?? null,
    prior_photos: priorPhotos,
    approved_review: approvedReview ?? null,
    completion: latestCompletion,
    completions,
    completion_photos: completionPhotos,
  };
}

type Actor = { id: string; staffId: string; wards: { code: string }[] };
type LockedCase = {
  id: string;
  tracking_number: string;
  status: string;
  department: string | null;
  severity: string | null;
  checklist: string[] | null;
  lng: number;
  lat: number;
};

function onAssignedCase<T>(
  actor: Actor,
  caseId: string,
  work: (sql: Parameters<Parameters<typeof transaction>[0]>[0], c: LockedCase) => Promise<T>,
  fallback: T,
) {
  if (!/^\d+$/.test(caseId)) return Promise.resolve(fallback);
  return transaction(async (sql) => {
    const [c] = await sql<LockedCase[]>`
      SELECT id, tracking_number, status, department::text AS department, severity::text AS severity, checklist,
             ST_X(location) AS lng, ST_Y(location) AS lat
        FROM complaints
       WHERE id = ${caseId} AND officer_id = ${actor.id} AND ward::text = ANY(${actor.wards.map((w) => w.code)})
       FOR UPDATE`;
    return c && c.status === 'assigned' ? work(sql, c) : fallback;
  });
}

export type InspectionInput = {
  checks: boolean[];
  notes: string[];
  remarks: string;
  severity: string;
  estimatedCost: number | null;
  supplierRef: string | null;
  report: string;
};

export type InspectionError = 'caseInvalid' | 'needInspectionPhoto' | 'needReport' | 'tooManyPhotos' | 'invalidCost';
export type InspectionResult = { ok: true; trackingNumber: string } | { ok: false; error: InspectionError };

/** Saves a draft inspection (`submit: false`) or finalizes and submits it (`submit: true`). */
export async function saveOrSubmitInspection(params: {
  actor: Actor;
  caseId: string;
  input: InspectionInput;
  photos: Photo[];
  captureMeta?: CaptureMetaInput[];
  submit: boolean;
  address: string;
}): Promise<InspectionResult> {
  const { actor, caseId, input, photos, submit, address } = params;
  if (!(SEVERITIES as readonly string[]).includes(input.severity)) return { ok: false, error: 'caseInvalid' };
  if (input.estimatedCost !== null && (!Number.isFinite(input.estimatedCost) || input.estimatedCost < 0 || input.estimatedCost > 9999999999.99)) {
    return { ok: false, error: 'invalidCost' };
  }
  if (submit && input.estimatedCost === null) return { ok: false, error: 'invalidCost' };
  if (submit && !input.report.trim()) return { ok: false, error: 'needReport' };

  const paths = await writePhotos(photos);
  try {
    const result = await onAssignedCase<InspectionResult>(
      actor,
      caseId,
      async (sql, c) => {
        const [draft] = await sql<{ id: string; ai_draft: string | null }[]>`
          SELECT id, ai_draft FROM inspections
           WHERE complaint_id = ${caseId} AND officer_id = ${actor.id} AND submitted_at IS NULL
           FOR UPDATE`;
        const [{ existing }] = draft
          ? await sql<{ existing: number }[]>`
              SELECT count(*)::int AS existing FROM complaint_photos
               WHERE inspection_id = ${draft.id} AND kind = 'inspection'`
          : [{ existing: 0 }];

        const totalPhotos = existing + photos.length;
        if (totalPhotos > MAX_PHOTOS) return { ok: false, error: 'tooManyPhotos' };
        const [{ prior }] = submit
          ? await sql<{ prior: number }[]>`
              SELECT count(*)::int AS prior FROM complaint_photos p JOIN inspections i ON i.id = p.inspection_id
               WHERE p.complaint_id = ${caseId} AND p.kind = 'inspection' AND i.submitted_at IS NOT NULL`
          : [{ prior: 0 }];
        if (submit && totalPhotos + prior < 1) return { ok: false, error: 'needInspectionPhoto' };

        const checklist = c.checklist ?? [];
        const checklistResults: ChecklistEntry[] = checklist.map((item, i) => {
          const note = (input.notes[i] ?? '').trim().slice(0, 300);
          return { item, checked: Boolean(input.checks[i]), ...(note && { note }) };
        });
        const remarks = input.remarks.replace(/\r\n/g, '\n').trim().slice(0, 2000) || null;
        const report = input.report.replace(/\r\n/g, '\n').trim().slice(0, 4000) || null;
        const supplierRef = input.supplierRef?.trim().slice(0, 100) || null;
        const normalizedAiDraft = draft?.ai_draft ? draft.ai_draft.replace(/\r\n/g, '\n').trim().slice(0, 4000) : null;

        let inspectionId: string;
        if (draft) {
          await sql`
            UPDATE inspections
               SET checklist_results = ${sql.json(checklistResults)}, remarks = ${remarks},
                   severity = ${input.severity}::severity, estimated_cost = ${input.estimatedCost},
                   supplier_ref = ${supplierRef}, report = ${report}, updated_at = now(),
                   submitted_at = ${submit ? sql`now()` : null}
             WHERE id = ${draft.id}`;
          inspectionId = draft.id;
        } else {
          const [inserted] = await sql<{ id: string }[]>`
            INSERT INTO inspections (complaint_id, officer_id, checklist_results, remarks, severity,
                                     estimated_cost, supplier_ref, report, submitted_at)
            VALUES (${caseId}, ${actor.id}, ${sql.json(checklistResults)}, ${remarks},
                    ${input.severity}::severity, ${input.estimatedCost}, ${supplierRef}, ${report},
                    ${submit ? sql`now()` : null})
            RETURNING id`;
          inspectionId = inserted.id;
        }

        if (photos.length > 0) {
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
          await persistCheckedPhotos(sql, {
            complaintId: caseId,
            kind: 'inspection',
            inspectionId,
            uploadedBy: actor.id,
            photos,
            checks,
          });
        }

        if (submit) {
          await sql`
            UPDATE complaints SET status = 'inspected', severity = ${input.severity}::severity, ward_return_reason = NULL
             WHERE id = ${caseId}`;
          const aiInit = hasOpenRouterKey() ? 'pending' : 'off';
          await sql`
            INSERT INTO ward_reviews (complaint_id, inspection_id, ai_status)
            VALUES (${caseId}, ${inspectionId}, ${aiInit}::suggestion_status)
            ON CONFLICT (complaint_id) WHERE decided_at IS NULL DO UPDATE
              SET inspection_id = excluded.inspection_id,
                  ai_status = excluded.ai_status,
                  ai_summary = NULL,
                  ai_contradictions = NULL,
                  ai_order_draft = NULL,
                  ai_model = NULL,
                  ai_generated_at = NULL,
                  updated_at = now()`;
          const done = checklistResults.filter((x) => x.checked).length;
          await record(sql, {
            actor,
            action: 'inspection_submitted',
            target: c.tracking_number,
            old: { severity: c.severity },
            new: {
              severity: input.severity,
              estimated_cost: input.estimatedCost,
              photos: totalPhotos + prior,
              checklist_done: done,
              checklist_total: checklistResults.length,
              ...(normalizedAiDraft !== null && { ai_draft_edited: report !== normalizedAiDraft }),
            },
            address,
          });
        }

        return { ok: true, trackingNumber: c.tracking_number };
      },
      { ok: false, error: 'caseInvalid' },
    );

    if (!result.ok) await removePhotoFiles(paths);
    return result;
  } catch (error) {
    await removePhotoFiles(paths);
    throw error;
  }
}

/** Deletes an unsubmitted draft inspection photo owned by `actor` (also guarded by DB trigger). */
export async function deleteDraftPhoto(actor: Actor, caseId: string, photoId: string) {
  if (!/^[0-9a-f-]{36}$/.test(photoId)) return false;
  const deleted = await onAssignedCase(
    actor,
    caseId,
    async (sql) => {
      const [row] = await sql<{ id: string }[]>`
        DELETE FROM complaint_photos p USING inspections i
         WHERE p.id = ${photoId} AND p.complaint_id = ${caseId} AND p.inspection_id = i.id
           AND p.kind = 'inspection' AND p.uploaded_by = ${actor.id}
           AND i.officer_id = ${actor.id} AND i.submitted_at IS NULL
         RETURNING p.id::text AS id`;
      return Boolean(row);
    },
    false,
  );
  if (deleted) await removePhotoFiles([photoId], true);
  return deleted;
}

/** Returns a wrongly routed case back to the Complaint Officer queue (F4). */
export async function returnCase(actor: Actor, caseId: string, reason: string, address: string) {
  const clean = reason.trim().slice(0, 500);
  if (!clean) return { ok: false as const, error: 'reasonNeeded' as const };

  const res = await onAssignedCase<{ ok: true; trackingNumber: string; removedPhotos: string[] } | { ok: false; error: 'caseInvalid' }>(
    actor,
    caseId,
    async (sql, c) => {
      // Clean up any unsubmitted draft inspection photos before releasing the case.
      const removed = await sql<{ id: string }[]>`
        DELETE FROM complaint_photos p USING inspections i
         WHERE p.complaint_id = ${caseId} AND p.inspection_id = i.id
           AND p.kind = 'inspection' AND i.officer_id = ${actor.id} AND i.submitted_at IS NULL
         RETURNING p.id::text AS id`;
      await sql`
        UPDATE complaints SET status = 'returned', officer_id = NULL, assigned_at = NULL, return_reason = ${clean}, ward_return_reason = NULL
         WHERE id = ${caseId}`;
      await record(sql, {
        actor,
        action: 'case_returned',
        target: c.tracking_number,
        old: { officer: actor.staffId, department: c.department },
        new: { reason: clean },
        address,
      });
      return { ok: true, trackingNumber: c.tracking_number, removedPhotos: removed.map((r) => r.id) };
    },
    { ok: false, error: 'caseInvalid' },
  );

  if (res.ok && res.removedPhotos.length > 0) await removePhotoFiles(res.removedPhotos, true);
  return res;
}

export type InspectionAiStatus = 'done' | 'off' | 'failed';
export type InspectionAiResult =
  | { ok: true; aiStatus: InspectionAiStatus; aiGaps: string[]; aiDraft: string | null; aiModel: string | null }
  | { ok: false; error: 'caseInvalid' };

function computeDeterministicGaps(params: {
  checklist: string[];
  checklistResults: ChecklistEntry[];
  inspectionPhotosCount: number;
  remarks: string | null;
  estimatedCost: string | null;
  supplierRef: string | null;
  isStreetlight: boolean;
  checklistItem: (english: string) => string;
  t: (key: never, values?: Record<string, string | number>) => string;
}): string[] {
  const gaps: string[] = [];
  for (const raw of params.checklist) {
    const entry = params.checklistResults.find((x) => x.item === raw);
    if (!entry?.checked) {
      gaps.push(params.t('aiGapUncheckedItem' as never, { item: params.checklistItem(raw) }));
    }
  }
  if (params.inspectionPhotosCount < 1) {
    gaps.push(params.t('aiGapMissingPhoto' as never));
  }
  if (!params.remarks || !params.remarks.trim()) {
    gaps.push(params.t('aiGapMissingRemarks' as never));
  }
  if (params.estimatedCost === null) {
    gaps.push(params.t('aiGapMissingCost' as never));
  }
  if (params.isStreetlight && (!params.supplierRef || !params.supplierRef.trim())) {
    gaps.push(params.t('aiGapMissingSupplierRef' as never));
  }
  return gaps;
}

function mergeUniqueGaps(deterministic: string[], ai: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const g of [...deterministic, ...ai]) {
    const clean = g.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

/**
 * Runs deterministic completeness checks (AI5) and optional multimodal OpenRouter drafting (AI5 + AI6)
 * on the already-saved draft inspection outside any DB transaction (D69–D72, T1).
 */
export async function runInspectionDraft(actor: Actor, caseId: string): Promise<InspectionAiResult> {
  if (!/^\d+$/.test(caseId)) return { ok: false, error: 'caseInvalid' };
  const sql = db();
  const wards = actor.wards.map((w) => w.code);

  const [c] = await sql<{
    id: string;
    tracking_number: string;
    status: string;
    description: string | null;
    description_en: string | null;
    ward_name: string;
    type: string;
    type_name: string;
    category_name: string;
    department_name: string;
    checklist: string[] | null;
  }[]>`
    SELECT c.id, c.tracking_number, c.status::text AS status, c.description, c.description_en,
           w.name AS ward_name, c.type::text AS type,
           coalesce(t.name, c.type::text) AS type_name,
           coalesce(cat.name, '') AS category_name,
           coalesce(d.name, c.department::text) AS department_name,
           coalesce(c.checklist, '{}') AS checklist
      FROM complaints c
      JOIN wards w ON w.code = c.ward
      LEFT JOIN complaint_types t ON t.code = c.type
      LEFT JOIN categories cat ON cat.code = t.category
      LEFT JOIN departments d ON d.code = c.department
     WHERE c.id = ${caseId} AND c.officer_id = ${actor.id} AND c.ward::text = ANY(${wards})`;

  if (!c || c.status !== 'assigned') return { ok: false, error: 'caseInvalid' };

  const [draft] = await sql<{
    id: string;
    checklist_results: ChecklistEntry[];
    remarks: string | null;
    severity: string;
    estimated_cost: string | null;
    supplier_ref: string | null;
    ai_draft: string | null;
    ai_model: string | null;
  }[]>`
    SELECT id, checklist_results, remarks, severity::text AS severity, estimated_cost::text AS estimated_cost,
           supplier_ref, ai_draft, ai_model
      FROM inspections
     WHERE complaint_id = ${caseId} AND officer_id = ${actor.id} AND submitted_at IS NULL
     LIMIT 1`;

  if (!draft) return { ok: false, error: 'caseInvalid' };

  const [complaintPhotoRows, inspectionPhotoRows, rulesByCase, i18n] = await Promise.all([
    sql<{ id: string; content_type: string }[]>`
      SELECT id::text AS id, content_type FROM complaint_photos
       WHERE complaint_id = ${caseId} AND kind = 'complaint'
       ORDER BY created_at, id`,
    sql<{ id: string; content_type: string }[]>`
      SELECT p.id::text AS id, p.content_type
        FROM complaint_photos p
        JOIN inspections i ON i.id = p.inspection_id
       WHERE p.complaint_id = ${caseId} AND p.kind = 'inspection'
         AND (p.inspection_id = ${draft.id} OR i.submitted_at IS NOT NULL)
       ORDER BY p.created_at, p.id`,
    getComplaintRules([caseId]),
    getI18n(),
  ]);

  const isStreetlight = c.type === 'light_not_working' || c.type === 'dark_stretch_pole';
  const checklist = c.checklist ?? [];
  const checklistResults = Array.isArray(draft.checklist_results) ? draft.checklist_results : [];

  const deterministicGaps = computeDeterministicGaps({
    checklist,
    checklistResults,
    inspectionPhotosCount: inspectionPhotoRows.length,
    remarks: draft.remarks,
    estimatedCost: draft.estimated_cost,
    supplierRef: draft.supplier_ref,
    isStreetlight,
    checklistItem: i18n.checklistItem,
    t: i18n.t as never,
  });

  if (!hasOpenRouterKey()) {
    await sql`
      UPDATE inspections
         SET ai_gaps = ${sql.json(deterministicGaps)}, updated_at = now()
       WHERE id = ${draft.id} AND submitted_at IS NULL`;
    return { ok: true, aiStatus: 'off', aiGaps: deterministicGaps, aiDraft: draft.ai_draft, aiModel: draft.ai_model };
  }

  try {
    const [complaintPhotos, inspectionPhotos] = await Promise.all([
      Promise.all(complaintPhotoRows.map((p) => readPhotoDataUrlSafe(p.id, p.content_type))).then((urls) =>
        urls.filter((u): u is string => u !== null),
      ),
      Promise.all(inspectionPhotoRows.map((p) => readPhotoDataUrlSafe(p.id, p.content_type))).then((urls) =>
        urls.filter((u): u is string => u !== null),
      ),
    ]);

    const checklistForModel = checklist.map((item) => {
      const entry = checklistResults.find((x) => x.item === item);
      return { item, checked: Boolean(entry?.checked), ...(entry?.note && { note: entry.note }) };
    });

    const rulesForModel = (rulesByCase[caseId] ?? []).map((r) => ({
      ruleKey: r.rule_key,
      documentTitle: r.document_title,
      section: r.section,
      kind: r.kind,
      status: r.status,
      summary: r.summary,
    }));

    const generated = await generateInspectionDraft({
      trackingNumber: c.tracking_number,
      typeName: c.type_name,
      categoryName: c.category_name,
      departmentName: c.department_name,
      wardName: c.ward_name,
      description: c.description,
      descriptionEn: c.description_en,
      severity: draft.severity,
      estimatedCost: draft.estimated_cost,
      supplierRef: draft.supplier_ref,
      isStreetlight,
      remarks: draft.remarks,
      checklist: checklistForModel,
      rules: rulesForModel,
      complaintPhotos,
      inspectionPhotos,
      gapsLang: i18n.lang,
    });

    const mergedGaps = mergeUniqueGaps(deterministicGaps, generated.gaps);
    await sql`
      UPDATE inspections
         SET ai_gaps = ${sql.json(mergedGaps)},
             ai_draft = ${generated.draftMr},
             ai_model = ${generated.model},
             updated_at = now()
       WHERE id = ${draft.id} AND submitted_at IS NULL`;

    return { ok: true, aiStatus: 'done', aiGaps: mergedGaps, aiDraft: generated.draftMr, aiModel: generated.model };
  } catch (error) {
    console.error('inspection draft AI failed:', error instanceof Error ? error.message : error);
    await sql`
      UPDATE inspections
         SET ai_gaps = ${sql.json(deterministicGaps)}, updated_at = now()
       WHERE id = ${draft.id} AND submitted_at IS NULL`;
    return { ok: true, aiStatus: 'failed', aiGaps: deterministicGaps, aiDraft: draft.ai_draft, aiModel: draft.ai_model };
  }
}
