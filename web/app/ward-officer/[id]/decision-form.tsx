'use client';

import { useActionState, useState } from 'react';
import { button, errorBox, field, plainButton } from '../../ui';
import {
  acceptCompletion,
  approve,
  closeFlagged,
  refreshAiSummary,
  reject,
  returnCompletion,
  returnFlagged,
  returnToField,
  type WardFormState,
  type WardSummaryFormState,
} from '../actions';

type InspectedLabels = Record<
  | 'aiWardSummaryHeading' | 'aiWardAdvisory' | 'refreshAiWardSummary' | 'refreshingAiWardSummary'
  | 'aiWardPendingNotice' | 'aiWardDoneMessage' | 'aiWardOffMessage' | 'aiWardFailedMessage'
  | 'aiContradictionsHeading' | 'aiNoContradictions' | 'aiOrderDraftHeading' | 'aiModelLabel'
  | 'useAiOrderApprove' | 'useAiOrderReject' | 'aiOrderAppliedApprove' | 'aiOrderAppliedReject'
  | 'aiOrderOverwritePrompt' | 'aiOverwriteConfirmAction' | 'aiOverwriteCancelAction'
  | 'approveHeading' | 'orderText' | 'optionalReason' | 'approveAction'
  | 'returnFoHeading' | 'returnFoReason' | 'returnFoAction'
  | 'rejectHeading' | 'rejectReason' | 'rejectAction'
  | 'caseInvalid' | 'reasonNeeded' | 'needOrder' | 'needDuplicate' | 'invalidDuplicate',
  string
>;

type FlaggedLabels = Record<
  | 'closeFlaggedHeading' | 'duplicateOf' | 'noDuplicate' | 'closeReason' | 'orderText' | 'closeFlaggedAction'
  | 'returnCoHeading' | 'returnCoReason' | 'returnCoAction'
  | 'caseInvalid' | 'reasonNeeded' | 'needOrder' | 'needDuplicate' | 'invalidDuplicate',
  string
>;

type CompletionReviewLabels = Record<
  | 'acceptCompletionHeading' | 'optionalReason' | 'acceptCompletionAction'
  | 'returnCompletionHeading' | 'returnCompletionReason' | 'returnCompletionAction'
  | 'caseInvalid' | 'reasonNeeded' | 'needOrder' | 'needDuplicate' | 'invalidDuplicate',
  string
>;

type CandidateOption = { id: string; label: string };

function ErrorAlert({ state, labels }: { state: WardFormState; labels: Record<string, string> }) {
  return state.error ? (
    <p role="alert" className={errorBox}>
      {labels[state.error]}
    </p>
  ) : null;
}

export function WardInspectedReview({
  caseId,
  initialAi,
  labels,
}: {
  caseId: string;
  initialAi: {
    status: 'pending' | 'done' | 'unclear' | 'failed' | 'off';
    summary: string | null;
    contradictions: string[];
    orderDraft: string | null;
    model: string | null;
  };
  labels: InspectedLabels;
}) {
  const [summaryState, summaryAction, summaryPending] = useActionState<WardSummaryFormState, FormData>(refreshAiSummary, {});
  const [approveState, approveAction, approvePending] = useActionState<WardFormState, FormData>(approve, {});
  const [returnState, returnAction, returnPending] = useActionState<WardFormState, FormData>(returnToField, {});
  const [rejectState, rejectAction, rejectPending] = useActionState<WardFormState, FormData>(reject, {});

  // D76: Never auto-populate order textareas; start empty and apply only on explicit officer action.
  const [approveOrder, setApproveOrder] = useState('');
  const [rejectOrder, setRejectOrder] = useState('');
  const [lastAppliedApprove, setLastAppliedApprove] = useState<string | null>(null);
  const [lastAppliedReject, setLastAppliedReject] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<'approve' | 'reject' | null>(null);
  const [appliedTarget, setAppliedTarget] = useState<'approve' | 'reject' | null>(null);

  const aiStatus = summaryState.aiRan ? (summaryState.aiStatus ?? initialAi.status) : initialAi.status;
  const aiSummary = summaryState.aiRan ? (summaryState.aiSummary ?? initialAi.summary) : initialAi.summary;
  const contradictions = summaryState.aiRan
    ? (summaryState.aiContradictions ?? initialAi.contradictions)
    : initialAi.contradictions;
  const aiOrderDraft = summaryState.aiRan ? (summaryState.aiOrderDraft ?? initialAi.orderDraft) : initialAi.orderDraft;
  const aiModel = summaryState.aiRan ? (summaryState.aiModel ?? initialAi.model) : initialAi.model;

  function applyOrderDraft(target: 'approve' | 'reject', force = false) {
    if (!aiOrderDraft) return;
    const current = target === 'approve' ? approveOrder : rejectOrder;
    const lastApplied = target === 'approve' ? lastAppliedApprove : lastAppliedReject;
    const trimmed = current.trim();
    const hasCustomEdits =
      trimmed.length > 0 &&
      trimmed !== aiOrderDraft.trim() &&
      trimmed !== (lastApplied ?? '').trim();

    if (hasCustomEdits && !force) {
      setConfirmTarget(target);
      setAppliedTarget(null);
      return;
    }

    if (target === 'approve') {
      setApproveOrder(aiOrderDraft);
      setLastAppliedApprove(aiOrderDraft);
    } else {
      setRejectOrder(aiOrderDraft);
      setLastAppliedReject(aiOrderDraft);
    }
    setConfirmTarget(null);
    setAppliedTarget(target);
  }

  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-slate-900">{labels.aiWardSummaryHeading}</h2>
          <form action={summaryAction}>
            <input type="hidden" name="id" value={caseId} />
            <input type="hidden" name="kind" value="refresh_ai" />
            <button
              type="submit"
              disabled={summaryPending}
              className={`${plainButton} border-indigo-300 bg-white text-sm font-medium text-indigo-950 disabled:opacity-50`}
            >
              {summaryPending ? labels.refreshingAiWardSummary : labels.refreshAiWardSummary}
            </button>
          </form>
        </div>
        <p className="text-xs text-slate-700">{labels.aiWardAdvisory}</p>

        {summaryState.error && (
          <p role="alert" className={errorBox}>
            {labels[summaryState.error]}
          </p>
        )}
        {!summaryState.aiRan && aiStatus === 'pending' && (
          <p role="status" className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700">
            {labels.aiWardPendingNotice}
          </p>
        )}
        {summaryState.aiRan && aiStatus === 'done' && (
          <p role="status" className="rounded-md border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-900">
            {labels.aiWardDoneMessage}
          </p>
        )}
        {aiStatus === 'off' && (
          <p role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
            {labels.aiWardOffMessage}
          </p>
        )}
        {aiStatus === 'failed' && (
          <p role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
            {labels.aiWardFailedMessage}
          </p>
        )}

        {aiSummary && (
          <div className="space-y-1 rounded-lg border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">{labels.aiWardSummaryHeading}</h3>
              {aiModel && (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                  {labels.aiModelLabel.replace('{model}', aiModel)}
                </span>
              )}
            </div>
            <p className="whitespace-pre-line text-sm text-slate-800">{aiSummary}</p>
          </div>
        )}

        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <h3 className="text-sm font-semibold text-slate-900">{labels.aiContradictionsHeading}</h3>
          {contradictions.length > 0 ? (
            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-amber-950">
              {contradictions.map((item, idx) => (
                <li key={`${idx}-${item}`}>{item}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-sm text-green-900">{labels.aiNoContradictions}</p>
          )}
        </div>

        {aiOrderDraft && (
          <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
            <h3 className="text-sm font-semibold text-slate-900">{labels.aiOrderDraftHeading}</h3>
            <p className="whitespace-pre-line text-sm text-slate-800">{aiOrderDraft}</p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => applyOrderDraft('approve', false)}
                className={`${plainButton} min-h-9 text-sm font-medium`}
              >
                {labels.useAiOrderApprove}
              </button>
              <button
                type="button"
                onClick={() => applyOrderDraft('reject', false)}
                className={`${plainButton} min-h-9 text-sm font-medium`}
              >
                {labels.useAiOrderReject}
              </button>
              {appliedTarget === 'approve' && <span className="text-xs text-green-800">{labels.aiOrderAppliedApprove}</span>}
              {appliedTarget === 'reject' && <span className="text-xs text-green-800">{labels.aiOrderAppliedReject}</span>}
            </div>
            {confirmTarget && (
              <div role="alert" className="space-y-2 rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-950">
                <p>{labels.aiOrderOverwritePrompt}</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => applyOrderDraft(confirmTarget, true)}
                    className="min-h-8 rounded border border-amber-700 bg-amber-700 px-2.5 text-white"
                  >
                    {labels.aiOverwriteConfirmAction}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmTarget(null)}
                    className="min-h-8 rounded border border-slate-300 bg-white px-2.5 text-slate-800"
                  >
                    {labels.aiOverwriteCancelAction}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      <form action={approveAction} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-lg font-bold">{labels.approveHeading}</h2>
        <ErrorAlert state={approveState} labels={labels} />
        <input type="hidden" name="id" value={caseId} />
        <input type="hidden" name="kind" value="approve" />
        <label className="block">
          {labels.orderText}
          <textarea
            name="orderText"
            rows={4}
            maxLength={4000}
            value={approveOrder}
            onChange={(e) => {
              setApproveOrder(e.target.value);
              if (confirmTarget === 'approve') setConfirmTarget(null);
              if (appliedTarget === 'approve') setAppliedTarget(null);
            }}
            required
            className={`${field} py-2`}
          />
        </label>
        <label className="block">
          {labels.optionalReason}
          <input name="reason" maxLength={1000} className={field} />
        </label>
        <button disabled={approvePending} className={`${button} w-full`}>
          {labels.approveAction}
        </button>
      </form>

      <form action={returnAction} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-lg font-bold">{labels.returnFoHeading}</h2>
        <ErrorAlert state={returnState} labels={labels} />
        <input type="hidden" name="id" value={caseId} />
        <input type="hidden" name="kind" value="return_fo" />
        <label className="block">
          {labels.returnFoReason}
          <input name="reason" maxLength={500} required className={field} />
        </label>
        <button disabled={returnPending} className={plainButton}>
          {labels.returnFoAction}
        </button>
      </form>

      <form action={rejectAction} className="space-y-3 rounded-2xl border border-red-200 bg-white p-4 shadow-sm">
        <h2 className="text-lg font-bold text-red-900">{labels.rejectHeading}</h2>
        <ErrorAlert state={rejectState} labels={labels} />
        <input type="hidden" name="id" value={caseId} />
        <input type="hidden" name="kind" value="reject" />
        <label className="block">
          {labels.rejectReason}
          <input name="reason" maxLength={1000} required className={field} />
        </label>
        <label className="block">
          {labels.orderText}
          <textarea
            name="orderText"
            rows={3}
            maxLength={4000}
            value={rejectOrder}
            onChange={(e) => {
              setRejectOrder(e.target.value);
              if (confirmTarget === 'reject') setConfirmTarget(null);
              if (appliedTarget === 'reject') setAppliedTarget(null);
            }}
            required
            className={`${field} py-2`}
          />
        </label>
        <button disabled={rejectPending} className="min-h-11 rounded-md bg-red-700 px-4 text-white disabled:opacity-50">
          {labels.rejectAction}
        </button>
      </form>
    </div>
  );
}

export function FlaggedDecisionForms({
  caseId,
  flagReason,
  candidates,
  labels,
}: {
  caseId: string;
  flagReason: string | null;
  candidates: CandidateOption[];
  labels: FlaggedLabels;
}) {
  const [closeState, closeAction, closePending] = useActionState<WardFormState, FormData>(closeFlagged, {});
  const [returnState, returnAction, returnPending] = useActionState<WardFormState, FormData>(returnFlagged, {});
  const isDuplicate = flagReason === 'duplicate';

  return (
    <div className="space-y-4">
      <form action={closeAction} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-lg font-bold">{labels.closeFlaggedHeading}</h2>
        <ErrorAlert state={closeState} labels={labels} />
        <input type="hidden" name="id" value={caseId} />
        <input type="hidden" name="kind" value="flag_close" />
        {(isDuplicate || candidates.length > 0) && (
          <label className="block">
            {labels.duplicateOf}
            <select name="duplicateOf" required={isDuplicate} defaultValue="" className={field}>
              <option value="">{labels.noDuplicate}</option>
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block">
          {labels.closeReason}
          <input name="reason" maxLength={1000} required className={field} />
        </label>
        <label className="block">
          {labels.orderText}
          <textarea name="orderText" rows={3} maxLength={4000} required className={`${field} py-2`} />
        </label>
        <button disabled={closePending} className={`${button} w-full`}>
          {labels.closeFlaggedAction}
        </button>
      </form>

      <form action={returnAction} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-lg font-bold">{labels.returnCoHeading}</h2>
        <ErrorAlert state={returnState} labels={labels} />
        <input type="hidden" name="id" value={caseId} />
        <input type="hidden" name="kind" value="flag_return" />
        <label className="block">
          {labels.returnCoReason}
          <input name="reason" maxLength={500} required className={field} />
        </label>
        <button disabled={returnPending} className={plainButton}>
          {labels.returnCoAction}
        </button>
      </form>
    </div>
  );
}

export function WardCompletionReviewForms({
  caseId,
  labels,
}: {
  caseId: string;
  labels: CompletionReviewLabels;
}) {
  const [acceptState, acceptAction, acceptPending] = useActionState<WardFormState, FormData>(acceptCompletion, {});
  const [returnState, returnAction, returnPending] = useActionState<WardFormState, FormData>(returnCompletion, {});

  return (
    <div className="space-y-4">
      <form action={acceptAction} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-lg font-bold">{labels.acceptCompletionHeading}</h2>
        <ErrorAlert state={acceptState} labels={labels} />
        <input type="hidden" name="id" value={caseId} />
        <input type="hidden" name="kind" value="accept_completion" />
        <label className="block">
          {labels.optionalReason}
          <input name="reason" maxLength={1000} className={field} />
        </label>
        <button disabled={acceptPending} className={`${button} w-full`}>
          {labels.acceptCompletionAction}
        </button>
      </form>

      <form action={returnAction} className="space-y-3 rounded-2xl border border-amber-200 bg-white p-4 shadow-sm">
        <h2 className="text-lg font-bold">{labels.returnCompletionHeading}</h2>
        <ErrorAlert state={returnState} labels={labels} />
        <input type="hidden" name="id" value={caseId} />
        <input type="hidden" name="kind" value="return_completion" />
        <label className="block">
          {labels.returnCompletionReason}
          <input name="reason" maxLength={500} required className={field} />
        </label>
        <button disabled={returnPending} className={plainButton}>
          {labels.returnCompletionAction}
        </button>
      </form>
    </div>
  );
}
