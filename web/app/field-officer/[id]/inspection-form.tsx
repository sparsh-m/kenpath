'use client';

import { startTransition, useActionState, useEffect, useState, type FormEvent } from 'react';
import { button, errorBox, field, plainButton } from '../../ui';
import { inspect, returnToRouting, type InspectionFormState, type ReturnFormState } from '../actions';
import { CameraCapture, type CameraCaptureLabels } from './camera-capture';

type ChecklistView = { raw: string; label: string; checked: boolean; note: string };

type Labels = Record<
  | 'checklist' | 'itemNote' | 'inspectionPhotos' | 'deletePhoto' | 'remarks' | 'severity' | 'estimatedCost'
  | 'supplierRef' | 'inspectionReport' | 'aiInspectionHeading' | 'aiInspectionAdvisory' | 'runAiDraft'
  | 'runningAiDraft' | 'aiDraftDoneMessage' | 'aiDraftOffMessage' | 'aiDraftFailedMessage' | 'aiGapsHeading'
  | 'aiNoGaps' | 'aiDraftPreviewHeading' | 'aiModelLabel' | 'useAiDraft' | 'aiDraftAppliedMessage'
  | 'aiOverwriteConfirmPrompt' | 'aiOverwriteConfirmAction' | 'aiOverwriteCancelAction'
  | 'saveDraft' | 'draftSavedMessage' | 'submitInspection'
  | 'returnCase' | 'returnReason' | 'caseInvalid' | 'needPhoto' | 'needInspectionPhoto' | 'needReport'
  | 'tooManyPhotos' | 'invalidCost' | 'reasonNeeded' | 'low' | 'medium' | 'high',
  string
> &
  Omit<CameraCaptureLabels, 'inputLabel'>;

export function InspectionForm({
  caseId,
  checklist,
  existingPhotosCount,
  initial,
  initialAi,
  showSupplierRef,
  labels,
}: {
  caseId: string;
  checklist: ChecklistView[];
  existingPhotosCount: number;
  initial: { remarks: string; severity: string; estimatedCost: string; supplierRef: string; report: string };
  initialAi: { gaps: string[]; draft: string | null; model: string | null };
  showSupplierRef: boolean;
  labels: Labels;
}) {
  const [state, action, pending] = useActionState<InspectionFormState, FormData>(inspect, {});
  const [reportText, setReportText] = useState(initial.report);
  const [lastAppliedDraft, setLastAppliedDraft] = useState<string | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [appliedNotice, setAppliedNotice] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const [syncSignal, setSyncSignal] = useState(0);

  useEffect(() => {
    if (state.saved) {
      setResetSignal((n) => n + 1);
    } else if (state.error) {
      setSyncSignal((n) => n + 1);
    }
  }, [state]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | HTMLInputElement | null;
    const data = new FormData(event.currentTarget, submitter ?? undefined);
    if (submitter?.name && !data.has(submitter.name)) {
      data.append(submitter.name, submitter.value);
    }
    startTransition(() => action(data));
  }

  const aiGaps = state.aiRan ? (state.aiGaps ?? []) : initialAi.gaps;
  const aiDraft = state.aiRan ? (state.aiDraft ?? initialAi.draft) : initialAi.draft;
  const aiModel = state.aiRan ? (state.aiModel ?? initialAi.model) : initialAi.model;
  const hasAiOutput = state.aiRan || aiGaps.length > 0 || Boolean(aiDraft);

  function applyDraft(force = false) {
    if (!aiDraft) return;
    const trimmed = reportText.trim();
    const hasCustomEdits =
      trimmed.length > 0 &&
      trimmed !== aiDraft.trim() &&
      trimmed !== (lastAppliedDraft ?? '').trim();
    if (hasCustomEdits && !force) {
      setConfirmReplace(true);
      setAppliedNotice(false);
      return;
    }
    setReportText(aiDraft);
    setLastAppliedDraft(aiDraft);
    setConfirmReplace(false);
    setAppliedNotice(true);
  }

  return (
    <form action={action} onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <input type="hidden" name="id" value={caseId} />
      <input type="hidden" name="checklistCount" value={checklist.length} />

      {state.error && (
        <p role="alert" className={errorBox}>
          {labels[state.error]}
        </p>
      )}
      {state.saved && !state.aiRan && (
        <p role="status" className="rounded-md border border-green-300 bg-green-50 px-3 py-2 text-green-900">
          {labels.draftSavedMessage}
        </p>
      )}
      {state.aiRan && state.aiStatus === 'done' && (
        <p role="status" className="rounded-md border border-green-300 bg-green-50 px-3 py-2 text-green-900">
          {labels.aiDraftDoneMessage}
        </p>
      )}
      {state.aiRan && state.aiStatus === 'off' && (
        <p role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-amber-950">
          {labels.aiDraftOffMessage}
        </p>
      )}
      {state.aiRan && state.aiStatus === 'failed' && (
        <p role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-amber-950">
          {labels.aiDraftFailedMessage}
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
        <CameraCapture
          maxPhotos={3 - existingPhotosCount}
          resetSignal={resetSignal}
          syncSignal={syncSignal}
          labels={{
            inputLabel: `${labels.inspectionPhotos} (${existingPhotosCount}/3)`,
            openCamera: labels.openCamera,
            captureFrame: labels.captureFrame,
            closeCamera: labels.closeCamera,
            cameraUnavailable: labels.cameraUnavailable,
            gpsReady: labels.gpsReady,
            gpsUnavailable: labels.gpsUnavailable,
            cameraCapturedTag: labels.cameraCapturedTag,
            fileFallbackTag: labels.fileFallbackTag,
            removeSelectedPhoto: labels.removeSelectedPhoto,
          }}
        />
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

      <section className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-900">{labels.aiInspectionHeading}</h2>
          <button
            type="submit"
            name="intent"
            value="ai_draft"
            formNoValidate
            disabled={pending}
            className={`${plainButton} border-indigo-300 text-sm font-medium text-indigo-950 disabled:opacity-50`}
          >
            {pending ? labels.runningAiDraft : labels.runAiDraft}
          </button>
        </div>
        <p className="text-xs text-slate-700">{labels.aiInspectionAdvisory}</p>

        {hasAiOutput && (
          <div className="space-y-3 border-t border-indigo-200 pt-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">{labels.aiGapsHeading}</h3>
              {aiGaps.length > 0 ? (
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-amber-950">
                  {aiGaps.map((gap, idx) => (
                    <li key={`${idx}-${gap}`}>{gap}</li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-sm text-green-900">{labels.aiNoGaps}</p>
              )}
            </div>

            {aiDraft && (
              <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">{labels.aiDraftPreviewHeading}</h3>
                  {aiModel && (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                      {labels.aiModelLabel.replace('{model}', aiModel)}
                    </span>
                  )}
                </div>
                <p className="whitespace-pre-line text-sm text-slate-800">{aiDraft}</p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => applyDraft(false)}
                    className={`${plainButton} min-h-9 text-sm font-medium`}
                  >
                    {labels.useAiDraft}
                  </button>
                  {appliedNotice && <span className="text-xs text-green-800">{labels.aiDraftAppliedMessage}</span>}
                </div>
                {confirmReplace && (
                  <div role="alert" className="space-y-2 rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-950">
                    <p>{labels.aiOverwriteConfirmPrompt}</p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => applyDraft(true)}
                        className="min-h-8 rounded border border-amber-700 bg-amber-700 px-2.5 text-white"
                      >
                        {labels.aiOverwriteConfirmAction}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmReplace(false)}
                        className="min-h-8 rounded border border-slate-300 bg-white px-2.5 text-slate-800"
                      >
                        {labels.aiOverwriteCancelAction}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      <label className="block">
        {labels.inspectionReport}
        <textarea
          name="report"
          rows={4}
          maxLength={4000}
          value={reportText}
          onChange={(e) => {
            setReportText(e.target.value);
            setConfirmReplace(false);
            setAppliedNotice(false);
          }}
          required
          className={`${field} py-2`}
        />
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
