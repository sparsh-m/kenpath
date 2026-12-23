// What the Ward Officer sees and does. Every query is limited to the officer's wards.
import { record } from '@/lib/audit';
import type { FLAG_REASONS, SEVERITIES } from '@/lib/cases';
import { db, transaction } from '@/lib/db';
import { createI18n, type Lang } from '@/lib/i18n';
import type { ChecklistEntry, InspectionRecord } from '@/lib/inspections';
import { generateWardSummary, hasOpenRouterKey } from '@/lib/openrouter';
import type { PhotoCheckSummary } from '@/lib/photo-checks';
import { readPhotoDataUrlSafe } from '@/lib/photos';
import { getComplaintRules } from '@/lib/rules';

export const WARD_TABS = {
  review: ['inspected'],
  completions: ['completion_review'],
  flagged: ['flagged'],
  decided: ['approved', 'rejected', 'closed'],
} as const;
export type WardTab = keyof typeof WARD_TABS;

export type WardDecision = 'approved' | 'returned' | 'rejected' | 'flag_closed' | 'flag_returned';

export type WardCaseSummary = {
  id: string;
  tracking_number: string;
  status: string;
  description: string | null;
  ward: string;
  type: string | null;
  suggested_type: string | null;
  department: string | null;
  severity: (typeof SEVERITIES)[number] | null;
  urgency: number | null;
  urgency_model: string | null;
  priority_score: number;
  priority_override: (typeof SEVERITIES)[number] | null;
  priority_override_reason: string | null;
  repeat_count: number;
  duplicate_count: number;
  created_at: Date;
  deadline_at: Date | null;
  overdue: boolean;
  time_left_seconds: number | null;
  officer: string | null;
  submitted_at: Date | null;
  flag_reason: (typeof FLAG_REASONS)[number] | null;
  flag_note: string | null;
  decided_at: Date | null;
  closed_at: Date | null;
  decision: WardDecision | null;
  has_completion: boolean;
  completion_submitted_at: Date | null;
  completion_ai_improvement: string | null;
  completion_has_ai14_flags: boolean;
  photos: string[];
};

export type WardReviewRecord = {
  id: string;
  decision: WardDecision | null;
  reason: string | null;
  order_text: string | null;
  duplicate_of_id: string | null;
  duplicate_of_tracking: string | null;
  ward_officer: string | null;
  ai_status: 'pending' | 'done' | 'unclear' | 'failed' | 'off';
  ai_summary: string | null;
  ai_contradictions: unknown;
  ai_order_draft: string | null;
  ai_model: string | null;
  ai_generated_at: Date | null;
  decided_at: Date | null;
};

export type DuplicateCandidate = {
  id: string;
  tracking_number: string;
  type: string | null;
  suggested_type: string | null;
  status: string;
  description: string | null;
  ai_matched: boolean;
  distance_m: number | null;
  similarity: number | null;
};

export type WardCompletionRecord = {
  id: string;
  officer: string | null;
  note: string | null;
  submitted_at: Date;
  ai_status: string;
  ai_improvement: string | null;
  ai_improvement_note: string | null;
  ai_model: string | null;
  ward_decision: WardDecision | null;
  ward_reason: string | null;
  ward_decided_at: Date | null;
  photos: PhotoCheckSummary[];
};

export type WardCaseDetail = Omit<
  WardCaseSummary,
  'decided_at' | 'decision' | 'has_completion' | 'completion_submitted_at' | 'completion_ai_improvement' | 'completion_has_ai14_flags'
> & {
  source: 'online' | 'walk_in' | 'phone';
  lng: number;
  lat: number;
  accuracy_m: number | null;
  phone: string | null;
  caller_name: string | null;
  checklist: string[];
  completion_proof: 'photo' | 'night_photo' | null;
  duplicate_of_tracking: string | null;
  ai_emergency: boolean;
  ai_emergency_reason: string | null;
  ai_other_agency: boolean;
  ai_other_agency_name: string | null;
  ai_other_agency_reason: string | null;
  emergency_referred_at: Date | null;
  emergency_service: string | null;
  emergency_note: string | null;
  inspection: InspectionRecord | null;
  inspection_photos: string[];
  inspection_photo_checks: PhotoCheckSummary[];
  completion: WardCompletionRecord | null;
  completions: WardCompletionRecord[];
  completion_photos: string[];
  open_review: WardReviewRecord | null;
  reviews: WardReviewRecord[];
  duplicate_candidates: DuplicateCandidate[];
  rule_match_status: string;
};

/** Ward Officer queues, scoped to `wards` (W1, W2, K3). */
export async function listWardCases(wards: string[], tab: WardTab) {
  const rows = await db()<WardCaseSummary[]>`
    SELECT c.id, c.tracking_number, c.status, c.description, c.ward::text AS ward,
           c.type::text AS type, c.suggested_type::text AS suggested_type,
           c.department::text AS department, c.severity::text AS severity,
           c.urgency, c.urgency_model,
           prio.priority_score, c.priority_override::text AS priority_override, c.priority_override_reason,
           counts.repeat_count, counts.duplicate_count,
           c.created_at, c.deadline_at,
           (c.status NOT IN ('rejected', 'closed') AND c.deadline_at IS NOT NULL AND (c.overdue_at IS NOT NULL OR c.deadline_at <= now())) AS overdue,
           case_time_left_seconds(c.status, c.deadline_at) AS time_left_seconds,
           CASE WHEN o.id IS NOT NULL THEN o.staff_id || ' · ' || o.name ELSE NULL END AS officer,
           sub.submitted_at,
           c.flag_reason::text AS flag_reason, c.flag_note,
           rev.decided_at, c.closed_at, rev.decision::text AS decision,
           (comp.id IS NOT NULL) AS has_completion,
           comp.submitted_at AS completion_submitted_at,
           comp.ai_improvement AS completion_ai_improvement,
           coalesce(comp.has_ai14_flags, false) AS completion_has_ai14_flags,
           ARRAY(
             SELECT id::text FROM complaint_photos
              WHERE complaint_id = c.id AND kind IN ('complaint', 'inspection', 'completion')
              ORDER BY CASE kind WHEN 'completion' THEN 0 WHEN 'complaint' THEN 1 ELSE 2 END, created_at, id
           ) AS photos
      FROM complaints c
      CROSS JOIN LATERAL (
        SELECT case_spot_repeat_count(c.id, c.ward, c.location, c.created_at) AS repeat_count,
               case_duplicate_count(c.id) AS duplicate_count
      ) counts
      CROSS JOIN LATERAL (
        SELECT case_priority_score(c.urgency, c.priority_override, c.status, c.deadline_at, c.deadline_hours, counts.repeat_count, counts.duplicate_count) AS priority_score
      ) prio
      LEFT JOIN users o ON o.id = c.officer_id
      LEFT JOIN LATERAL (
        SELECT submitted_at FROM inspections
         WHERE complaint_id = c.id AND submitted_at IS NOT NULL
         ORDER BY submitted_at DESC, id DESC LIMIT 1
      ) sub ON true
      LEFT JOIN LATERAL (
        SELECT decided_at, decision FROM ward_reviews
         WHERE complaint_id = c.id AND decided_at IS NOT NULL
         ORDER BY decided_at DESC, id DESC LIMIT 1
      ) rev ON true
      LEFT JOIN LATERAL (
        SELECT cmp.id, cmp.submitted_at, cmp.ai_improvement,
               EXISTS(
                 SELECT 1 FROM complaint_photos cp
                  WHERE cp.completion_id = cmp.id AND jsonb_array_length(cp.ai_authenticity_flags) > 0
               ) AS has_ai14_flags
          FROM completions cmp
         WHERE cmp.complaint_id = c.id
         ORDER BY cmp.submitted_at DESC, cmp.id DESC LIMIT 1
      ) comp ON true
     WHERE c.ward::text = ANY(${wards}) AND c.status::text = ANY(${[...WARD_TABS[tab]]})
     ORDER BY CASE WHEN ${tab} = 'decided' THEN coalesce(c.closed_at, rev.decided_at) END DESC NULLS LAST,
              (c.status NOT IN ('rejected', 'closed') AND c.deadline_at IS NOT NULL AND (c.overdue_at IS NOT NULL OR c.deadline_at <= now())) DESC,
              CASE c.priority_override WHEN 'high' THEN 2 WHEN 'low' THEN 0 ELSE 1 END DESC,
              (c.urgency IS NOT NULL OR c.priority_override IS NOT NULL) DESC,
              prio.priority_score DESC,
              c.deadline_at ASC NULLS LAST,
              CASE WHEN ${tab} = 'completions' THEN comp.submitted_at ELSE sub.submitted_at END ASC NULLS LAST,
              c.created_at ASC
     LIMIT 50`;
  return [...rows];
}

export async function countWardCases(wards: string[]) {
  const rows = await db()<{ status: string; n: number }[]>`
    SELECT status::text AS status, count(*)::int AS n
      FROM complaints
     WHERE ward::text = ANY(${wards}) AND status IN ('inspected', 'completion_review', 'flagged', 'approved', 'rejected', 'closed')
     GROUP BY 1`;
  const of = new Map(rows.map((r) => [r.status, r.n]));
  return Object.fromEntries(
    Object.entries(WARD_TABS).map(([tab, statuses]) => [tab, statuses.reduce((sum, s) => sum + (of.get(s) ?? 0), 0)]),
  ) as Record<WardTab, number>;
}

export async function getWardCase(wards: string[], caseId: string): Promise<WardCaseDetail | null> {
  if (!/^\d+$/.test(caseId)) return null;
  const sql = db();
  const [c] = await sql<
    Omit<
      WardCaseDetail,
      | 'inspection'
      | 'inspection_photos'
      | 'inspection_photo_checks'
      | 'completion'
      | 'completions'
      | 'completion_photos'
      | 'open_review'
      | 'reviews'
      | 'duplicate_candidates'
    >[]
  >`
    SELECT c.id, c.tracking_number, c.status, c.source, c.description, c.ward::text AS ward,
           c.type::text AS type, c.suggested_type::text AS suggested_type,
           c.department::text AS department, c.severity::text AS severity,
           t.completion_proof::text AS completion_proof,
           c.urgency, c.urgency_model,
           prio.priority_score, c.priority_override::text AS priority_override, c.priority_override_reason,
           counts.repeat_count, counts.duplicate_count,
           ST_X(c.location) AS lng, ST_Y(c.location) AS lat, c.accuracy_m,
           c.created_at, c.deadline_at, c.closed_at,
           (c.status NOT IN ('rejected', 'closed') AND c.deadline_at IS NOT NULL AND (c.overdue_at IS NOT NULL OR c.deadline_at <= now())) AS overdue,
           case_time_left_seconds(c.status, c.deadline_at) AS time_left_seconds,
           CASE WHEN o.id IS NOT NULL THEN o.staff_id || ' · ' || o.name ELSE NULL END AS officer,
           sub.submitted_at,
           c.flag_reason::text AS flag_reason, c.flag_note,
           dup.tracking_number AS duplicate_of_tracking,
           c.ai_emergency, c.ai_emergency_reason,
           c.ai_other_agency, c.ai_other_agency_name, c.ai_other_agency_reason,
           c.emergency_referred_at, c.emergency_service, c.emergency_note,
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
      LEFT JOIN users o ON o.id = c.officer_id
      LEFT JOIN complaints dup ON dup.id = c.duplicate_of_id
      LEFT JOIN LATERAL (
        SELECT submitted_at FROM inspections
         WHERE complaint_id = c.id AND submitted_at IS NOT NULL
         ORDER BY submitted_at DESC, id DESC LIMIT 1
      ) sub ON true
     WHERE c.id = ${caseId} AND c.ward::text = ANY(${wards})
       AND c.status IN ('inspected', 'completion_review', 'flagged', 'approved', 'rejected', 'closed')`;
  if (!c) return null;

  const [inspection] = await sql<InspectionRecord[]>`
    SELECT id, checklist_results, remarks, severity::text AS severity, estimated_cost::text AS estimated_cost,
           supplier_ref, ai_gaps, ai_draft, ai_model, report, submitted_at, updated_at
      FROM inspections
     WHERE complaint_id = ${caseId} AND submitted_at IS NOT NULL
     ORDER BY submitted_at DESC, id DESC
     LIMIT 1`;

  const inspectionPhotoChecks: PhotoCheckSummary[] = inspection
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
    : [];
  const inspectionPhotos = inspectionPhotoChecks.map((p) => p.id);

  const [openReview] = await sql<WardReviewRecord[]>`
    SELECT id, decision::text AS decision, reason, order_text, duplicate_of_id,
           NULL::text AS duplicate_of_tracking, NULL::text AS ward_officer,
           ai_status::text AS ai_status, ai_summary, ai_contradictions, ai_order_draft, ai_model, ai_generated_at, decided_at
      FROM ward_reviews
     WHERE complaint_id = ${caseId} AND decided_at IS NULL
     LIMIT 1`;

  const reviews = await sql<WardReviewRecord[]>`
    SELECT wr.id, wr.decision::text AS decision, wr.reason, wr.order_text, wr.duplicate_of_id,
           dup.tracking_number AS duplicate_of_tracking,
           CASE WHEN wo.id IS NOT NULL THEN wo.staff_id || ' · ' || wo.name ELSE NULL END AS ward_officer,
           wr.ai_status::text AS ai_status, wr.ai_summary, wr.ai_contradictions, wr.ai_order_draft, wr.ai_model, wr.ai_generated_at, wr.decided_at
      FROM ward_reviews wr
      LEFT JOIN users wo ON wo.id = wr.ward_officer_id
      LEFT JOIN complaints dup ON dup.id = wr.duplicate_of_id
     WHERE wr.complaint_id = ${caseId} AND wr.decided_at IS NOT NULL
     ORDER BY wr.decided_at DESC, wr.id DESC`;

  const duplicateCandidates =
    c.status === 'flagged'
      ? await sql<DuplicateCandidate[]>`
          SELECT cand.id, cand.tracking_number, cand.type::text AS type, cand.suggested_type::text AS suggested_type,
                 cand.status::text AS status, left(cand.description, 120) AS description,
                 (cdc.candidate_id IS NOT NULL) AS ai_matched,
                 cdc.distance_m, cdc.similarity
            FROM complaints cand
            LEFT JOIN complaint_duplicate_candidates cdc
              ON cdc.complaint_id = ${caseId} AND cdc.candidate_id = cand.id
           WHERE cand.ward = ${c.ward}::ward_code AND cand.id <> ${caseId} AND cand.status NOT IN ('rejected', 'closed')
           ORDER BY (cdc.candidate_id IS NOT NULL) DESC,
                    cdc.similarity DESC NULLS LAST,
                    cdc.distance_m ASC NULLS LAST,
                    cand.created_at DESC
           LIMIT 30`
      : [];

  const rawCompletions = await sql<Omit<WardCompletionRecord, 'photos'>[]>`
    SELECT comp.id,
           CASE WHEN co.id IS NOT NULL THEN co.staff_id || ' · ' || co.name ELSE NULL END AS officer,
           comp.note, comp.submitted_at,
           comp.ai_status::text AS ai_status,
           comp.ai_improvement, comp.ai_improvement_note, comp.ai_model,
           comp.ward_decision::text AS ward_decision, comp.ward_reason, comp.ward_decided_at
      FROM completions comp
      LEFT JOIN users co ON co.id = comp.officer_id
     WHERE comp.complaint_id = ${caseId}
     ORDER BY comp.submitted_at DESC, comp.id DESC`;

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
  const completions: WardCompletionRecord[] = rawCompletions.map((comp) => ({
    ...comp,
    photos: photosByCompletion.get(comp.id) ?? [],
  }));
  const completion = completions[0] ?? null;
  const completionPhotos = completion ? completion.photos.map((p) => p.id) : [];

  return {
    ...c,
    inspection: inspection ?? null,
    inspection_photos: inspectionPhotos,
    inspection_photo_checks: inspectionPhotoChecks,
    completion,
    completions,
    completion_photos: completionPhotos,
    open_review: openReview ?? null,
    reviews: [...reviews],
    duplicate_candidates: [...duplicateCandidates],
  };
}

type Actor = { id: string; staffId: string; wards: { code: string }[] };
type LockedWardCase = {
  id: string;
  tracking_number: string;
  status: string;
  ward: string;
  officer_id: string | null;
  flag_reason: string | null;
};

export type WardActionError = 'caseInvalid' | 'reasonNeeded' | 'needOrder' | 'needDuplicate' | 'invalidDuplicate';
export type WardActionResult = { ok: true; trackingNumber: string } | { ok: false; error: WardActionError };

function onWardCase(
  actor: Actor,
  caseId: string,
  from: readonly string[],
  work: (sql: Parameters<Parameters<typeof transaction>[0]>[0], c: LockedWardCase) => Promise<WardActionResult>,
): Promise<WardActionResult> {
  if (!/^\d+$/.test(caseId)) return Promise.resolve({ ok: false, error: 'caseInvalid' });
  return transaction(async (sql) => {
    const [c] = await sql<LockedWardCase[]>`
      SELECT id, tracking_number, status, ward::text AS ward, officer_id, flag_reason::text AS flag_reason
        FROM complaints
       WHERE id = ${caseId} AND ward::text = ANY(${actor.wards.map((w) => w.code)})
       FOR UPDATE`;
    return c && from.includes(c.status) ? work(sql, c) : { ok: false, error: 'caseInvalid' };
  });
}

async function saveReviewRow(
  sql: Parameters<Parameters<typeof transaction>[0]>[0],
  params: {
    complaintId: string;
    inspectionId: string | null;
    wardOfficerId: string;
    decision: WardDecision;
    reason: string | null;
    orderText: string | null;
    duplicateOfId: string | null;
  },
) {
  const [open] = await sql<{ id: string; ai_order_draft: string | null }[]>`
    SELECT id, ai_order_draft FROM ward_reviews
     WHERE complaint_id = ${params.complaintId} AND decided_at IS NULL
     FOR UPDATE`;

  if (open) {
    await sql`
      UPDATE ward_reviews
         SET inspection_id = coalesce(${params.inspectionId}, inspection_id),
             ward_officer_id = ${params.wardOfficerId},
             decision = ${params.decision}::ward_decision,
             reason = ${params.reason},
             order_text = ${params.orderText},
             duplicate_of_id = ${params.duplicateOfId},
             decided_at = now(),
             updated_at = now()
       WHERE id = ${open.id}`;
  } else {
    await sql`
      INSERT INTO ward_reviews (complaint_id, inspection_id, ward_officer_id, decision, reason, order_text, duplicate_of_id, decided_at)
      VALUES (${params.complaintId}, ${params.inspectionId}, ${params.wardOfficerId}, ${params.decision}::ward_decision,
              ${params.reason}, ${params.orderText}, ${params.duplicateOfId}, now())`;
  }
  return open?.ai_order_draft ?? null;
}

async function latestInspectionId(sql: Parameters<Parameters<typeof transaction>[0]>[0], complaintId: string) {
  const [row] = await sql<{ id: string }[]>`
    SELECT id FROM inspections
     WHERE complaint_id = ${complaintId} AND submitted_at IS NOT NULL
     ORDER BY submitted_at DESC, id DESC
     LIMIT 1`;
  return row?.id ?? null;
}

/** Confirms order and approves an inspected case so the Field Officer can complete the work (W2). */
export function approveWardCase(
  actor: Actor,
  caseId: string,
  input: { reason: string; orderText: string },
  address: string,
) {
  const orderText = input.orderText.replace(/\r\n/g, '\n').trim().slice(0, 4000);
  const reason = input.reason.replace(/\r\n/g, '\n').trim().slice(0, 1000) || null;
  if (!orderText) return Promise.resolve<WardActionResult>({ ok: false, error: 'needOrder' });

  return onWardCase(actor, caseId, ['inspected'], async (sql, c) => {
    const inspectionId = await latestInspectionId(sql, caseId);
    const aiDraft = await saveReviewRow(sql, {
      complaintId: caseId,
      inspectionId,
      wardOfficerId: actor.id,
      decision: 'approved',
      reason,
      orderText,
      duplicateOfId: null,
    });
    const normalizedAiDraft = aiDraft ? aiDraft.replace(/\r\n/g, '\n').trim().slice(0, 4000) : null;
    await sql`UPDATE complaints SET status = 'approved' WHERE id = ${caseId}`;
    await record(sql, {
      actor,
      action: 'case_approved',
      target: c.tracking_number,
      old: { status: 'inspected' },
      new: {
        ...(reason && { reason }),
        order: orderText,
        ...(normalizedAiDraft !== null && { ai_order_edited: orderText !== normalizedAiDraft }),
      },
      address,
    });
    return { ok: true, trackingNumber: c.tracking_number };
  });
}

/** Returns an inspected case to the assigned Field Officer for re-inspection (W2, D39). */
export function returnWardCaseToField(actor: Actor, caseId: string, reasonRaw: string, address: string) {
  const reason = reasonRaw.trim().slice(0, 500);
  if (!reason) return Promise.resolve<WardActionResult>({ ok: false, error: 'reasonNeeded' });

  return onWardCase(actor, caseId, ['inspected'], async (sql, c) => {
    if (!c.officer_id) return { ok: false, error: 'caseInvalid' };
    const [officer] = await sql<{ staff_id: string }[]>`SELECT staff_id FROM users WHERE id = ${c.officer_id}`;
    const inspectionId = await latestInspectionId(sql, caseId);
    await saveReviewRow(sql, {
      complaintId: caseId,
      inspectionId,
      wardOfficerId: actor.id,
      decision: 'returned',
      reason,
      orderText: null,
      duplicateOfId: null,
    });
    await sql`UPDATE complaints SET status = 'assigned', ward_return_reason = ${reason} WHERE id = ${caseId}`;
    await record(sql, {
      actor,
      action: 'ward_returned',
      target: c.tracking_number,
      old: { status: 'inspected', ...(officer && { officer: officer.staff_id }) },
      new: { ...(officer && { officer: officer.staff_id }), reason },
      address,
    });
    return { ok: true, trackingNumber: c.tracking_number };
  });
}

/** Rejects an inspected case as not justified with a reason and confirmed order (W2, D38, D42). */
export function rejectWardCase(
  actor: Actor,
  caseId: string,
  input: { reason: string; orderText: string },
  address: string,
) {
  const reason = input.reason.replace(/\r\n/g, '\n').trim().slice(0, 1000);
  const orderText = input.orderText.replace(/\r\n/g, '\n').trim().slice(0, 4000);
  if (!reason) return Promise.resolve<WardActionResult>({ ok: false, error: 'reasonNeeded' });
  if (!orderText) return Promise.resolve<WardActionResult>({ ok: false, error: 'needOrder' });

  return onWardCase(actor, caseId, ['inspected'], async (sql, c) => {
    const inspectionId = await latestInspectionId(sql, caseId);
    const aiDraft = await saveReviewRow(sql, {
      complaintId: caseId,
      inspectionId,
      wardOfficerId: actor.id,
      decision: 'rejected',
      reason,
      orderText,
      duplicateOfId: null,
    });
    const normalizedAiDraft = aiDraft ? aiDraft.replace(/\r\n/g, '\n').trim().slice(0, 4000) : null;
    await sql`UPDATE complaints SET status = 'rejected', closed_at = now() WHERE id = ${caseId}`;
    await record(sql, {
      actor,
      action: 'case_rejected',
      target: c.tracking_number,
      old: { status: 'inspected' },
      new: {
        reason,
        order: orderText,
        ...(normalizedAiDraft !== null && { ai_order_edited: orderText !== normalizedAiDraft }),
      },
      address,
    });
    return { ok: true, trackingNumber: c.tracking_number };
  });
}

/** Closes a Complaint-Officer-flagged case (K3: duplicate, other agency, spam, other) with an order (D38, D42). */
export function closeFlaggedCase(
  actor: Actor,
  caseId: string,
  input: { reason: string; orderText: string; duplicateOf: string },
  address: string,
) {
  const reason = input.reason.trim().slice(0, 1000);
  const orderText = input.orderText.trim().slice(0, 4000);
  const duplicateOf = input.duplicateOf.trim();
  if (!reason) return Promise.resolve<WardActionResult>({ ok: false, error: 'reasonNeeded' });
  if (!orderText) return Promise.resolve<WardActionResult>({ ok: false, error: 'needOrder' });

  return onWardCase(actor, caseId, ['flagged'], async (sql, c) => {
    if (c.flag_reason === 'duplicate' && !duplicateOf) {
      return { ok: false, error: 'needDuplicate' };
    }

    let dupId: string | null = null;
    let dupTracking: string | null = null;
    if (duplicateOf) {
      if (!/^\d+$/.test(duplicateOf) || duplicateOf === caseId) {
        return { ok: false, error: 'invalidDuplicate' };
      }
      const [dup] = await sql<{ id: string; tracking_number: string }[]>`
        SELECT id, tracking_number FROM complaints
         WHERE id = ${duplicateOf} AND ward = ${c.ward}::ward_code AND id <> ${caseId}`;
      if (!dup) return { ok: false, error: 'invalidDuplicate' };
      dupId = dup.id;
      dupTracking = dup.tracking_number;
    }

    await saveReviewRow(sql, {
      complaintId: caseId,
      inspectionId: null,
      wardOfficerId: actor.id,
      decision: 'flag_closed',
      reason,
      orderText,
      duplicateOfId: dupId,
    });
    await sql`
      UPDATE complaints SET status = 'closed', duplicate_of_id = ${dupId}, closed_at = now()
       WHERE id = ${caseId}`;
    await record(sql, {
      actor,
      action: 'flag_closed',
      target: c.tracking_number,
      old: { status: 'flagged', flag_reason: c.flag_reason },
      new: {
        flag_reason: c.flag_reason,
        ...(dupTracking && { duplicate_of: dupTracking }),
        reason,
        order: orderText,
      },
      address,
    });
    return { ok: true, trackingNumber: c.tracking_number };
  });
}

/** Sends a wrongly flagged case back to the Complaint Officer queue (D39). */
export function returnFlaggedCaseToRouting(actor: Actor, caseId: string, reasonRaw: string, address: string) {
  const reason = reasonRaw.trim().slice(0, 500);
  if (!reason) return Promise.resolve<WardActionResult>({ ok: false, error: 'reasonNeeded' });

  return onWardCase(actor, caseId, ['flagged'], async (sql, c) => {
    await saveReviewRow(sql, {
      complaintId: caseId,
      inspectionId: null,
      wardOfficerId: actor.id,
      decision: 'flag_returned',
      reason,
      orderText: null,
      duplicateOfId: null,
    });
    await sql`
      UPDATE complaints
         SET status = 'returned', return_reason = ${reason}, flag_reason = NULL, flag_note = NULL
       WHERE id = ${caseId}`;
    await record(sql, {
      actor,
      action: 'flag_returned',
      target: c.tracking_number,
      old: { status: 'flagged', flag_reason: c.flag_reason },
      new: { reason },
      address,
    });
    return { ok: true, trackingNumber: c.tracking_number };
  });
}

/** Accepts a held completion photo batch and closes the case (W3, D81). */
export function acceptWardCompletion(actor: Actor, caseId: string, reasonRaw: string, address: string) {
  const reason = reasonRaw.replace(/\r\n/g, '\n').trim().slice(0, 1000) || null;

  return onWardCase(actor, caseId, ['completion_review'], async (sql, c) => {
    const [comp] = await sql<{ id: string; ai_improvement: string | null }[]>`
      SELECT id, ai_improvement
        FROM completions
       WHERE complaint_id = ${caseId} AND ward_decision IS NULL
       ORDER BY submitted_at DESC, id DESC
       LIMIT 1
       FOR UPDATE`;
    if (!comp) return { ok: false, error: 'caseInvalid' };

    await sql`
      UPDATE completions
         SET ward_decision = 'approved'::ward_decision,
             ward_officer_id = ${actor.id},
             ward_reason = ${reason},
             ward_decided_at = now()
       WHERE id = ${comp.id}`;

    await sql`
      UPDATE complaints
         SET status = 'closed', closed_at = now(), completion_return_reason = NULL
       WHERE id = ${caseId}`;

    await record(sql, {
      actor,
      action: 'completion_accepted',
      target: c.tracking_number,
      old: { status: 'completion_review' },
      new: {
        status: 'closed',
        ...(comp.ai_improvement && { ai_improvement: comp.ai_improvement }),
        ...(reason && { reason }),
      },
      address,
    });
    return { ok: true, trackingNumber: c.tracking_number };
  });
}

/** Returns a held completion photo batch to the Field Officer for a genuine re-upload (W3, D81). */
export function returnWardCompletionToField(actor: Actor, caseId: string, reasonRaw: string, address: string) {
  const reason = reasonRaw.replace(/\r\n/g, '\n').trim().slice(0, 500);
  if (!reason) return Promise.resolve<WardActionResult>({ ok: false, error: 'reasonNeeded' });

  return onWardCase(actor, caseId, ['completion_review'], async (sql, c) => {
    if (!c.officer_id) return { ok: false, error: 'caseInvalid' };
    const [comp] = await sql<{ id: string }[]>`
      SELECT id
        FROM completions
       WHERE complaint_id = ${caseId} AND ward_decision IS NULL
       ORDER BY submitted_at DESC, id DESC
       LIMIT 1
       FOR UPDATE`;
    if (!comp) return { ok: false, error: 'caseInvalid' };

    const [officer] = await sql<{ staff_id: string }[]>`SELECT staff_id FROM users WHERE id = ${c.officer_id}`;

    await sql`
      UPDATE completions
         SET ward_decision = 'returned'::ward_decision,
             ward_officer_id = ${actor.id},
             ward_reason = ${reason},
             ward_decided_at = now()
       WHERE id = ${comp.id}`;

    await sql`
      UPDATE complaints
         SET status = 'approved', completion_return_reason = ${reason}
       WHERE id = ${caseId}`;

    await record(sql, {
      actor,
      action: 'completion_returned',
      target: c.tracking_number,
      old: { status: 'completion_review', ...(officer && { officer: officer.staff_id }) },
      new: { ...(officer && { officer: officer.staff_id }), reason },
      address,
    });
    return { ok: true, trackingNumber: c.tracking_number };
  });
}

export type WardSummaryAiStatus = 'done' | 'off' | 'failed';
export type WardSummaryResult =
  | {
      ok: true;
      aiStatus: WardSummaryAiStatus;
      aiSummary: string | null;
      aiContradictions: string[];
      aiOrderDraft: string | null;
      aiModel: string | null;
    }
  | { ok: false; error: 'caseInvalid' };

const DETERMINISTIC_FO_GAP_PREFIXES = [
  'Checklist item unchecked:',
  'No inspection photo uploaded yet',
  'Site remarks are empty.',
  'Estimated cost is not filled in.',
  'Streetlight supplier reference number',
  'तपासणी सूचीतील मुद्दा बाकी:',
  'अद्याप पाहणी छायाचित्र जोडलेले नाही',
  'जागेवरील निरीक्षणे रिकामी आहेत.',
  'अंदाजित खर्च भरलेला नाही.',
  'पथदिव्याचा पुरवठादार संदर्भ क्रमांक',
];

function computeDeterministicContradictions(params: {
  routedSeverity: string | null;
  suggestedSeverity: string | null;
  inspectionSeverity: string;
  estimatedCost: string | null;
  supplierRef: string | null;
  isStreetlight: boolean;
  checklist: string[];
  checklistResults: ChecklistEntry[];
  inspectionAiGaps: string[];
  aiEmergency: boolean;
  emergencyReferred: boolean;
  aiOtherAgency: boolean;
  aiOtherAgencyName: string | null;
  duplicateCount: number;
  checklistItem: (english: string) => string;
  t: (key: never, values?: Record<string, string | number>) => string;
}): string[] {
  const out: string[] = [];

  if (params.routedSeverity && params.routedSeverity !== params.inspectionSeverity) {
    out.push(
      params.t('wardContraSeverityChanged' as never, {
        from: params.t(params.routedSeverity as never),
        to: params.t(params.inspectionSeverity as never),
      }),
    );
  }
  if (
    params.suggestedSeverity &&
    params.suggestedSeverity !== params.inspectionSeverity &&
    params.suggestedSeverity !== params.routedSeverity
  ) {
    out.push(
      params.t('wardContraIntakeSeverityDiff' as never, {
        suggested: params.t(params.suggestedSeverity as never),
        inspected: params.t(params.inspectionSeverity as never),
      }),
    );
  }

  for (const raw of params.checklist) {
    const entry = params.checklistResults.find((x) => x.item === raw);
    if (!entry?.checked) {
      out.push(params.t('wardContraUncheckedItem' as never, { item: params.checklistItem(raw) }));
    }
  }

  for (const gap of params.inspectionAiGaps) {
    if (!DETERMINISTIC_FO_GAP_PREFIXES.some((prefix) => gap.startsWith(prefix))) {
      out.push(params.t('wardContraUnaddressedAiGap' as never, { gap }));
    }
  }

  const numericCost = params.estimatedCost === null ? null : Number(params.estimatedCost);
  if (params.inspectionSeverity === 'high' && numericCost !== null && Number.isFinite(numericCost) && numericCost === 0) {
    out.push(params.t('wardContraZeroCostHighSeverity' as never));
  }

  if (params.isStreetlight && (!params.supplierRef || !params.supplierRef.trim())) {
    out.push(params.t('wardContraMissingSupplierRef' as never));
  }

  if (params.aiEmergency && !params.emergencyReferred) {
    out.push(params.t('wardContraEmergencyUnreferred' as never));
  }

  if (params.aiOtherAgency) {
    out.push(
      params.t('wardContraOtherAgencyFlag' as never, {
        agency: params.aiOtherAgencyName ?? params.t('other_agency' as never),
      }),
    );
  }

  if (params.duplicateCount > 0) {
    out.push(params.t('wardContraDuplicateCandidates' as never, { n: params.duplicateCount }));
  }

  return out;
}

function mergeUniqueContradictions(deterministic: string[], ai: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of [...deterministic, ...ai]) {
    const clean = item.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

/**
 * Generates AI7 (case summary & deterministic + multimodal contradictions) and AI8 (Marathi order draft)
 * for an inspected case, running OpenRouter HTTP calls outside any DB transaction and re-verifying
 * `status = 'inspected'` under `FOR UPDATE` before upserting the open `ward_reviews` row (D74-D78, T1).
 */
export async function summarizeWardCase(
  caseId: string,
  lang: Lang = 'mr',
  allowedWards?: string[],
): Promise<WardSummaryResult> {
  if (!/^\d+$/.test(caseId)) return { ok: false, error: 'caseInvalid' };
  const sql = db();
  const i18n = createI18n(lang);

  const [c] = await sql<{
    id: string;
    tracking_number: string;
    status: string;
    ward: string;
    ward_name: string;
    type: string | null;
    type_name: string;
    category_name: string;
    department_name: string;
    description: string | null;
    description_en: string | null;
    suggested_severity: string | null;
    checklist: string[] | null;
    ai_emergency: boolean;
    ai_emergency_reason: string | null;
    emergency_referred_at: Date | null;
    ai_other_agency: boolean;
    ai_other_agency_name: string | null;
    ai_other_agency_reason: string | null;
    repeat_count: number;
    duplicate_count: number;
  }[]>`
    SELECT c.id, c.tracking_number, c.status::text AS status, c.ward::text AS ward,
           w.name AS ward_name, c.type::text AS type,
           coalesce(t.name, c.type::text, c.suggested_type::text, '') AS type_name,
           coalesce(cat.name, '') AS category_name,
           coalesce(d.name, c.department::text, '') AS department_name,
           c.description, c.description_en,
           c.suggested_severity::text AS suggested_severity,
           coalesce(c.checklist, '{}') AS checklist,
           c.ai_emergency, c.ai_emergency_reason, c.emergency_referred_at,
           c.ai_other_agency, c.ai_other_agency_name, c.ai_other_agency_reason,
           counts.repeat_count, counts.duplicate_count
      FROM complaints c
      JOIN wards w ON w.code = c.ward
      CROSS JOIN LATERAL (
        SELECT case_spot_repeat_count(c.id, c.ward, c.location, c.created_at) AS repeat_count,
               case_duplicate_count(c.id) AS duplicate_count
      ) counts
      LEFT JOIN complaint_types t ON t.code = coalesce(c.type, c.suggested_type)
      LEFT JOIN categories cat ON cat.code = t.category
      LEFT JOIN departments d ON d.code = c.department
     WHERE c.id = ${caseId}`;

  if (!c || c.status !== 'inspected') return { ok: false, error: 'caseInvalid' };
  if (allowedWards && !allowedWards.includes(c.ward)) return { ok: false, error: 'caseInvalid' };

  const [inspection] = await sql<{
    id: string;
    checklist_results: ChecklistEntry[];
    remarks: string | null;
    severity: string;
    estimated_cost: string | null;
    supplier_ref: string | null;
    ai_gaps: unknown;
    report: string | null;
  }[]>`
    SELECT id, checklist_results, remarks, severity::text AS severity,
           estimated_cost::text AS estimated_cost, supplier_ref, ai_gaps, report
      FROM inspections
     WHERE complaint_id = ${caseId} AND submitted_at IS NOT NULL
     ORDER BY submitted_at DESC, id DESC
     LIMIT 1`;

  if (!inspection) return { ok: false, error: 'caseInvalid' };

  const [routedRow, priorReviews, complaintPhotoRows, inspectionPhotoRows, rulesByCase, openRow] = await Promise.all([
    sql<{ routed_severity: string | null }[]>`
      SELECT coalesce(
        (SELECT old_value->>'severity' FROM case_history
          WHERE target = ${c.tracking_number} AND action = 'inspection_submitted'
          ORDER BY id DESC LIMIT 1),
        (SELECT new_value->>'severity' FROM case_history
          WHERE target = ${c.tracking_number} AND action = 'case_assigned'
          ORDER BY id DESC LIMIT 1)
      ) AS routed_severity`,
    sql<{ decision: string | null; reason: string | null; decided_at: Date | null }[]>`
      SELECT decision::text AS decision, reason, decided_at
        FROM ward_reviews
       WHERE complaint_id = ${caseId} AND decided_at IS NOT NULL
       ORDER BY decided_at DESC, id DESC`,
    sql<{ id: string; content_type: string }[]>`
      SELECT id::text AS id, content_type FROM complaint_photos
       WHERE complaint_id = ${caseId} AND kind = 'complaint'
       ORDER BY created_at, id`,
    sql<{ id: string; content_type: string }[]>`
      SELECT p.id::text AS id, p.content_type
        FROM complaint_photos p
        JOIN inspections i ON i.id = p.inspection_id
       WHERE p.complaint_id = ${caseId} AND p.kind = 'inspection' AND i.submitted_at IS NOT NULL
       ORDER BY p.created_at, p.id`,
    getComplaintRules([caseId]),
    sql<{ ai_summary: string | null; ai_order_draft: string | null; ai_model: string | null }[]>`
      SELECT ai_summary, ai_order_draft, ai_model
        FROM ward_reviews
       WHERE complaint_id = ${caseId} AND decided_at IS NULL
       LIMIT 1`,
  ]);

  const routedSeverity = routedRow[0]?.routed_severity ?? null;
  const checklist = c.checklist ?? [];
  const checklistResults = Array.isArray(inspection.checklist_results) ? inspection.checklist_results : [];
  const inspectionAiGaps = Array.isArray(inspection.ai_gaps)
    ? inspection.ai_gaps.filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
    : [];
  const isStreetlight = c.type === 'light_not_working' || c.type === 'dark_stretch_pole';

  const deterministicContradictions = computeDeterministicContradictions({
    routedSeverity,
    suggestedSeverity: c.suggested_severity,
    inspectionSeverity: inspection.severity,
    estimatedCost: inspection.estimated_cost,
    supplierRef: inspection.supplier_ref,
    isStreetlight,
    checklist,
    checklistResults,
    inspectionAiGaps,
    aiEmergency: c.ai_emergency,
    emergencyReferred: Boolean(c.emergency_referred_at),
    aiOtherAgency: c.ai_other_agency,
    aiOtherAgencyName: c.ai_other_agency_name,
    duplicateCount: c.duplicate_count,
    checklistItem: i18n.checklistItem,
    t: i18n.t as never,
  });

  const existingOpen = openRow[0] ?? null;

  async function persistWardSummary(params: {
    aiStatus: WardSummaryAiStatus;
    summary: string | null;
    contradictions: string[];
    orderDraft: string | null;
    model: string | null;
    preserveExistingOnFailure: boolean;
  }): Promise<boolean> {
    return transaction(async (tx) => {
      const [locked] = await tx<{ status: string }[]>`
        SELECT status::text AS status FROM complaints WHERE id = ${caseId} FOR UPDATE`;
      if (!locked || locked.status !== 'inspected') return false;

      const [latestInspection] = await tx<{ id: string }[]>`
        SELECT id FROM inspections
         WHERE complaint_id = ${caseId} AND submitted_at IS NOT NULL
         ORDER BY submitted_at DESC, id DESC
         LIMIT 1`;
      if (!latestInspection || latestInspection.id !== inspection.id) return false;

      if (params.preserveExistingOnFailure) {
        await tx`
          INSERT INTO ward_reviews (
            complaint_id, inspection_id, ai_status, ai_summary, ai_contradictions, ai_order_draft, ai_model, ai_generated_at
          )
          VALUES (
            ${caseId}, ${inspection.id}, ${params.aiStatus}::suggestion_status,
            ${params.summary}, ${tx.json(params.contradictions)}, ${params.orderDraft}, ${params.model}, now()
          )
          ON CONFLICT (complaint_id) WHERE decided_at IS NULL DO UPDATE
            SET inspection_id = excluded.inspection_id,
                ai_status = excluded.ai_status,
                ai_contradictions = excluded.ai_contradictions,
                ai_summary = coalesce(ward_reviews.ai_summary, excluded.ai_summary),
                ai_order_draft = coalesce(ward_reviews.ai_order_draft, excluded.ai_order_draft),
                ai_model = coalesce(ward_reviews.ai_model, excluded.ai_model),
                ai_generated_at = now(),
                updated_at = now()`;
      } else {
        await tx`
          INSERT INTO ward_reviews (
            complaint_id, inspection_id, ai_status, ai_summary, ai_contradictions, ai_order_draft, ai_model, ai_generated_at
          )
          VALUES (
            ${caseId}, ${inspection.id}, ${params.aiStatus}::suggestion_status,
            ${params.summary}, ${tx.json(params.contradictions)}, ${params.orderDraft}, ${params.model}, now()
          )
          ON CONFLICT (complaint_id) WHERE decided_at IS NULL DO UPDATE
            SET inspection_id = excluded.inspection_id,
                ai_status = excluded.ai_status,
                ai_summary = excluded.ai_summary,
                ai_contradictions = excluded.ai_contradictions,
                ai_order_draft = excluded.ai_order_draft,
                ai_model = excluded.ai_model,
                ai_generated_at = now(),
                updated_at = now()`;
      }
      return true;
    });
  }

  if (!hasOpenRouterKey()) {
    const saved = await persistWardSummary({
      aiStatus: 'off',
      summary: null,
      contradictions: deterministicContradictions,
      orderDraft: null,
      model: null,
      preserveExistingOnFailure: true,
    });
    if (!saved) return { ok: false, error: 'caseInvalid' };
    return {
      ok: true,
      aiStatus: 'off',
      aiSummary: existingOpen?.ai_summary ?? null,
      aiContradictions: deterministicContradictions,
      aiOrderDraft: existingOpen?.ai_order_draft ?? null,
      aiModel: existingOpen?.ai_model ?? null,
    };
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

    const generated = await generateWardSummary({
      trackingNumber: c.tracking_number,
      wardName: c.ward_name,
      typeName: c.type_name,
      categoryName: c.category_name,
      departmentName: c.department_name,
      description: c.description,
      descriptionEn: c.description_en,
      routedSeverity,
      suggestedSeverity: c.suggested_severity,
      repeatCount: c.repeat_count,
      duplicateCount: c.duplicate_count,
      aiEmergency: c.ai_emergency,
      aiEmergencyReason: c.ai_emergency_reason,
      emergencyReferred: Boolean(c.emergency_referred_at),
      aiOtherAgency: c.ai_other_agency,
      aiOtherAgencyName: c.ai_other_agency_name,
      aiOtherAgencyReason: c.ai_other_agency_reason,
      inspectionSeverity: inspection.severity,
      estimatedCost: inspection.estimated_cost,
      supplierRef: inspection.supplier_ref,
      isStreetlight,
      remarks: inspection.remarks,
      report: inspection.report,
      checklist: checklistForModel,
      inspectionGaps: inspectionAiGaps,
      rules: rulesForModel,
      priorReviews: priorReviews.map((r) => ({
        decision: r.decision,
        reason: r.reason,
        decidedAt: r.decided_at ? r.decided_at.toISOString() : null,
      })),
      deterministicContradictions,
      complaintPhotos,
      inspectionPhotos,
      summaryLang: lang,
    });

    const mergedContradictions = mergeUniqueContradictions(deterministicContradictions, generated.contradictions);
    const saved = await persistWardSummary({
      aiStatus: 'done',
      summary: generated.summary,
      contradictions: mergedContradictions,
      orderDraft: generated.orderDraftMr,
      model: generated.model,
      preserveExistingOnFailure: false,
    });
    if (!saved) return { ok: false, error: 'caseInvalid' };

    return {
      ok: true,
      aiStatus: 'done',
      aiSummary: generated.summary,
      aiContradictions: mergedContradictions,
      aiOrderDraft: generated.orderDraftMr,
      aiModel: generated.model,
    };
  } catch (error) {
    console.error('ward summary AI failed:', error instanceof Error ? error.message : error);
    const saved = await persistWardSummary({
      aiStatus: 'failed',
      summary: null,
      contradictions: deterministicContradictions,
      orderDraft: null,
      model: null,
      preserveExistingOnFailure: true,
    });
    if (!saved) return { ok: false, error: 'caseInvalid' };

    return {
      ok: true,
      aiStatus: 'failed',
      aiSummary: existingOpen?.ai_summary ?? null,
      aiContradictions: deterministicContradictions,
      aiOrderDraft: existingOpen?.ai_order_draft ?? null,
      aiModel: existingOpen?.ai_model ?? null,
    };
  }
}
