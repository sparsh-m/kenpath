'use client';

import { useActionState } from 'react';
import { button, errorBox, field } from '../ui';
import { changePassword, type ChangeState } from './actions';

type Labels = Record<'current' | 'next' | 'again' | 'submit' | NonNullable<ChangeState['error']>, string>;

export function ChangePasswordForm({ labels }: { labels: Labels }) {
  const [state, action, pending] = useActionState<ChangeState, FormData>(changePassword, {});
  return (
    <form action={action} className="mt-6 space-y-4">
      {state.error && (
        <p role="alert" className={errorBox}>
          {labels[state.error]}
        </p>
      )}
      {(['current', 'next', 'again'] as const).map((name) => (
        <label key={name} className="block text-sm font-medium text-slate-800">
          {labels[name]}
          <input name={name} type="password" required autoComplete={name === 'current' ? 'current-password' : 'new-password'} className={field} />
        </label>
      ))}
      <button disabled={pending} className={`${button} mt-2 w-full`}>
        {labels.submit}
      </button>
    </form>
  );
}
