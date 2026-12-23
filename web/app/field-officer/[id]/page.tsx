import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireRole } from '@/lib/auth/staff';
import { db } from '@/lib/db';
import { formatTimeLeft } from '@/lib/deadlines';
import { formatCaseHistory, getCaseHistoryRows } from '@/lib/history';
import { getI18n } from '@/lib/i18n';
import { getFieldCase } from '@/lib/inspections';
import { formatPriorityBadge } from '@/lib/priority';
import { getComplaintRules, listCatalogueRules, RULE_LABEL_KEYS } from '@/lib/rules';
import { CaseHistory } from '../../case-history';
import { PointMap } from '../../complaint-officer/point-map';
import { PhotoAuthenticityMeta, type PhotoCheckLabels } from '../../photo-checks-badges';
import { PriorityFacts, PriorityOverrideForm, type PriorityPanelLabels } from '../../priority-panel';
import { RulesPanel, type RulesPanelLabels } from '../../rules-panel';
import { CompletionForm } from './completion-form';
import { InspectionForm, ReturnForm } from './inspection-form';
import { manageRule, overridePriority, removePhoto } from '../actions';

export default async function FieldCasePage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireRole('field_officer');
  const { id } = await params;
  const wards = staff.wards.map((w) => w.code);
  const c = await getFieldCase(staff.id, wards, id);
  if (!c) notFound();

  const { t, name, checklistItem, lang } = await getI18n();
  const sql = db();
  const [types, departments, wardRows, historyByTarget, rulesByCase, catalogueRules] = await Promise.all([
    sql<{ code: string; name: string }[]>`SELECT code, name FROM complaint_types`,
    sql<{ code: string; name: string }[]>`SELECT code, name FROM departments`,
    sql<{ code: string; name: string }[]>`SELECT code, name FROM wards`,
    getCaseHistoryRows([c.tracking_number]),
    getComplaintRules([c.id]),
    listCatalogueRules(),
  ]);

  const typeMap = new Map(types.map((x) => [x.code, name('complaint_types', x.code, x.name)]));
  const deptMap = new Map(departments.map((d) => [d.code, name('departments', d.code, d.name)]));
  const wardMap = new Map(wardRows.map((w) => [w.code, name('wards', w.code, w.name)]));
  const time = new Intl.DateTimeFormat(lang === 'mr' ? 'mr-IN-u-nu-latn' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  });

  const historyItems = formatCaseHistory(historyByTarget[c.tracking_number] ?? [], {
    t: t as never,
    typeName: (code) => typeMap.get(code) ?? code,
    departmentName: (code) => deptMap.get(code) ?? code,
    formatTime: (d) => time.format(d),
  });

  const activeInspection = c.inspection ?? c.prior_inspection;
  const isStreetlight = c.type === 'light_not_working' || c.type === 'dark_stretch_pole';
  const checklistLabels = c.checklist.map((item) => ({
    raw: item,
    label: checklistItem(item),
    checked: Boolean(activeInspection?.checklist_results?.find((x) => x.item === item)?.checked),
    note: activeInspection?.checklist_results?.find((x) => x.item === item)?.note ?? '',
  }));

  const cameraLabelKeys = [
    'openCamera', 'captureFrame', 'closeCamera', 'cameraUnavailable', 'gpsReady', 'gpsUnavailable',
    'cameraCapturedTag', 'fileFallbackTag', 'removeSelectedPhoto',
  ] as const;

  const labelKeys = [
    'checklist', 'itemNote', 'inspectionPhotos', 'deletePhoto', 'remarks', 'severity', 'estimatedCost',
    'supplierRef', 'inspectionReport', 'aiInspectionHeading', 'aiInspectionAdvisory', 'runAiDraft',
    'runningAiDraft', 'aiDraftDoneMessage', 'aiDraftOffMessage', 'aiDraftFailedMessage', 'aiGapsHeading',
    'aiNoGaps', 'aiDraftPreviewHeading', 'aiModelLabel', 'useAiDraft', 'aiDraftAppliedMessage',
    'aiOverwriteConfirmPrompt', 'aiOverwriteConfirmAction', 'aiOverwriteCancelAction',
    'saveDraft', 'draftSavedMessage', 'submitInspection',
    'returnCase', 'returnReason', 'caseInvalid', 'needPhoto', 'needInspectionPhoto', 'needReport',
    'tooManyPhotos', 'invalidCost', 'reasonNeeded', 'low', 'medium', 'high',
    ...cameraLabelKeys,
  ] as const;

  const initialAiGaps = Array.isArray(c.inspection?.ai_gaps)
    ? c.inspection.ai_gaps.filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
    : [];

  const completionLabelKeys = [
    'completionHeading', 'completionPhotosInput', 'completionNoteOptional', 'aiCompletionHookNotice',
    'submitCompletion', 'submittingCompletion', 'caseInvalid', 'needPhoto', 'needCompletionPhoto', 'tooManyPhotos',
    ...cameraLabelKeys,
  ] as const;

  const photoCheckLabelKeys = [
    'captureSourceCamera', 'captureSourceFile', 'captureDistanceMetres', 'c2paPresentTag',
    'exifDeviceLabel', 'photoFlag_reused_photo', 'photoFlag_location_mismatch',
    'photoFlag_ai_or_edited_marker', 'photoFlag_c2pa_ai_claim', 'reusedFromLabel', 'duplicateInBatch',
  ] as const;
  const photoCheckLabels = Object.fromEntries(photoCheckLabelKeys.map((k) => [k, t(k)])) as PhotoCheckLabels;

  const timeLeft =
    c.status !== 'rejected' && c.status !== 'closed' ? formatTimeLeft(c.time_left_seconds, c.overdue, t as never) : null;
  const priority = formatPriorityBadge(c, t as never);
  const priorityLabelKeys = [
    'priorityFactsHeading', 'repeatSpotCount', 'duplicateReportsCount', 'priorityOverrideHeading',
    'priorityOverrideSelect', 'priorityUseCalculated', 'priorityReason', 'priorityUpdateAction',
    'priorityUpdated', 'caseInvalid', 'low', 'medium', 'high',
  ] as const;
  const priorityLabels = Object.fromEntries(priorityLabelKeys.map((k) => [k, t(k)])) as PriorityPanelLabels;
  const ruleLabels = Object.fromEntries(RULE_LABEL_KEYS.map((k) => [k, t(k)])) as RulesPanelLabels;

  const backHref =
    c.status === 'inspected' || c.status === 'completion_review'
      ? '/field-officer?tab=submitted'
      : c.status === 'approved'
        ? '/field-officer?tab=approved'
        : c.status === 'closed'
          ? '/field-officer?tab=closed'
          : '/field-officer';

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link href={backHref} prefetch={false} className="inline-flex min-h-9 items-center text-sm font-medium text-slate-700 underline underline-offset-4 hover:text-slate-900">
        {t('back')}
      </Link>

      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {c.overdue && <span className="rounded-full bg-red-600 px-2.5 py-1 font-semibold text-white">{t('overdue')}</span>}
          <span className="rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700">{priority.label}</span>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700">{c.tracking_number}</span>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700">{t(c.source)}</span>
          {c.status !== 'assigned' && (
            <span className="rounded-full bg-green-100 px-2.5 py-1 font-medium text-green-900">{t(`status_${c.status}` as never)}</span>
          )}
        </div>
        <h1 className="text-2xl font-bold">{typeMap.get(c.type) ?? c.type}</h1>
        <p className="text-sm text-slate-600">
          {wardMap.get(c.ward) ?? c.ward} · {deptMap.get(c.department) ?? c.department} · {t('severity')}: {t(c.severity)}
        </p>
        {c.deadline_at && c.status !== 'rejected' && c.status !== 'closed' && (
          <p className={`text-sm ${c.overdue ? 'font-semibold text-red-700' : 'text-slate-600'}`}>
            {[timeLeft, `${t('deadline')}: ${time.format(c.deadline_at)}`].filter(Boolean).join(' · ')}
          </p>
        )}
        <PriorityFacts
          repeatCount={c.repeat_count}
          duplicateCount={c.duplicate_count}
          overrideReason={c.priority_override_reason}
          labels={priorityLabels}
        />
        {(c.caller_name || c.phone) && <p className="text-sm">{[c.caller_name, c.phone].filter(Boolean).join(' · ')}</p>}
        {c.accuracy_m !== null && <p className="text-sm text-slate-600">{t('accuracy', { n: c.accuracy_m })}</p>}
        {c.description && <p className="whitespace-pre-line">{c.description}</p>}

        {c.photos.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {c.photos.map((p) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={p} src={`/photos/${p}`} alt={t('photo')} className="max-h-72 w-full rounded-md bg-slate-100 object-contain" />
            ))}
          </div>
        ) : (
          <p className="text-sm text-slate-500">{t('noPhoto')}</p>
        )}

        <PointMap lng={c.lng} lat={c.lat} failed={t('mapFailed')} />
        {(c.status === 'assigned' || c.status === 'approved') && (
          <PriorityOverrideForm
            caseId={c.id}
            currentOverride={c.priority_override}
            currentReason={c.priority_override_reason}
            action={overridePriority}
            labels={priorityLabels}
          />
        )}
      </section>

      {c.status === 'assigned' ? (
        <>
          {c.ward_return_reason && (
            <section role="status" className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
              <p className="font-semibold">{t('returnedByWard')}</p>
              <p className="mt-1 text-sm">{c.ward_return_reason}</p>
            </section>
          )}

          {c.prior_inspection && (
            <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <h2 className="text-lg font-bold">{t('previousInspection')}</h2>
              {c.prior_inspection.submitted_at && (
                <p className="text-sm text-slate-600">
                  {t('submittedAt')}: {time.format(c.prior_inspection.submitted_at)}
                </p>
              )}
              <p className="text-sm">
                {t('severity')}: <strong>{t(c.prior_inspection.severity)}</strong>
                {c.prior_inspection.estimated_cost !== null && ` · ${t('estimatedCost')}: ₹${c.prior_inspection.estimated_cost}`}
                {c.prior_inspection.supplier_ref && ` · ${t('supplierRef')}: ${c.prior_inspection.supplier_ref}`}
              </p>
              {c.prior_inspection.report && <p className="whitespace-pre-line text-sm">{c.prior_inspection.report}</p>}
              {c.prior_photos.length > 0 && (
                <div className="grid gap-3 sm:grid-cols-3">
                  {c.prior_photos.map((p) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={p} src={`/photos/${p}`} alt={t('inspectionPhotos')} className="h-36 w-full rounded-md object-cover" />
                  ))}
                </div>
              )}
            </section>
          )}

          {c.inspection_photos.length > 0 && (
            <section className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <h2 className="font-semibold">{t('uploadedInspectionPhotos')}</h2>
              <div className="grid gap-3 sm:grid-cols-3">
                {c.inspection_photo_checks.map((p) => (
                  <div key={p.id} className="space-y-2 rounded-md border border-slate-200 p-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/photos/${p.id}`} alt={t('inspectionPhotos')} className="h-36 w-full rounded object-cover" />
                    <PhotoAuthenticityMeta photo={p} labels={photoCheckLabels} />
                    <form action={removePhoto}>
                      <input type="hidden" name="caseId" value={c.id} />
                      <input type="hidden" name="photoId" value={p.id} />
                      <button className="min-h-9 w-full rounded border border-red-300 text-sm text-red-700">{t('deletePhoto')}</button>
                    </form>
                  </div>
                ))}
              </div>
            </section>
          )}

          <InspectionForm
            caseId={c.id}
            checklist={checklistLabels}
            existingPhotosCount={c.inspection_photos.length}
            initial={{
              remarks: activeInspection?.remarks ?? '',
              severity: activeInspection?.severity ?? c.severity,
              estimatedCost: activeInspection?.estimated_cost ?? '0',
              supplierRef: activeInspection?.supplier_ref ?? '',
              report: activeInspection?.report ?? '',
            }}
            initialAi={{
              gaps: initialAiGaps,
              draft: c.inspection?.ai_draft ?? null,
              model: c.inspection?.ai_model ?? null,
            }}
            showSupplierRef={isStreetlight}
            labels={Object.fromEntries(labelKeys.map((k) => [k, t(k)])) as Record<(typeof labelKeys)[number], string>}
          />

          <ReturnForm
            caseId={c.id}
            labels={Object.fromEntries(labelKeys.map((k) => [k, t(k)])) as Record<(typeof labelKeys)[number], string>}
          />
        </>
      ) : (
        c.inspection && (
          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-lg font-bold">{t('submittedInspection')}</h2>
            {c.inspection.submitted_at && (
              <p className="text-sm text-slate-600">
                {t('submittedAt')}: {time.format(c.inspection.submitted_at)}
              </p>
            )}
            <p className="text-sm">
              {t('severity')}: <strong>{t(c.inspection.severity)}</strong>
              {c.inspection.estimated_cost !== null && ` · ${t('estimatedCost')}: ₹${c.inspection.estimated_cost}`}
              {c.inspection.supplier_ref && ` · ${t('supplierRef')}: ${c.inspection.supplier_ref}`}
            </p>
            {checklistLabels.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold">{t('checklist')}</h3>
                <ul className="mt-1 space-y-1 text-sm">
                  {checklistLabels.map((item) => (
                    <li key={item.raw}>
                      {item.checked ? '☑' : '☐'} {item.label}
                      {item.note ? ` — ${item.note}` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {c.inspection.remarks && (
              <div>
                <h3 className="text-sm font-semibold">{t('remarks')}</h3>
                <p className="whitespace-pre-line text-sm">{c.inspection.remarks}</p>
              </div>
            )}
            {c.inspection.report && (
              <div>
                <h3 className="text-sm font-semibold">{t('inspectionReport')}</h3>
                <p className="whitespace-pre-line text-sm">{c.inspection.report}</p>
              </div>
            )}
            {c.inspection_photo_checks.length > 0 && (
              <div className="grid gap-3 sm:grid-cols-3">
                {c.inspection_photo_checks.map((p) => (
                  <div key={p.id} className="space-y-2 rounded-md border border-slate-200 p-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/photos/${p.id}`} alt={t('inspectionPhotos')} className="h-40 w-full rounded object-cover" />
                    <PhotoAuthenticityMeta photo={p} labels={photoCheckLabels} />
                  </div>
                ))}
              </div>
            )}
          </section>
        )
      )}

      {(c.status === 'approved' || c.status === 'closed') && c.approved_review && (
        <section className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-lg font-bold">{t('wardOrderHeading')}</h2>
          {c.approved_review.decided_at && (
            <p className="text-sm text-slate-600">
              {t('approvedAt')}: {time.format(c.approved_review.decided_at)}
              {c.approved_review.ward_officer ? ` · ${c.approved_review.ward_officer}` : ''}
            </p>
          )}
          {c.approved_review.order_text && (
            <div>
              <h3 className="text-sm font-semibold">{t('orderText')}</h3>
              <p className="whitespace-pre-line text-sm">{c.approved_review.order_text}</p>
            </div>
          )}
          {c.approved_review.reason && (
            <div>
              <h3 className="text-sm font-semibold">{t('decisionReason')}</h3>
              <p className="whitespace-pre-line text-sm">{c.approved_review.reason}</p>
            </div>
          )}
        </section>
      )}

      {c.status === 'approved' && c.completion_return_reason && (
        <section role="status" className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
          <p className="font-semibold">{t('completionReturnedByWard')}</p>
          <p className="mt-1 text-sm">{c.completion_return_reason}</p>
        </section>
      )}

      {c.status === 'approved' && c.completions.length > 0 && (
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-lg font-bold">{t('previousCompletionAttempts')}</h2>
          {c.completions.map((comp) => (
            <div key={comp.id} className="space-y-2 rounded-lg border border-slate-200 p-3 text-sm">
              <p className="text-slate-600">
                {t('submittedAt')}: {time.format(comp.submitted_at)}
                {comp.ward_decision && ` · ${t(`decision_${comp.ward_decision}` as never)}`}
              </p>
              {comp.ward_reason && (
                <p className="text-amber-900">
                  {t('decisionReason')}: {comp.ward_reason}
                </p>
              )}
              {comp.ai_improvement && (
                <p>
                  {t('aiImprovementLabel')}: <strong>{t(`aiVerdict_${comp.ai_improvement}` as never)}</strong>
                  {comp.ai_improvement_note ? ` — ${comp.ai_improvement_note}` : ''}
                </p>
              )}
              {comp.photos.length > 0 && (
                <div className="grid gap-3 sm:grid-cols-3">
                  {comp.photos.map((p) => (
                    <div key={p.id} className="space-y-2 rounded-md border border-slate-200 p-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`/photos/${p.id}`} alt={t('completionPhotosLabel')} className="h-36 w-full rounded object-cover" />
                      <PhotoAuthenticityMeta photo={p} labels={photoCheckLabels} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      {c.status === 'approved' && (
        <CompletionForm
          caseId={c.id}
          completionProof={c.completion_proof}
          labels={{
            ...(Object.fromEntries(completionLabelKeys.map((k) => [k, t(k)])) as Record<
              (typeof completionLabelKeys)[number],
              string
            >),
            guidanceHeading: c.completion_proof === 'night_photo' ? t('nightPhotoRequiredHeading') : '',
            guidance: c.completion_proof === 'night_photo' ? t('nightPhotoGuidance') : t('completionPhotoGuidance'),
          }}
        />
      )}

      {(c.status === 'completion_review' || c.status === 'closed') && (c.completion || c.completion_photos.length > 0) && (
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-lg font-bold">
            {c.status === 'completion_review' ? t('completionPendingReviewHeading') : t('completionDetailsHeading')}
          </h2>
          {c.status === 'completion_review' && (
            <p role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
              {t('completionAwaitingWardReview')}
            </p>
          )}
          {(c.closed_at || c.completion?.submitted_at) && (
            <p className="text-sm text-slate-600">
              {c.status === 'closed' ? t('closedAt') : t('submittedAt')}: {time.format(c.closed_at ?? c.completion!.submitted_at)}
            </p>
          )}
          {c.completion?.ai_improvement && (
            <p className="text-sm">
              {t('aiImprovementLabel')}: <strong>{t(`aiVerdict_${c.completion.ai_improvement}` as never)}</strong>
              {c.completion.ai_improvement_note ? ` — ${c.completion.ai_improvement_note}` : ''}
            </p>
          )}
          {c.completion?.note && (
            <div>
              <h3 className="text-sm font-semibold">{t('completionNote')}</h3>
              <p className="whitespace-pre-line text-sm">{c.completion.note}</p>
            </div>
          )}
          {c.completion && c.completion.photos.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-3">
              {c.completion.photos.map((p) => (
                <div key={p.id} className="space-y-2 rounded-md border border-slate-200 p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/photos/${p.id}`} alt={t('completionPhotosLabel')} className="h-40 w-full rounded object-cover" />
                  <PhotoAuthenticityMeta photo={p} labels={photoCheckLabels} />
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <RulesPanel
          caseId={c.id}
          rules={rulesByCase[c.id] ?? []}
          catalogue={catalogueRules}
          effectiveType={c.type}
          ruleMatchStatus={c.rule_match_status}
          canEdit={c.status === 'assigned' || c.status === 'approved'}
          action={manageRule}
          labels={ruleLabels}
        />
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <CaseHistory items={historyItems} heading={t('caseHistory')} />
      </section>
    </div>
  );
}
