'use client';

import { useActionState, useRef, useState } from 'react';
import type { HistoryItem } from '@/lib/history';
import type { CatalogueRuleOption, ComplaintRuleItem } from '@/lib/rules';
import { CaseHistory } from '../case-history';
import { PriorityFacts, PriorityOverrideForm, type PriorityPanelLabels } from '../priority-panel';
import { RulesPanel, type RulesPanelLabels } from '../rules-panel';
import { button, errorBox, field, plainButton } from '../ui';
import { assign, flag, hold, manageRule, overridePriority, referEmergency, resume, type CaseState } from './actions';
import { PointMap } from './point-map';

type Option = { value: string; label: string };

export type CardRule = Pick<
  ComplaintRuleItem,
  | 'rule_key'
  | 'document_title'
  | 'section'
  | 'kind'
  | 'summary'
  | 'text'
  | 'pdf_page'
  | 'note'
  | 'checked'
  | 'source'
  | 'status'
  | 'confidence'
>;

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
  repeatCount: number;
  duplicateCount: number;
  priorityOverride: 'low' | 'medium' | 'high' | null;
  priorityOverrideReason: string | null;
  canOverridePriority: boolean;
  rules: CardRule[];
  ruleMatchStatus: string;
  effectiveType: string | null;
  canEditRules: boolean;
  source: string;
  description: string | null;
  descriptionEn: string | null;
  contact: string | null;
  facts: string[];
  history: HistoryItem[];
  form: null | {
    type: string;
    severity: string;
    suggestedDeadlineUrgent: boolean | null;
    officers: { id: string; department: string; label: string }[]; // best first
  };
  canResume: boolean;
  canFlag: boolean;
  aiEmergency: { flagged: boolean; reason: string | null };
  aiOtherAgency: { flagged: boolean; agency: string | null; reason: string | null };
  duplicateBadge: string | null;
  duplicateCandidates: {
    id: string;
    number: string;
    title: string;
    status: string;
    distanceText: string;
    similarityText: string | null;
    description: string | null;
    prefillNote: string;
  }[];
  emergencyReferral: null | { badge: string; banner: string; note: string; at: string };
};

export type DeckLabels = PriorityPanelLabels &
  RulesPanelLabels &
  Record<
    | 'previous' | 'next' | 'details' | 'photo' | 'noPhoto' | 'mapFailed' | 'type' | 'chooseType' | 'department' | 'severity'
    | 'fieldOfficer' | 'noOfficer' | 'assign' | 'holdCase' | 'holdReason' | 'resume' | 'flagCase' | 'flagReason' | 'flagNote'
    | 'caseInvalid' | 'reasonNeeded' | 'caseHistory' | 'overdue'
    | 'aiEmergencyBadge' | 'aiOtherAgencyBadge' | 'aiEmergencyHeading' | 'aiOtherAgencyHeading'
    | 'aiDuplicatesHeading' | 'prefillFlag' | 'emergencyReferralHeading' | 'emergencyService' | 'emergencyNote' | 'referEmergencyAction'
    | 'urgentHalfDeadlineLabel' | 'urgentDeadlinePreview' | 'aiSuggestedUrgentDeadline' | 'aiSuggestedNormalDeadline'
    | 'translatedDescriptionHeading' | 'rulesCountBadge',
    string
  >;

type Lists = {
  types: Option[];
  departments: Option[];
  severities: Option[];
  reasons: Option[];
  emergencyServices: Option[];
  departmentOfType: Record<string, string>;
  typeDeadlines: Record<string, number>;
};

const URGENCY_STYLE = { high: 'bg-red-100 text-red-800', medium: 'bg-amber-100 text-amber-800', low: 'bg-slate-100 text-slate-700' };

/** One card for each case, side by side. Swiping only moves between them; acting takes a button. */
export function Deck({
  cards,
  catalogue,
  labels,
  lists,
}: {
  cards: Card[];
  catalogue: CatalogueRuleOption[];
  labels: DeckLabels;
  lists: Lists;
}) {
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
          const card = el.firstElementChild as HTMLElement | null;
          if (card && card.offsetWidth > 0) {
            setAt(Math.round(el.scrollLeft / (card.offsetWidth + 12)));
          }
        }}
        className="mt-3 flex snap-x snap-mandatory items-start gap-3 overflow-x-auto pb-4"
      >
        {cards.map((card) => (
          <CaseCard key={card.id} card={card} catalogue={catalogue} labels={labels} lists={lists} />
        ))}
      </div>
    </div>
  );
}

function CaseCard({
  card,
  catalogue,
  labels,
  lists,
}: {
  card: Card;
  catalogue: CatalogueRuleOption[];
  labels: DeckLabels;
  lists: Lists;
}) {
  const [open, setOpen] = useState(false);
  const [flagReason, setFlagReason] = useState('spam');
  const [flagNote, setFlagNote] = useState('');
  const flagSectionRef = useRef<HTMLFormElement>(null);

  const prefillFlag = (reason: string, note: string) => {
    setFlagReason(reason);
    setFlagNote(note.slice(0, 500));
    flagSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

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
          {card.aiEmergency.flagged && (
            <span className="rounded-full bg-red-100 px-2.5 py-0.5 font-semibold text-red-900">{labels.aiEmergencyBadge}</span>
          )}
          {card.duplicateBadge && (
            <span className="rounded-full bg-purple-100 px-2.5 py-0.5 font-semibold text-purple-900">
              {card.duplicateBadge}
            </span>
          )}
          {card.aiOtherAgency.flagged && (
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-semibold text-amber-900">
              {card.aiOtherAgency.agency
                ? `${labels.aiOtherAgencyBadge}: ${card.aiOtherAgency.agency}`
                : labels.aiOtherAgencyBadge}
            </span>
          )}
          {card.emergencyReferral && (
            <span className="rounded-full bg-teal-100 px-2.5 py-0.5 font-semibold text-teal-900">
              {card.emergencyReferral.badge}
            </span>
          )}
          {card.rules.length > 0 && (
            <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 font-semibold text-indigo-900">
              {labels.rulesCountBadge.replace('{n}', String(card.rules.length))}
            </span>
          )}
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
        <PriorityFacts
          repeatCount={card.repeatCount}
          duplicateCount={card.duplicateCount}
          overrideReason={card.priorityOverrideReason}
          labels={labels}
        />
        {card.description && <p className={open ? '' : 'line-clamp-2'}>{card.description}</p>}
      </div>
      <details onToggle={(e) => setOpen(e.currentTarget.open)} className="border-t border-slate-200">
        <summary className="cursor-pointer px-4 py-3 font-semibold">{labels.details}</summary>
        <div className="space-y-4 px-4 pb-4">
          {card.photos.slice(1).map((p) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={p} src={`/photos/${p}`} alt={labels.photo} loading="lazy" className="w-full rounded-md" />
          ))}
          {card.descriptionEn && (
            <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
              <span className="font-semibold">{labels.translatedDescriptionHeading}:</span> {card.descriptionEn}
            </p>
          )}
          {card.contact && <p>{card.contact}</p>}
          {card.facts.map((f) => (
            <p key={f}>{f}</p>
          ))}
          {card.aiEmergency.flagged && (
            <section className="space-y-1 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-950">
              <p className="font-semibold">{labels.aiEmergencyHeading}</p>
              {card.aiEmergency.reason && <p>{card.aiEmergency.reason}</p>}
            </section>
          )}
          {card.emergencyReferral && (
            <section className="space-y-1 rounded-lg border border-teal-300 bg-teal-50 p-3 text-sm text-teal-950">
              <p className="font-semibold">
                {card.emergencyReferral.banner} · {card.emergencyReferral.at}
              </p>
              {card.emergencyReferral.note && <p>{card.emergencyReferral.note}</p>}
            </section>
          )}
          {card.aiOtherAgency.flagged && (
            <section className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
              <p className="font-semibold">
                {card.aiOtherAgency.agency
                  ? `${labels.aiOtherAgencyHeading}: ${card.aiOtherAgency.agency}`
                  : labels.aiOtherAgencyHeading}
              </p>
              {card.aiOtherAgency.reason && <p>{card.aiOtherAgency.reason}</p>}
              {card.canFlag && (
                <button
                  type="button"
                  onClick={() =>
                    prefillFlag(
                      'other_agency',
                      [card.aiOtherAgency.agency, card.aiOtherAgency.reason].filter(Boolean).join(': '),
                    )
                  }
                  className={plainButton}
                >
                  {labels.prefillFlag}
                </button>
              )}
            </section>
          )}
          {card.duplicateCandidates.length > 0 && (
            <section className="space-y-2 rounded-lg border border-purple-300 bg-purple-50 p-3 text-sm text-purple-950">
              <p className="font-semibold">{labels.aiDuplicatesHeading}</p>
              <ul className="space-y-2">
                {card.duplicateCandidates.map((cand) => (
                  <li key={cand.id} className="rounded border border-purple-200 bg-white p-2">
                    <p className="font-semibold">
                      {cand.number} · {cand.title}
                    </p>
                    <p className="text-xs text-slate-600">
                      {[cand.status, cand.distanceText, cand.similarityText].filter(Boolean).join(' · ')}
                    </p>
                    {cand.description && <p className="mt-1 text-xs text-slate-700">{cand.description}</p>}
                    {card.canFlag && (
                      <button
                        type="button"
                        onClick={() => prefillFlag('duplicate', cand.prefillNote)}
                        className="mt-1.5 rounded border border-purple-300 px-2 py-1 text-xs font-medium text-purple-900 hover:bg-purple-100"
                      >
                        {labels.prefillFlag}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {open && <PointMap lng={card.lng} lat={card.lat} failed={labels.mapFailed} />}
          {card.form && <AssignForm card={card} form={card.form} labels={labels} lists={lists} open={open} />}
          {card.canResume && <ResumeForm id={card.id} labels={labels} />}
          {card.form && <HoldForm id={card.id} labels={labels} />}
          {card.canFlag && (
            <FlagForm
              id={card.id}
              labels={labels}
              reasons={lists.reasons}
              reason={flagReason}
              note={flagNote}
              onReasonChange={setFlagReason}
              onNoteChange={setFlagNote}
              formRef={flagSectionRef}
            />
          )}
          {card.canFlag && (
            <ReferEmergencyForm
              id={card.id}
              labels={labels}
              services={lists.emergencyServices}
              defaultNote={card.aiEmergency.reason ?? ''}
            />
          )}
          {card.canOverridePriority && (
            <PriorityOverrideForm
              caseId={card.id}
              currentOverride={card.priorityOverride}
              currentReason={card.priorityOverrideReason}
              action={overridePriority}
              labels={labels}
            />
          )}
          <RulesPanel
            caseId={card.id}
            rules={card.rules as unknown as ComplaintRuleItem[]}
            catalogue={
              open
                ? catalogue
                : (() => {
                    const activeKeys = new Set(card.rules.map((r) => r.rule_key));
                    const first = catalogue.find((opt) => !activeKeys.has(opt.key));
                    return first ? [first] : [];
                  })()
            }
            effectiveType={card.effectiveType}
            ruleMatchStatus={card.ruleMatchStatus}
            canEdit={card.canEditRules}
            action={manageRule}
            labels={labels}
          />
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

function AssignForm({
  card,
  form,
  labels,
  lists,
  open,
}: {
  card: Card;
  form: NonNullable<Card['form']>;
  labels: DeckLabels;
  lists: Lists;
  open: boolean;
}) {
  const [state, action, pending] = useActionState<CaseState, FormData>(assign, {});
  const [type, setType] = useState(form.type);
  const [department, setDepartment] = useState(lists.departmentOfType[form.type] ?? '');
  const [severity, setSeverity] = useState(form.severity);
  const [deadlineUrgent, setDeadlineUrgent] = useState(Boolean(form.suggestedDeadlineUrgent));
  const [chosen, setChosen] = useState('');
  const officers = form.officers.filter((o) => o.department === department);
  const officer = officers.some((o) => o.id === chosen) ? chosen : (officers[0]?.id ?? '');
  const normalHours = lists.typeDeadlines[type] ?? null;
  const urgentHours = normalHours === null ? null : Math.max(1, Math.floor(normalHours / 2));
  const typeOptions = open
    ? [{ value: '', label: labels.chooseType }, ...lists.types]
    : [
        { value: '', label: labels.chooseType },
        ...(type ? lists.types.filter((o) => o.value === type) : []),
      ];
  const deptOptions = open
    ? [{ value: '', label: '—' }, ...lists.departments]
    : [
        { value: '', label: '—' },
        ...(department ? lists.departments.filter((o) => o.value === department) : []),
      ];

  return (
    <form action={action} className="space-y-3">
      <Problem state={state} labels={labels} />
      <input type="hidden" name="id" value={card.id} />
      <Select
        name="type"
        label={labels.type}
        options={typeOptions}
        value={type}
        onChange={(v) => {
          setType(v);
          setDepartment(lists.departmentOfType[v] ?? '');
        }}
      />
      <Select name="department" label={labels.department} options={deptOptions} value={department} onChange={setDepartment} />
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
      <label className="flex items-start gap-2 rounded-md border border-slate-200 bg-slate-50 p-2.5 text-sm">
        <input
          type="checkbox"
          name="deadlineUrgent"
          value="1"
          checked={deadlineUrgent}
          onChange={(e) => setDeadlineUrgent(e.target.checked)}
          className="mt-0.5 h-4 w-4"
        />
        <span className="space-y-0.5">
          <span className="block font-medium">{labels.urgentHalfDeadlineLabel}</span>
          {normalHours !== null && urgentHours !== null && (
            <span className="block text-xs text-slate-600">
              {labels.urgentDeadlinePreview.replace('{urgent}', String(urgentHours)).replace('{normal}', String(normalHours))}
            </span>
          )}
          {form.suggestedDeadlineUrgent !== null && (
            <span className="block text-xs text-indigo-800">
              {form.suggestedDeadlineUrgent ? labels.aiSuggestedUrgentDeadline : labels.aiSuggestedNormalDeadline}
            </span>
          )}
        </span>
      </label>
      <button disabled={pending || !officer} className={`${button} w-full disabled:opacity-50`}>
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

function FlagForm({
  id,
  labels,
  reasons,
  reason,
  note,
  onReasonChange,
  onNoteChange,
  formRef,
}: {
  id: string;
  labels: DeckLabels;
  reasons: Option[];
  reason: string;
  note: string;
  onReasonChange: (v: string) => void;
  onNoteChange: (v: string) => void;
  formRef: React.RefObject<HTMLFormElement | null>;
}) {
  const [state, action, pending] = useActionState<CaseState, FormData>(flag, {});
  return (
    <form ref={formRef} action={action} className="space-y-2 border-t border-slate-200 pt-3">
      <Problem state={state} labels={labels} />
      <input type="hidden" name="id" value={id} />
      <label className="block">
        {labels.flagReason}
        <select name="reason" value={reason} onChange={(e) => onReasonChange(e.target.value)} className={field}>
          {reasons.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        {labels.flagNote}
        <input name="note" required maxLength={500} value={note} onChange={(e) => onNoteChange(e.target.value)} className={field} />
      </label>
      <button disabled={pending} className={plainButton}>
        {labels.flagCase}
      </button>
    </form>
  );
}

function ReferEmergencyForm({
  id,
  labels,
  services,
  defaultNote,
}: {
  id: string;
  labels: DeckLabels;
  services: Option[];
  defaultNote: string;
}) {
  const [state, action, pending] = useActionState<CaseState, FormData>(referEmergency, {});
  return (
    <form action={action} className="space-y-2 border-t border-red-200 pt-3">
      <h3 className="text-sm font-semibold text-red-900">{labels.emergencyReferralHeading}</h3>
      <Problem state={state} labels={labels} />
      <input type="hidden" name="id" value={id} />
      <label className="block">
        {labels.emergencyService}
        <select name="service" defaultValue="1916" className={field}>
          {services.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        {labels.emergencyNote}
        <input name="emergencyNote" required maxLength={500} defaultValue={defaultNote} className={field} />
      </label>
      <button disabled={pending} className="min-h-11 rounded-md border border-red-300 bg-red-50 px-4 text-red-900 hover:bg-red-100 disabled:opacity-50">
        {labels.referEmergencyAction}
      </button>
    </form>
  );
}
