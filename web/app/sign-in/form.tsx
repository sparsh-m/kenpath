'use client';

import { useActionState } from 'react';
import { button, errorBox, field } from '../ui';
import { signIn, type SignInState } from './actions';

type Labels = { staffId: string; password: string; submit: string; wrong: string; address: string };

export function SignInForm({ labels }: { labels: Labels }) {
  const [state, action, pending] = useActionState<SignInState, FormData>(signIn, {});
  return (
    <form action={action} className="mt-4 max-w-sm space-y-4">
      {state.error && (
        <p role="alert" className={errorBox}>
          {labels[state.error]}
        </p>
      )}
      <label className="block">
        {labels.staffId}
        <input name="staffId" required autoComplete="username" autoCapitalize="characters" defaultValue={state.staffId} className={field} />
      </label>
      <label className="block">
        {labels.password}
        <input name="password" type="password" required autoComplete="current-password" className={field} />
      </label>
      <button disabled={pending} className={button}>
        {labels.submit}
      </button>
    </form>
  );
}
