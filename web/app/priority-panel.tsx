'use client';

import { useActionState } from 'react';
import type { PriorityFormState } from '@/lib/priority';
import { errorBox, field, plainButton } from './ui';

export type PriorityPanelLabels = Record<
  | 'priorityFactsHeading'
  | 'repeatSpotCount'
  | 'duplicateReportsCount'
  | 'priorityOverrideHeading'
  | 'priorityOverrideSelect'
  | 'priorityUseCalculated'
  | 'priorityReason'
  | 'priorityUpdateAction'
  | 'priorityUpdated'
  | 'caseInvalid'
  | 'low'
  | 'medium'
  | 'high',
  string
>;

export function PriorityFacts({
  repeatCount,
  duplicateCount,
  overrideReason,
  timeLeftText,
  labels,
}: {
  repeatCount: number;
  duplicateCount: number;
  overrideReason?: string | null;
  timeLeftText?: string | null;
  labels: Pick<PriorityPanelLabels, 'repeatSpotCount' | 'duplicateReportsCount'>;
}) {
  return (
    <div className="flex flex-wrap gap-2 text-xs text-slate-700">
      <span className="rounded bg-slate-100 px-2 py-0.5">
        {labels.repeatSpotCount.replace('{n}', String(repeatCount))}
      </span>
      <span className="rounded bg-slate-100 px-2 py-0.5">
        {labels.duplicateReportsCount.replace('{n}', String(duplicateCount))}
      </span>
      {timeLeftText && <span className="rounded bg-slate-100 px-2 py-0.5">{timeLeftText}</span>}
      {overrideReason && <span className="rounded bg-indigo-50 px-2 py-0.5 text-indigo-900">{overrideReason}</span>}
    </div>
  );
}

export function PriorityOverrideForm({
  caseId,
  currentOverride,
  currentReason,
  action,
  labels,
}: {
  caseId: string;
  currentOverride: 'low' | 'medium' | 'high' | null;
  currentReason: string | null;
  action: (prev: PriorityFormState, formData: FormData) => Promise<PriorityFormState>;
  labels: PriorityPanelLabels;
}) {
  const [state, formAction, pending] = useActionState<PriorityFormState, FormData>(action, {});

  return (
    <form action={formAction} className="space-y-2 border-t border-slate-200 pt-3">
      <h3 className="text-sm font-semibold">{labels.priorityOverrideHeading}</h3>
      {state.error && (
        <p role="alert" className={errorBox}>
          {labels[state.error]}
        </p>
      )}
      {state.saved && (
        <p role="status" className="rounded-md border border-green-300 bg-green-50 px-3 py-1.5 text-sm text-green-900">
          {labels.priorityUpdated}
        </p>
      )}
      <input type="hidden" name="id" value={caseId} />
      <label className="block text-sm">
        {labels.priorityOverrideSelect}
        <select name="priority" defaultValue={currentOverride ?? ''} className={field}>
          <option value="">{labels.priorityUseCalculated}</option>
          {(['high', 'medium', 'low'] as const).map((level) => (
            <option key={level} value={level}>
              {labels[level]}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm">
        {labels.priorityReason}
        <input name="priorityReason" maxLength={500} defaultValue={currentReason ?? ''} className={field} />
      </label>
      <button disabled={pending} className={plainButton}>
        {labels.priorityUpdateAction}
      </button>
    </form>
  );
}
