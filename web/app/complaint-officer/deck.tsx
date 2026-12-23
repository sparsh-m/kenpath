'use client';

import { useActionState, useRef, useState } from 'react';
import type { HistoryItem } from '@/lib/history';
import { CaseHistory } from '../case-history';
import { button, errorBox, field, plainButton } from '../ui';
import { assign, flag, hold, resume, type CaseState } from './actions';
import { PointMap } from './point-map';

type Option = { value: string; label: string };

export type Card = {
  id: string;
  number: string;
  lng: number;
  lat: number;
  photos: string[];
  title: string;
  ward: string;
  filed: string;
  urgency: { level: 'low' | 'medium' | 'high' | null; label: string };
  overdue: boolean;
  deadlineText: string | null;
  timeLeftText: string | null;
  source: string;
  description: string | null;
  contact: string | null;
  facts: string[];
  history: HistoryItem[];
  form: null | {
    type: string;
    severity: string;
    department: Record<string, string>; // default department of each type
    officers: { id: string; department: string; label: string }[]; // best first
  };
  canResume: boolean;
  canFlag: boolean;
};

export type DeckLabels = Record<
  | 'previous' | 'next' | 'details' | 'photo' | 'noPhoto' | 'mapFailed' | 'type' | 'chooseType' | 'department' | 'severity'
  | 'fieldOfficer' | 'noOfficer' | 'assign' | 'holdCase' | 'holdReason' | 'resume' | 'flagCase' | 'flagReason' | 'flagNote'
  | 'caseInvalid' | 'reasonNeeded' | 'caseHistory' | 'overdue',
  string
>;

type Lists = { types: Option[]; departments: Option[]; severities: Option[]; reasons: Option[] };

const URGENCY_STYLE = { high: 'bg-red-100 text-red-800', medium: 'bg-amber-100 text-amber-800', low: 'bg-slate-100 text-slate-700' };

/** One card for each case, side by side. Swiping only moves between them; acting takes a button. */
export function Deck({ cards, labels, lists }: { cards: Card[]; labels: DeckLabels; lists: Lists }) {
  const track = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const go = (to: number) => {
    const el = track.current?.children[Math.max(0, Math.min(cards.length - 1, to))] as HTMLElement | undefined;
    el?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  };

  return (
    <div>
      <div className="mt-3 flex items-center justify-between">
        <button type="button" onClick={() => go(at - 1)} disabled={at === 0} className={`${plainButton} disabled:opacity-40`}>
          ‹ {labels.previous}
        </button>
        <p aria-live="polite">
          {Math.min(at, cards.length - 1) + 1} / {cards.length}
        </p>
        <button type="button" onClick={() => go(at + 1)} disabled={at >= cards.length - 1} className={`${plainButton} disabled:opacity-40`}>
          {labels.next} ›
        </button>
      </div>
      <div
        ref={track}
        onScroll={(e) => {
          const el = e.currentTarget;
          const card = el.firstElementChild as HTMLElement;
          setAt(Math.round(el.scrollLeft / (card.offsetWidth + 12)));
        }}
        className="mt-3 flex snap-x snap-mandatory items-start gap-3 overflow-x-auto pb-4"
      >
        {cards.map((card) => (
          <CaseCard key={card.id} card={card} labels={labels} lists={lists} />
        ))}
      </div>
    </div>
  );
}

function CaseCard({ card, labels, lists }: { card: Card; labels: DeckLabels; lists: Lists }) {
  const [open, setOpen] = useState(false);
  return (
    <article id={card.number} className="w-full shrink-0 snap-center overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-md">
      {card.photos.length > 0 ? (
        // eslint-disable-next-line @next/next/no-img-element -- private files, served by the app after a permission check
        <img src={`/photos/${card.photos[0]}`} alt={labels.photo} loading="lazy" className="h-64 w-full bg-slate-100 object-contain" />
      ) : (
        <p className="flex h-24 items-center justify-center bg-slate-100 text-slate-500">{labels.noPhoto}</p>
      )}
      <div className="space-y-1 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {card.overdue && (
            <span className="rounded-full bg-red-600 px-2.5 py-0.5 font-semibold text-white">{labels.overdue}</span>
          )}
          <span className={`inline-block rounded-full px-3 py-0.5 text-sm ${URGENCY_STYLE[card.urgency.level ?? 'low']}`}>{card.urgency.label}</span>
        </div>
        <h2 className="text-lg font-bold">{card.title}</h2>
        <p className="text-sm text-slate-600">
          {card.number} · {card.ward} · {card.filed} · {card.source}
        </p>
        {(card.timeLeftText || card.deadlineText) && (
          <p className={`text-sm ${card.overdue ? 'font-semibold text-red-700' : 'text-slate-600'}`}>
            {[card.timeLeftText, card.deadlineText].filter(Boolean).join(' · ')}
          </p>
        )}
        {card.description && <p className={open ? '' : 'line-clamp-2'}>{card.description}</p>}
      </div>
      <details onToggle={(e) => setOpen(e.currentTarget.open)} className="border-t border-slate-200">
        <summary className="cursor-pointer px-4 py-3 font-semibold">{labels.details}</summary>
        <div className="space-y-4 px-4 pb-4">
          {card.photos.slice(1).map((p) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={p} src={`/photos/${p}`} alt={labels.photo} loading="lazy" className="w-full rounded-md" />
          ))}
          {card.contact && <p>{card.contact}</p>}
          {card.facts.map((f) => (
            <p key={f}>{f}</p>
          ))}
          {open && <PointMap lng={card.lng} lat={card.lat} failed={labels.mapFailed} />}
          {card.form && <AssignForm card={card} form={card.form} labels={labels} lists={lists} />}
          {card.canResume && <ResumeForm id={card.id} labels={labels} />}
          {card.form && <HoldForm id={card.id} labels={labels} />}
          {card.canFlag && <FlagForm id={card.id} labels={labels} reasons={lists.reasons} />}
          <CaseHistory items={card.history} heading={labels.caseHistory} />
        </div>
      </details>
    </article>
  );
}

function Problem({ state, labels }: { state: CaseState; labels: DeckLabels }) {
  return state.error ? (
    <p role="alert" className={errorBox}>
      {labels[state.error]}
    </p>
  ) : null;
}

function Select({ name, label, options, value, onChange }: { name: string; label: string; options: Option[]; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block">
      {label}
      <select name={name} value={value} required onChange={(e) => onChange(e.target.value)} className={field}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function AssignForm({ card, form, labels, lists }: { card: Card; form: NonNullable<Card['form']>; labels: DeckLabels; lists: Lists }) {
  const [state, action, pending] = useActionState<CaseState, FormData>(assign, {});
  const [type, setType] = useState(form.type);
  const [department, setDepartment] = useState(form.department[form.type] ?? '');
  const [severity, setSeverity] = useState(form.severity);
  const [chosen, setChosen] = useState('');
  const officers = form.officers.filter((o) => o.department === department);
  const officer = officers.some((o) => o.id === chosen) ? chosen : (officers[0]?.id ?? '');

  return (
    <form action={action} className="space-y-3">
      <Problem state={state} labels={labels} />
      <input type="hidden" name="id" value={card.id} />
      <Select
        name="type"
        label={labels.type}
        options={[{ value: '', label: labels.chooseType }, ...lists.types]}
        value={type}
        onChange={(v) => {
          setType(v);
          setDepartment(form.department[v] ?? '');
        }}
      />
      <Select name="department" label={labels.department} options={[{ value: '', label: '—' }, ...lists.departments]} value={department} onChange={setDepartment} />
      <Select name="severity" label={labels.severity} options={[{ value: '', label: '—' }, ...lists.severities]} value={severity} onChange={setSeverity} />
      {department && officers.length === 0 ? (
        <p className={errorBox}>{labels.noOfficer}</p>
      ) : (
        <Select
          name="officer"
          label={labels.fieldOfficer}
          options={officers.length ? officers.map((o) => ({ value: o.id, label: o.label })) : [{ value: '', label: '—' }]}
          value={officer}
          onChange={setChosen}
        />
      )}
      <button disabled={pending} className={`${button} w-full`}>
        {labels.assign}
      </button>
    </form>
  );
}

function ResumeForm({ id, labels }: { id: string; labels: DeckLabels }) {
  const [state, action, pending] = useActionState<CaseState, FormData>(resume, {});
  return (
    <form action={action}>
      <Problem state={state} labels={labels} />
      <input type="hidden" name="id" value={id} />
      <button disabled={pending} className={`${button} w-full`}>
        {labels.resume}
      </button>
    </form>
  );
}

function HoldForm({ id, labels }: { id: string; labels: DeckLabels }) {
  const [state, action, pending] = useActionState<CaseState, FormData>(hold, {});
  return (
    <form action={action} className="space-y-2 border-t border-slate-200 pt-3">
      <Problem state={state} labels={labels} />
      <input type="hidden" name="id" value={id} />
      <label className="block">
        {labels.holdReason}
        <input name="reason" required maxLength={500} className={field} />
      </label>
      <button disabled={pending} className={plainButton}>
        {labels.holdCase}
      </button>
    </form>
  );
}

function FlagForm({ id, labels, reasons }: { id: string; labels: DeckLabels; reasons: Option[] }) {
  const [state, action, pending] = useActionState<CaseState, FormData>(flag, {});
  return (
    <form action={action} className="space-y-2 border-t border-slate-200 pt-3">
      <Problem state={state} labels={labels} />
      <input type="hidden" name="id" value={id} />
      <label className="block">
        {labels.flagReason}
        <select name="reason" className={field}>
          {reasons.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        {labels.flagNote}
        <input name="note" required maxLength={500} className={field} />
      </label>
      <button disabled={pending} className={plainButton}>
        {labels.flagCase}
      </button>
    </form>
  );
}
