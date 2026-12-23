'use client';

import { useActionState } from 'react';
import { button, errorBox, field, plainButton } from '../../ui';
import { inspect, returnToRouting, type InspectionFormState, type ReturnFormState } from '../actions';

type ChecklistView = { raw: string; label: string; checked: boolean; note: string };

type Labels = Record<
  | 'checklist' | 'itemNote' | 'inspectionPhotos' | 'deletePhoto' | 'remarks' | 'severity' | 'estimatedCost'
  | 'supplierRef' | 'inspectionReport' | 'aiHookNotice' | 'saveDraft' | 'draftSavedMessage' | 'submitInspection'
  | 'returnCase' | 'returnReason' | 'caseInvalid' | 'needPhoto' | 'needInspectionPhoto' | 'needReport'
  | 'tooManyPhotos' | 'invalidCost' | 'reasonNeeded' | 'low' | 'medium' | 'high',
  string
>;

export function InspectionForm({
  caseId,
  checklist,
  existingPhotosCount,
  initial,
  showSupplierRef,
  labels,
}: {
  caseId: string;
  checklist: ChecklistView[];
  existingPhotosCount: number;
  initial: { remarks: string; severity: string; estimatedCost: string; supplierRef: string; report: string };
  showSupplierRef: boolean;
  labels: Labels;
}) {
  const [state, action, pending] = useActionState<InspectionFormState, FormData>(inspect, {});

  return (
    <form action={action} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <input type="hidden" name="id" value={caseId} />
      <input type="hidden" name="checklistCount" value={checklist.length} />

      {state.error && (
        <p role="alert" className={errorBox}>
          {labels[state.error]}
        </p>
      )}
      {state.saved && (
        <p role="status" className="rounded-md border border-green-300 bg-green-50 px-3 py-2 text-green-900">
          {labels.draftSavedMessage}
        </p>
      )}

      {checklist.length > 0 && (
        <fieldset className="space-y-3">
          <legend className="font-semibold">{labels.checklist}</legend>
          {checklist.map((item, i) => (
            <div key={item.raw} className="rounded-md border border-slate-200 p-3">
              <label className="flex items-start gap-2 font-medium">
                <input type="checkbox" name={`check_${i}`} defaultChecked={item.checked} className="mt-1 h-5 w-5" />
                <span>{item.label}</span>
              </label>
              <input
                name={`note_${i}`}
                defaultValue={item.note}
                maxLength={300}
                placeholder={labels.itemNote}
                className={`${field} mt-2 text-sm`}
              />
            </div>
          ))}
        </fieldset>
      )}

      {existingPhotosCount < 3 && (
        <label className="block">
          {labels.inspectionPhotos} ({existingPhotosCount}/3)
          <input
            name="photos"
            type="file"
            accept="image/jpeg,image/png"
            capture="environment"
            multiple
            className={`${field} py-2`}
          />
        </label>
      )}

      <label className="block">
        {labels.remarks}
        <textarea name="remarks" rows={3} maxLength={2000} defaultValue={initial.remarks} className={`${field} py-2`} />
      </label>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          {labels.severity}
          <select name="severity" defaultValue={initial.severity} required className={field}>
            {(['low', 'medium', 'high'] as const).map((s) => (
              <option key={s} value={s}>
                {labels[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          {labels.estimatedCost}
          <input
            name="estimatedCost"
            type="number"
            min="0"
            step="0.01"
            defaultValue={initial.estimatedCost}
            required
            className={field}
          />
        </label>
      </div>

      {showSupplierRef && (
        <label className="block">
          {labels.supplierRef}
          <input name="supplierRef" maxLength={100} defaultValue={initial.supplierRef} className={field} />
        </label>
      )}

      <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">{labels.aiHookNotice}</p>

      <label className="block">
        {labels.inspectionReport}
        <textarea name="report" rows={4} maxLength={4000} defaultValue={initial.report} required className={`${field} py-2`} />
      </label>

      <div className="flex flex-wrap gap-3">
        <button type="submit" name="intent" value="draft" formNoValidate disabled={pending} className={plainButton}>
          {labels.saveDraft}
        </button>
        <button type="submit" name="intent" value="submit" disabled={pending} className={`${button} flex-1`}>
          {labels.submitInspection}
        </button>
      </div>
    </form>
  );
}

export function ReturnForm({ caseId, labels }: { caseId: string; labels: Labels }) {
  const [state, action, pending] = useActionState<ReturnFormState, FormData>(returnToRouting, {});

  return (
    <form action={action} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="font-semibold">{labels.returnCase}</h2>
      {state.error && (
        <p role="alert" className={errorBox}>
          {labels[state.error]}
        </p>
      )}
      <input type="hidden" name="id" value={caseId} />
      <label className="block">
        {labels.returnReason}
        <input name="reason" required maxLength={500} className={field} />
      </label>
      <button disabled={pending} className={plainButton}>
        {labels.returnCase}
      </button>
    </form>
  );
}
