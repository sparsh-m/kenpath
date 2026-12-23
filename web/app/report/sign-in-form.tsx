'use client';

import { useActionState } from 'react';
import { button, errorBox, field, plainButton } from '../ui';
import { citizenSignIn, type CodeState } from './actions';

type Labels = Record<'mobileNumber' | 'sendCode' | 'codeLabel' | 'signIn' | 'demoCode' | 'changeNumber' | NonNullable<CodeState['error']>, string>;

export function CitizenSignIn({ labels }: { labels: Labels }) {
  const [state, action, pending] = useActionState<CodeState, FormData>(citizenSignIn, {});
  return (
    <form action={action} className="mt-4 max-w-sm space-y-4">
      {state.error && (
        <p role="alert" className={errorBox}>
          {labels[state.error]}
        </p>
      )}
      {state.phone ? (
        <>
          {state.code && (
            <p role="status" className="rounded-md border border-amber-400 bg-amber-50 px-3 py-2">
              {labels.demoCode} <strong className="text-lg">{state.code}</strong>
            </p>
          )}
          <input type="hidden" name="phone" value={state.phone} />
          <label className="block">
            {labels.codeLabel}
            <input key="code" name="code" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" className={field} />
          </label>
          <div className="flex gap-2">
            <button disabled={pending} className={button}>
              {labels.signIn}
            </button>
            <a href="/report" className={`${plainButton} flex items-center`}>
              {labels.changeNumber}
            </a>
          </div>
        </>
      ) : (
        <>
          <label className="block">
            {labels.mobileNumber}
            <input key="phone" name="phone" type="tel" required autoComplete="tel" className={field} />
          </label>
          <button disabled={pending} className={button}>
            {labels.sendCode}
          </button>
        </>
      )}
    </form>
  );
}
