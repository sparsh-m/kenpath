'use client';

import { startTransition, useActionState, type ComponentProps, type FormEvent } from 'react';
import { LocationPicker } from '../../report/location-picker';
import { button, errorBox, field } from '../../ui';
import { register, type RegisterState } from '../actions';

type Labels = ComponentProps<typeof LocationPicker>['labels'] &
  Record<'walk_in' | 'phone' | 'howReceived' | 'callerName' | 'mobileNumber' | 'description' | 'photosOptional' | 'submitComplaint' | 'submitting' | NonNullable<RegisterState['error']>, string>;

export function RegisterForm({ labels }: { labels: Labels }) {
  const [state, action, pending] = useActionState<RegisterState, FormData>(register, {});

  // Sent by hand so that a refused form keeps what was typed.
  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  }

  return (
    <form action={action} onSubmit={send} className="mt-4 space-y-4">
      <label className="block">
        {labels.howReceived}
        <select name="source" className={field}>
          <option value="walk_in">{labels.walk_in}</option>
          <option value="phone">{labels.phone}</option>
        </select>
      </label>
      <label className="block">
        {labels.callerName}
        <input name="name" maxLength={100} autoComplete="off" className={field} />
      </label>
      <label className="block">
        {labels.mobileNumber}
        <input name="phone" type="tel" autoComplete="off" className={field} />
      </label>
      <label className="block">
        {labels.description}
        <textarea name="description" rows={3} required maxLength={1000} className={`${field} py-2`} />
      </label>
      <label className="block">
        {labels.photosOptional}
        <input name="photos" type="file" accept="image/jpeg,image/png" multiple className={`${field} py-2`} />
      </label>
      <LocationPicker labels={labels} byTapOnly />
      {state.error && (
        <p role="alert" className={errorBox}>
          {labels[state.error]}
        </p>
      )}
      <button disabled={pending} className={`${button} w-full`}>
        {pending ? labels.submitting : labels.submitComplaint}
      </button>
    </form>
  );
}
