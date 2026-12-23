'use client';

import { useActionState } from 'react';
import { button, errorBox, field, plainButton } from '../../ui';
import { approve, closeFlagged, reject, returnFlagged, returnToField, type WardFormState } from '../actions';

type Labels = Record<
  | 'approveHeading' | 'orderText' | 'optionalReason' | 'approveAction'
  | 'returnFoHeading' | 'returnFoReason' | 'returnFoAction'
  | 'rejectHeading' | 'rejectReason' | 'rejectAction'
  | 'closeFlaggedHeading' | 'duplicateOf' | 'noDuplicate' | 'closeReason' | 'closeFlaggedAction'
  | 'returnCoHeading' | 'returnCoReason' | 'returnCoAction'
  | 'caseInvalid' | 'reasonNeeded' | 'needOrder' | 'needDuplicate' | 'invalidDuplicate',
  string
>;

type CandidateOption = { id: string; label: string };

function ErrorAlert({ state, labels }: { state: WardFormState; labels: Labels }) {
  return state.error ? (
    <p role="alert" className={errorBox}>
      {labels[state.error]}
    </p>
  ) : null;
}

export function InspectedDecisionForms({
  caseId,
  initialOrder,
  labels,
}: {
  caseId: string;
  initialOrder: string;
  labels: Labels;
}) {
  const [approveState, approveAction, approvePending] = useActionState<WardFormState, FormData>(approve, {});
  const [returnState, returnAction, returnPending] = useActionState<WardFormState, FormData>(returnToField, {});
  const [rejectState, rejectAction, rejectPending] = useActionState<WardFormState, FormData>(reject, {});

  return (
    <div className="space-y-4">
      <form action={approveAction} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-lg font-bold">{labels.approveHeading}</h2>
        <ErrorAlert state={approveState} labels={labels} />
        <input type="hidden" name="id" value={caseId} />
        <input type="hidden" name="kind" value="approve" />
        <label className="block">
          {labels.orderText}
          <textarea name="orderText" rows={4} maxLength={4000} defaultValue={initialOrder} required className={`${field} py-2`} />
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
          <textarea name="orderText" rows={3} maxLength={4000} defaultValue={initialOrder} required className={`${field} py-2`} />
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
  labels: Labels;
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
