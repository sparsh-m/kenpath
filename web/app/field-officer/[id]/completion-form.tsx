'use client';

import { startTransition, useActionState, useEffect, useState, type FormEvent } from 'react';
import { button, errorBox, field } from '../../ui';
import { complete, type CompletionFormState } from '../actions';
import { CameraCapture, type CameraCaptureLabels } from './camera-capture';

type Labels = Record<
  | 'completionHeading'
  | 'guidanceHeading'
  | 'guidance'
  | 'completionPhotosInput'
  | 'completionNoteOptional'
  | 'aiCompletionHookNotice'
  | 'submitCompletion'
  | 'submittingCompletion'
  | 'caseInvalid'
  | 'needPhoto'
  | 'needCompletionPhoto'
  | 'tooManyPhotos',
  string
> &
  Omit<CameraCaptureLabels, 'inputLabel'>;

export function CompletionForm({
  caseId,
  completionProof,
  labels,
}: {
  caseId: string;
  completionProof: 'photo' | 'night_photo';
  labels: Labels;
}) {
  const [state, action, pending] = useActionState<CompletionFormState, FormData>(complete, {});
  const [syncSignal, setSyncSignal] = useState(0);

  useEffect(() => {
    if (state.error) {
      setSyncSignal((n) => n + 1);
    }
  }, [state]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | HTMLInputElement | null;
    const data = new FormData(event.currentTarget, submitter ?? undefined);
    startTransition(() => action(data));
  }

  return (
    <form action={action} onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="text-lg font-bold">{labels.completionHeading}</h2>
      <input type="hidden" name="id" value={caseId} />

      {completionProof === 'night_photo' ? (
        <div role="note" className="rounded-md border border-indigo-300 bg-indigo-50 px-3 py-2 text-sm text-indigo-950">
          <p className="font-semibold">{labels.guidanceHeading}</p>
          <p className="mt-1">{labels.guidance}</p>
        </div>
      ) : (
        <p className="text-sm text-slate-600">{labels.guidance}</p>
      )}

      {state.error && (
        <p role="alert" className={errorBox}>
          {labels[state.error]}
        </p>
      )}

      <CameraCapture
        maxPhotos={3}
        required
        syncSignal={syncSignal}
        labels={{
          inputLabel: labels.completionPhotosInput,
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

      <label className="block">
        {labels.completionNoteOptional}
        <textarea name="note" rows={3} maxLength={2000} className={`${field} py-2`} />
      </label>

      <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
        {labels.aiCompletionHookNotice}
      </p>

      <button type="submit" disabled={pending} className={`${button} w-full`}>
        {pending ? labels.submittingCompletion : labels.submitCompletion}
      </button>
    </form>
  );
}
