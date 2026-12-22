'use client';

import { startTransition, useActionState, useState, type ComponentProps, type FormEvent } from 'react';
import { button, errorBox, field } from '../ui';
import { submitComplaint, type ReportState } from './actions';
import { LocationPicker } from './location-picker';

type Labels = ComponentProps<typeof LocationPicker>['labels'] &
  Record<'photos' | 'descriptionLabel' | 'submitComplaint' | 'submitting' | NonNullable<ReportState['error']>, string>;

export function ReportForm({ labels }: { labels: Labels }) {
  const [state, action, pending] = useActionState<ReportState, FormData>(submitComplaint, {});
  const [tooBig, setTooBig] = useState(false);
  const error = tooBig ? 'needPhoto' : state.error;

  // Sent by hand so that a refused form keeps the chosen photos and text.
  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const files = data.getAll('photos') as File[];
    const bad = files.length > 3 || files.some((f) => f.size > 5 * 1024 * 1024);
    setTooBig(bad);
    if (!bad) startTransition(() => action(data));
  }

  return (
    <form action={action} onSubmit={send} className="mt-4 space-y-4">
      <label className="block">
        {labels.photos}
        <input name="photos" type="file" accept="image/jpeg,image/png" multiple required className={`${field} py-2`} />
      </label>
      <label className="block">
        {labels.descriptionLabel}
        <textarea name="description" rows={3} maxLength={1000} className={`${field} py-2`} />
      </label>
      <LocationPicker labels={labels} />
      {error && (
        <p role="alert" className={errorBox}>
          {labels[error]}
        </p>
      )}
      <button disabled={pending} className={`${button} w-full`}>
        {pending ? labels.submitting : labels.submitComplaint}
      </button>
    </form>
  );
}
