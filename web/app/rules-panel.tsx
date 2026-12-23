'use client';

import { useActionState } from 'react';
import type { CatalogueRuleOption, ComplaintRuleItem, RuleFormState } from '@/lib/rules';
import { errorBox, field, plainButton } from './ui';

export type RulesPanelLabels = Record<
  | 'rulesHeading'
  | 'rulesGuiltDisclaimer'
  | 'ruleUncheckedWarning'
  | 'ruleSectionLabel'
  | 'rulePageLabel'
  | 'ruleSuggestedBadge'
  | 'ruleAcceptedBadge'
  | 'ruleSourceAi'
  | 'ruleSourceManual'
  | 'ruleKind_prohibition'
  | 'ruleKind_duty'
  | 'ruleKind_power'
  | 'ruleAcceptAction'
  | 'ruleRemoveAction'
  | 'ruleAttachHeading'
  | 'ruleAttachSelect'
  | 'ruleAttachAction'
  | 'ruleRelevantTag'
  | 'rulesPendingNotice'
  | 'rulesFailedNotice'
  | 'rulesOffNotice'
  | 'rulesNoneNotice'
  | 'ruleSaved_accepted'
  | 'ruleSaved_removed'
  | 'ruleSaved_attached'
  | 'caseInvalid'
  | 'ruleInvalid',
  string
>;

const KIND_STYLE: Record<ComplaintRuleItem['kind'], string> = {
  prohibition: 'bg-red-100 text-red-900',
  duty: 'bg-blue-100 text-blue-900',
  power: 'bg-purple-100 text-purple-900',
};

export function RulesPanel({
  caseId,
  rules,
  catalogue,
  effectiveType,
  ruleMatchStatus,
  canEdit,
  action,
  labels,
}: {
  caseId: string;
  rules: ComplaintRuleItem[];
  catalogue: CatalogueRuleOption[];
  effectiveType: string | null;
  ruleMatchStatus: string;
  canEdit: boolean;
  action: (prev: RuleFormState, formData: FormData) => Promise<RuleFormState>;
  labels: RulesPanelLabels;
}) {
  const [state, formAction, pending] = useActionState<RuleFormState, FormData>(action, {});

  const activeKeys = new Set(rules.map((r) => r.rule_key));
  const available = catalogue
    .filter((opt) => !activeKeys.has(opt.key))
    .sort((a, b) => {
      const aRel = effectiveType ? a.mapped_types.includes(effectiveType) : false;
      const bRel = effectiveType ? b.mapped_types.includes(effectiveType) : false;
      if (aRel !== bRel) return aRel ? -1 : 1;
      return a.document_title.localeCompare(b.document_title) || a.section.localeCompare(b.section);
    });

  return (
    <section className="space-y-3 border-t border-slate-200 pt-3">
      <h3 className="text-sm font-semibold text-slate-900">{labels.rulesHeading}</h3>
      <p className="rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-700">
        {labels.rulesGuiltDisclaimer}
      </p>

      {state.error && (
        <p role="alert" className={errorBox}>
          {labels[state.error]}
        </p>
      )}
      {state.saved && (
        <p role="status" className="rounded-md border border-green-300 bg-green-50 px-3 py-1.5 text-sm text-green-900">
          {labels[`ruleSaved_${state.saved}`]}
        </p>
      )}

      {rules.length === 0 ? (
        <p className="text-sm text-slate-600">
          {ruleMatchStatus === 'pending'
            ? labels.rulesPendingNotice
            : ruleMatchStatus === 'failed'
              ? labels.rulesFailedNotice
              : ruleMatchStatus === 'off'
                ? labels.rulesOffNotice
                : labels.rulesNoneNotice}
        </p>
      ) : (
        <ul className="space-y-3">
          {rules.map((r) => {
            const confPct = r.confidence === null ? null : Math.round(r.confidence * 100);
            const statusText =
              r.status === 'suggested'
                ? `${labels.ruleSuggestedBadge}${confPct === null ? '' : ` (${confPct}%)`}`
                : `${labels.ruleAcceptedBadge} · ${r.source === 'ai' ? labels.ruleSourceAi : labels.ruleSourceManual}`;
            return (
              <li key={r.rule_key} className="space-y-2 rounded-lg border border-slate-200 bg-white p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className={`rounded-full px-2 py-0.5 font-semibold ${KIND_STYLE[r.kind]}`}>
                    {labels[`ruleKind_${r.kind}`]}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-medium ${
                      r.status === 'accepted' ? 'bg-green-100 text-green-900' : 'bg-indigo-100 text-indigo-900'
                    }`}
                  >
                    {statusText}
                  </span>
                  <span className="text-slate-500">{r.rule_key}</span>
                </div>

                <p className="font-semibold text-slate-900">
                  {`${r.document_title} · ${labels.ruleSectionLabel} ${r.section} (${labels.rulePageLabel} ${r.pdf_page})`}
                </p>
                <p className="text-slate-700">{r.summary}</p>
                <blockquote className="whitespace-pre-line rounded border border-slate-200 bg-slate-50 p-2.5 text-xs leading-relaxed text-slate-800">
                  {r.text}
                </blockquote>
                {r.note && <p className="text-xs text-slate-600">{r.note}</p>}

                {!r.checked && (
                  <p className="rounded border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-950">
                    {labels.ruleUncheckedWarning}
                  </p>
                )}

                {canEdit && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {r.status === 'suggested' && (
                      <form action={formAction}>
                        <input type="hidden" name="id" value={caseId} />
                        <input type="hidden" name="ruleKey" value={r.rule_key} />
                        <input type="hidden" name="intent" value="accept" />
                        <button
                          disabled={pending}
                          className="min-h-9 rounded-md bg-green-700 px-3 text-xs font-semibold text-white hover:bg-green-800 disabled:opacity-50"
                        >
                          {labels.ruleAcceptAction}
                        </button>
                      </form>
                    )}
                    <form action={formAction}>
                      <input type="hidden" name="id" value={caseId} />
                      <input type="hidden" name="ruleKey" value={r.rule_key} />
                      <input type="hidden" name="intent" value="remove" />
                      <button
                        disabled={pending}
                        className="min-h-9 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                      >
                        {labels.ruleRemoveAction}
                      </button>
                    </form>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {canEdit && available.length > 0 && (
        <form action={formAction} className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <input type="hidden" name="id" value={caseId} />
          <input type="hidden" name="intent" value="attach" />
          <label className="block text-sm font-medium text-slate-800">
            {labels.ruleAttachHeading}
            <select name="ruleKey" defaultValue="" required className={field}>
              <option value="">{labels.ruleAttachSelect}</option>
              {available.map((opt) => {
                const isRel = effectiveType ? opt.mapped_types.includes(effectiveType) : false;
                const shortSummary = opt.summary.length > 68 ? `${opt.summary.slice(0, 67)}…` : opt.summary;
                return (
                  <option key={opt.key} value={opt.key}>
                    {`${isRel ? `[${labels.ruleRelevantTag}] ` : ''}${opt.document_title} · § ${opt.section} — ${shortSummary}`}
                  </option>
                );
              })}
            </select>
          </label>
          <button disabled={pending} className={plainButton}>
            {labels.ruleAttachAction}
          </button>
        </form>
      )}
    </section>
  );
}
