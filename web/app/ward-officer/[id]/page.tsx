import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireRole } from '@/lib/auth/staff';
import { db } from '@/lib/db';
import { formatTimeLeft } from '@/lib/deadlines';
import { formatCaseHistory, getCaseHistoryRows } from '@/lib/history';
import { getI18n } from '@/lib/i18n';
import { formatPriorityBadge } from '@/lib/priority';
import { getComplaintRules, listCatalogueRules, RULE_LABEL_KEYS } from '@/lib/rules';
import { getWardCase } from '@/lib/ward';
import { CaseHistory } from '../../case-history';
import { PointMap } from '../../complaint-officer/point-map';
import { PhotoAuthenticityMeta, type PhotoCheckLabels } from '../../photo-checks-badges';
import { PriorityFacts, PriorityOverrideForm, type PriorityPanelLabels } from '../../priority-panel';
import { RulesPanel, type RulesPanelLabels } from '../../rules-panel';
import { manageRule, overridePriority } from '../actions';
import { FlaggedDecisionForms, WardCompletionReviewForms, WardInspectedReview } from './decision-form';

export default async function WardCasePage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireRole('ward_officer');
  const { id } = await params;
  const wards = staff.wards.map((w) => w.code);
  const c = await getWardCase(wards, id);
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

  const title = c.type
    ? (typeMap.get(c.type) ?? c.type)
    : c.suggested_type
      ? `${t('suggested')}: ${typeMap.get(c.suggested_type) ?? c.suggested_type}`
      : t('typeNotKnown');

  const backHref =
    c.status === 'flagged'
      ? '/ward-officer?tab=flagged'
      : c.status === 'completion_review'
        ? '/ward-officer?tab=completions'
        : c.status === 'inspected'
          ? '/ward-officer'
          : '/ward-officer?tab=decided';

  const contradictions = Array.isArray(c.open_review?.ai_contradictions)
    ? c.open_review.ai_contradictions.filter((x): x is string => typeof x === 'string' && x.length > 0)
    : [];

  const checklistLabels = c.checklist.map((item) => ({
    raw: item,
    label: checklistItem(item),
    checked: Boolean(c.inspection?.checklist_results?.find((x) => x.item === item)?.checked),
    note: c.inspection?.checklist_results?.find((x) => x.item === item)?.note ?? '',
  }));

  const inspectedLabelKeys = [
    'aiWardSummaryHeading', 'aiWardAdvisory', 'refreshAiWardSummary', 'refreshingAiWardSummary',
    'aiWardPendingNotice', 'aiWardDoneMessage', 'aiWardOffMessage', 'aiWardFailedMessage',
    'aiContradictionsHeading', 'aiNoContradictions', 'aiOrderDraftHeading', 'aiModelLabel',
    'useAiOrderApprove', 'useAiOrderReject', 'aiOrderAppliedApprove', 'aiOrderAppliedReject',
    'aiOrderOverwritePrompt', 'aiOverwriteConfirmAction', 'aiOverwriteCancelAction',
    'approveHeading', 'orderText', 'optionalReason', 'approveAction',
    'returnFoHeading', 'returnFoReason', 'returnFoAction',
    'rejectHeading', 'rejectReason', 'rejectAction',
    'caseInvalid', 'reasonNeeded', 'needOrder', 'needDuplicate', 'invalidDuplicate',
  ] as const;
  const inspectedLabels = Object.fromEntries(inspectedLabelKeys.map((k) => [k, t(k)])) as Record<(typeof inspectedLabelKeys)[number], string>;

  const flaggedLabelKeys = [
    'closeFlaggedHeading', 'duplicateOf', 'noDuplicate', 'closeReason', 'orderText', 'closeFlaggedAction',
    'returnCoHeading', 'returnCoReason', 'returnCoAction',
    'caseInvalid', 'reasonNeeded', 'needOrder', 'needDuplicate', 'invalidDuplicate',
  ] as const;
  const flaggedLabels = Object.fromEntries(flaggedLabelKeys.map((k) => [k, t(k)])) as Record<(typeof flaggedLabelKeys)[number], string>;

  const completionReviewLabelKeys = [
    'acceptCompletionHeading', 'optionalReason', 'acceptCompletionAction',
    'returnCompletionHeading', 'returnCompletionReason', 'returnCompletionAction',
    'caseInvalid', 'reasonNeeded', 'needOrder', 'needDuplicate', 'invalidDuplicate',
  ] as const;
  const completionReviewLabels = Object.fromEntries(completionReviewLabelKeys.map((k) => [k, t(k)])) as Record<(typeof completionReviewLabelKeys)[number], string>;

  const photoCheckLabelKeys = [
    'captureSourceCamera', 'captureSourceFile', 'captureDistanceMetres', 'c2paPresentTag',
    'exifDeviceLabel', 'photoFlag_reused_photo', 'photoFlag_location_mismatch',
    'photoFlag_ai_or_edited_marker', 'photoFlag_c2pa_ai_claim', 'reusedFromLabel', 'duplicateInBatch',
  ] as const;
  const photoCheckLabels = Object.fromEntries(photoCheckLabelKeys.map((k) => [k, t(k)])) as PhotoCheckLabels;

  const candidateOptions = c.duplicate_candidates.map((cand) => {
    const candType = cand.type
      ? (typeMap.get(cand.type) ?? cand.type)
      : cand.suggested_type
        ? (typeMap.get(cand.suggested_type) ?? cand.suggested_type)
        : t('typeNotKnown');
    const aiTag = cand.ai_matched
      ? `[${t('aiMatchTag')}${cand.distance_m !== null ? ` · ${t('distanceMetres', { n: Math.round(cand.distance_m) })}` : ''}${cand.similarity !== null ? ` · ${t('matchPercent', { n: Math.round(cand.similarity * 100) })}` : ''}] `
      : '';
    return {
      id: cand.id,
      label: `${aiTag}${cand.tracking_number} · ${candType}${cand.description ? ` — ${cand.description}` : ''}`,
    };
  });

  const latestReview = c.reviews[0] ?? null;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link href={backHref} prefetch={false} className="inline-flex min-h-9 items-center text-sm font-medium text-slate-700 underline underline-offset-4 hover:text-slate-900">
        {t('back')}
      </Link>

      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {c.overdue && (
            <span className="rounded-full bg-red-600 px-2.5 py-1 font-semibold text-white">{t('overdue')}</span>
          )}
          <span className="rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700">{priority.label}</span>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700">{c.tracking_number}</span>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700">{t(c.source)}</span>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700">{t(`status_${c.status}` as never)}</span>
        </div>
        <h1 className="text-2xl font-bold">{title}</h1>
        <p className="text-sm text-slate-600">
          {wardMap.get(c.ward) ?? c.ward}
          {c.department ? ` · ${deptMap.get(c.department) ?? c.department}` : ''}
          {c.severity ? ` · ${t('severity')}: ${t(c.severity)}` : ''}
        </p>
        {c.officer && (
          <p className="text-sm text-slate-600">
            {t('fieldOfficer')}: {c.officer}
          </p>
        )}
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
        {(c.status === 'inspected' || c.status === 'flagged') && (
          <PriorityOverrideForm
            caseId={c.id}
            currentOverride={c.priority_override}
            currentReason={c.priority_override_reason}
            action={overridePriority}
            labels={priorityLabels}
          />
        )}
      </section>

      {c.flag_reason && (
        <section className="space-y-1 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
          <h2 className="font-bold">{t('flaggedByComplaintOfficer')}</h2>
          <p className="text-sm">
            {t('flagReason')}: <strong>{t(c.flag_reason)}</strong>
          </p>
          {c.flag_note && <p className="text-sm">{c.flag_note}</p>}
        </section>
      )}

      {c.emergency_referred_at && c.emergency_service && (
        <section className="space-y-1 rounded-2xl border border-teal-300 bg-teal-50 p-4 text-teal-950">
          <h2 className="font-bold">
            {t('emergencyReferredBanner', {
              service: ['1916', '112', '101', '100', '108'].includes(c.emergency_service)
                ? t(`emergency_${c.emergency_service}` as never)
                : c.emergency_service,
            })}
          </h2>
          <p className="text-sm text-teal-800">{time.format(c.emergency_referred_at)}</p>
          {c.emergency_note && <p className="text-sm">{c.emergency_note}</p>}
        </section>
      )}

      {c.inspection && (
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
      )}

      {c.status === 'inspected' && (
        <WardInspectedReview
          caseId={c.id}
          initialAi={{
            status: c.open_review?.ai_status ?? 'off',
            summary: c.open_review?.ai_summary ?? null,
            contradictions,
            orderDraft: c.open_review?.ai_order_draft ?? null,
            model: c.open_review?.ai_model ?? null,
          }}
          labels={inspectedLabels}
        />
      )}

      {c.status === 'flagged' && (
        <FlaggedDecisionForms
          caseId={c.id}
          flagReason={c.flag_reason}
          candidates={candidateOptions}
          labels={flaggedLabels}
        />
      )}

      {(c.status === 'approved' || c.status === 'rejected' || c.status === 'closed') && latestReview && (
        <section className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-lg font-bold">{t('wardDecisionHeading')}</h2>
          {latestReview.decision && (
            <p className="text-sm font-semibold">{t(`decision_${latestReview.decision}`)}</p>
          )}
          {latestReview.decided_at && (
            <p className="text-sm text-slate-600">
              {t('decidedAt')}: {time.format(latestReview.decided_at)}
              {latestReview.ward_officer ? ` · ${latestReview.ward_officer}` : ''}
            </p>
          )}
          {latestReview.duplicate_of_tracking && (
            <p className="text-sm">
              {t('duplicateOf')}: <strong>{latestReview.duplicate_of_tracking}</strong>
            </p>
          )}
          {latestReview.reason && (
            <div>
              <h3 className="text-sm font-semibold">{t('decisionReason')}</h3>
              <p className="whitespace-pre-line text-sm">{latestReview.reason}</p>
            </div>
          )}
          {latestReview.order_text && (
            <div>
              <h3 className="text-sm font-semibold">{t('orderText')}</h3>
              <p className="whitespace-pre-line text-sm">{latestReview.order_text}</p>
            </div>
          )}
        </section>
      )}

      {c.status === 'inspected' && c.reviews.length > 0 && (
        <section className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-700">{t('previousWardReviews')}</h2>
          <ul className="space-y-2 text-sm">
            {c.reviews.map((rev) => (
              <li key={rev.id} className="rounded border border-slate-200 p-2">
                {rev.decision && <span className="font-semibold">{t(`decision_${rev.decision}`)}</span>}
                {rev.decided_at && <span className="text-slate-500"> · {time.format(rev.decided_at)}</span>}
                {rev.reason && <p className="mt-1 text-slate-700">{rev.reason}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(c.completion || c.completion_photos.length > 0) && (
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-lg font-bold">
            {c.status === 'completion_review' ? t('completionReviewHeading') : t('completionDetailsHeading')}
          </h2>
          <p className="text-sm text-slate-600">
            {c.status === 'closed' ? t('closedAt') : t('submittedAt')}:{' '}
            {time.format(c.closed_at ?? c.completion!.submitted_at)}
            {c.completion?.officer ? ` · ${c.completion.officer}` : ''}
          </p>
          {c.completion_proof === 'night_photo' && (
            <p className="inline-block rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs text-indigo-900">{t('nightPhotoProof')}</p>
          )}
          {c.completion?.ai_improvement && (
            <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3 text-sm">
              <p>
                {t('aiImprovementLabel')}: <strong>{t(`aiVerdict_${c.completion.ai_improvement}` as never)}</strong>
                {c.completion.ai_model && (
                  <span className="ml-2 rounded-full bg-white px-2 py-0.5 text-xs text-slate-600">
                    {t('aiModelLabel', { model: c.completion.ai_model })}
                  </span>
                )}
              </p>
              {c.completion.ai_improvement_note && <p className="mt-1 text-slate-700">{c.completion.ai_improvement_note}</p>}
            </div>
          )}
          {c.completion && c.completion.ai_status === 'off' && (
            <p className="text-xs text-slate-600">{t('aiPhotoOffNotice')}</p>
          )}
          {c.completion && c.completion.ai_status === 'failed' && (
            <p className="text-xs text-amber-800">{t('aiPhotoFailedNotice')}</p>
          )}
          {c.completion?.note && (
            <div>
              <h3 className="text-sm font-semibold">{t('completionNote')}</h3>
              <p className="whitespace-pre-line text-sm">{c.completion.note}</p>
            </div>
          )}

          {c.status === 'completion_review' && (c.photos.length > 0 || c.inspection_photos.length > 0) && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-slate-700">{t('beforePhotosHeading')}</h3>
              <div className="grid gap-3 sm:grid-cols-3">
                {[...c.photos, ...c.inspection_photos].map((p) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={`before-${p}`} src={`/photos/${p}`} alt={t('beforePhotosHeading')} className="h-36 w-full rounded-md object-cover" />
                ))}
              </div>
            </div>
          )}

          {c.completion && c.completion.photos.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-slate-700">{t('completionPhotosLabel')}</h3>
              <div className="grid gap-3 sm:grid-cols-3">
                {c.completion.photos.map((p) => (
                  <div key={p.id} className="space-y-2 rounded-md border border-slate-200 p-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/photos/${p.id}`} alt={t('completionPhotosLabel')} className="h-40 w-full rounded object-cover" />
                    <PhotoAuthenticityMeta photo={p} labels={photoCheckLabels} />
                  </div>
                ))}
              </div>
            </div>
          )}

          {c.completion?.ward_decision && (
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
              <p className="font-semibold">{t(`decision_${c.completion.ward_decision}` as never)}</p>
              {c.completion.ward_reason && <p className="mt-1 text-slate-700">{c.completion.ward_reason}</p>}
            </div>
          )}

          {c.completions.length > 1 && (
            <div className="space-y-2 border-t border-slate-200 pt-3">
              <h3 className="text-sm font-semibold text-slate-700">{t('previousCompletionAttempts')}</h3>
              {c.completions.slice(1).map((prev) => (
                <div key={prev.id} className="space-y-2 rounded-lg border border-slate-200 p-3 text-xs">
                  <p className="text-slate-600">
                    {t('submittedAt')}: {time.format(prev.submitted_at)}
                    {prev.ward_decision && ` · ${t(`decision_${prev.ward_decision}` as never)}`}
                  </p>
                  {prev.ward_reason && <p className="text-amber-900">{prev.ward_reason}</p>}
                  {prev.photos.length > 0 && (
                    <div className="grid gap-2 sm:grid-cols-3">
                      {prev.photos.map((p) => (
                        <div key={p.id} className="space-y-1">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={`/photos/${p.id}`} alt={t('completionPhotosLabel')} className="h-28 w-full rounded object-cover" />
                          <PhotoAuthenticityMeta photo={p} labels={photoCheckLabels} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {c.status === 'completion_review' && (
        <WardCompletionReviewForms caseId={c.id} labels={completionReviewLabels} />
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <RulesPanel
          caseId={c.id}
          rules={rulesByCase[c.id] ?? []}
          catalogue={catalogueRules}
          effectiveType={c.type ?? c.suggested_type}
          ruleMatchStatus={c.rule_match_status}
          canEdit={c.status === 'inspected' || c.status === 'flagged'}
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
