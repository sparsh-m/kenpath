'use client';

import { useActionState } from 'react';
import { button, errorBox, field, plainButton } from '../ui';
import { citizenSignIn, type CodeState } from './actions';

type Labels = Record<'mobileNumber' | 'sendCode' | 'codeLabel' | 'signIn' | 'demoCode' | 'changeNumber' | NonNullable<CodeState['error']>, string>;

export function CitizenSignIn({ labels }: { labels: Labels }) {
  const [state, action, pending] = useActionState<CodeState, FormData>(citizenSignIn, {});
  return (
    <form action={action} className="mt-6 space-y-4">
      {state.error && (
        <p role="alert" className={errorBox}>
          {labels[state.error]}
        </p>
      )}
      {state.phone ? (
        <>
          {state.code && (
            <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
              {labels.demoCode} <strong className="text-base font-bold">{state.code}</strong>
            </p>
          )}
          <input type="hidden" name="phone" value={state.phone} />
          <label className="block text-sm font-medium text-slate-800">
            {labels.codeLabel}
            <input key="code" name="code" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" className={field} />
          </label>
          <div className="flex flex-wrap gap-2 pt-2">
            <button disabled={pending} className={`${button} flex-1`}>
              {labels.signIn}
            </button>
            <a href="/report" className={`${plainButton} inline-flex items-center justify-center`}>
              {labels.changeNumber}
            </a>
          </div>
        </>
      ) : (
        <>
          <label className="block text-sm font-medium text-slate-800">
            {labels.mobileNumber}
            <input key="phone" name="phone" type="tel" required autoComplete="tel" className={field} />
          </label>
          <button disabled={pending} className={`${button} mt-2 w-full`}>
            {labels.sendCode}
          </button>
        </>
      )}
    </form>
  );
}
