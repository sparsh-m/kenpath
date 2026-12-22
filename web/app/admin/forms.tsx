'use client';

import { useActionState } from 'react';
import { button, errorBox, field, plainButton } from '../ui';
import { createStaff, updateStaff, type AdminState } from './actions';

type Option = { value: string; label: string };
type Messages = Record<'invalid' | 'taken' | 'self' | 'tempPassword', string>;

function Result({ state, messages }: { state: AdminState; messages: Messages }) {
  if (state.error) {
    return (
      <p role="alert" className={errorBox}>
        {messages[state.error]}
      </p>
    );
  }
  if (!state.created) return null;
  return (
    <p role="status" className="rounded-md border border-amber-400 bg-amber-50 px-3 py-2">
      {messages.tempPassword} <strong>{state.created.staffId}</strong>: <code>{state.created.password}</code>
    </p>
  );
}

type CreateProps = {
  labels: Record<'staffId' | 'name' | 'role' | 'department' | 'wards' | 'submit', string>;
  messages: Messages;
  roles: Option[];
  departments: Option[];
  wards: Option[];
};

export function CreateStaffForm({ labels, messages, roles, departments, wards }: CreateProps) {
  const [state, action, pending] = useActionState<AdminState, FormData>(createStaff, {});
  return (
    <form action={action} className="space-y-3">
      <Result state={state} messages={messages} />
      <label className="block">
        {labels.staffId}
        <input name="staffId" required pattern="[A-Za-z0-9]{3,16}" autoComplete="off" className={field} />
      </label>
      <label className="block">
        {labels.name}
        <input name="name" required maxLength={100} autoComplete="off" className={field} />
      </label>
      {([['role', roles], ['department', departments]] as const).map(([name, options]) => (
        <label key={name} className="block">
          {labels[name]}
          <select name={name} className={field}>
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      ))}
      <fieldset>
        <legend>{labels.wards}</legend>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
          {wards.map((w) => (
            <label key={w.value} className="flex min-h-8 items-center gap-1">
              <input type="checkbox" name="wards" value={w.value} />
              {w.label}
            </label>
          ))}
        </div>
      </fieldset>
      <button disabled={pending} className={button}>
        {labels.submit}
      </button>
    </form>
  );
}

export type Row = { id: string; heading: string; detail: string; active: boolean; self: boolean };

type ListProps = {
  rows: Row[];
  labels: Record<'reset' | 'deactivate' | 'activate', string>;
  messages: Messages;
};

export function StaffList({ rows, labels, messages }: ListProps) {
  const [state, action, pending] = useActionState<AdminState, FormData>(updateStaff, {});
  return (
    <div className="space-y-2">
      <Result state={state} messages={messages} />
      <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <div>
              <p className="font-semibold">{row.heading}</p>
              <p className="text-sm text-slate-600">{row.detail}</p>
            </div>
            {!row.self && (
              <form action={action} className="flex gap-2">
                <input type="hidden" name="id" value={row.id} />
                <button name="task" value="reset" disabled={pending} className={plainButton}>
                  {labels.reset}
                </button>
                <button name="task" value={row.active ? 'deactivate' : 'activate'} disabled={pending} className={plainButton}>
                  {row.active ? labels.deactivate : labels.activate}
                </button>
              </form>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
