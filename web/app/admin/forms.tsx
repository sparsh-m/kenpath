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
    <form action={action} className="space-y-4">
      <Result state={state} messages={messages} />
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium text-slate-800">
          {labels.staffId}
          <input name="staffId" required pattern="[A-Za-z0-9]{3,16}" autoComplete="off" className={field} />
        </label>
        <label className="block text-sm font-medium text-slate-800">
          {labels.name}
          <input name="name" required maxLength={100} autoComplete="off" className={field} />
        </label>
        {([['role', roles], ['department', departments]] as const).map(([name, options]) => (
          <label key={name} className="block text-sm font-medium text-slate-800">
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
      </div>
      <fieldset>
        <legend className="text-sm font-medium text-slate-800">{labels.wards}</legend>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
          {wards.map((w) => (
            <label key={w.value} className="flex min-h-8 items-center gap-2 text-sm text-slate-800">
              <input type="checkbox" name="wards" value={w.value} className="h-4 w-4 rounded border-slate-300" />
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
      <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white shadow-sm">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
            <div className="space-y-1">
              <p className="font-semibold text-slate-900">{row.heading}</p>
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
