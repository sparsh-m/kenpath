'use client';

import { useActionState } from 'react';
import { button, errorBox, field } from '../ui';
import { signIn, type SignInState } from './actions';

type Labels = { staffId: string; password: string; submit: string; wrong: string; address: string };

export function SignInForm({ labels }: { labels: Labels }) {
  const [state, action, pending] = useActionState<SignInState, FormData>(signIn, {});
  return (
    <form action={action} className="mt-6 space-y-4">
      {state.error && (
        <p role="alert" className={errorBox}>
          {labels[state.error]}
        </p>
      )}
      <label className="block text-sm font-medium text-slate-800">
        {labels.staffId}
        <input name="staffId" required autoComplete="username" autoCapitalize="characters" defaultValue={state.staffId} className={field} />
      </label>
      <label className="block text-sm font-medium text-slate-800">
        {labels.password}
        <input name="password" type="password" required autoComplete="current-password" className={field} />
      </label>
      <button disabled={pending} className={`${button} mt-2 w-full`}>
        {labels.submit}
      </button>
    </form>
  );
}
