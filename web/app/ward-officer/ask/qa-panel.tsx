'use client';

import { useActionState, useState } from 'react';
import type { QaPreset } from '@/lib/qa';
import { button, errorBox, field, plainButton } from '../../ui';
import { askQuestion, type QaFormState } from '../actions';

export type QaPanelLabels = Record<
  | 'qaHeading'
  | 'qaIntro'
  | 'qaSecurityNotice'
  | 'qaOfflineBanner'
  | 'qaQuestionLabel'
  | 'qaQuestionPlaceholder'
  | 'qaAskAction'
  | 'qaAsking'
  | 'qaPresetsHeading'
  | 'qaPresetPendingSummary'
  | 'qaPresetPendingDept'
  | 'qaPresetOverdue'
  | 'qaPresetPendingType'
  | 'qaAnswerHeading'
  | 'qaCountedHeading'
  | 'qaExecutedSql'
  | 'qaRowCountLabel'
  | 'qaNoRows'
  | 'qaEmptyQuestion'
  | 'qaSqlRejected'
  | 'qaDbError'
  | 'qaOffNotice'
  | 'qaFailedNotice'
  | 'aiModelLabel',
  string
>;

const PRESET_LABEL_MAP: Record<QaPreset, keyof QaPanelLabels> = {
  pending_summary: 'qaPresetPendingSummary',
  pending_by_department: 'qaPresetPendingDept',
  overdue_cases: 'qaPresetOverdue',
  pending_by_type: 'qaPresetPendingType',
};

export function QaPanel({
  aiEnabled,
  labels,
}: {
  aiEnabled: boolean;
  labels: QaPanelLabels;
}) {
  const [state, action, pending] = useActionState<QaFormState, FormData>(askQuestion, {});
  const [questionText, setQuestionText] = useState('');
  const result = state.result;

  return (
    <section className="mx-auto mt-6 max-w-4xl space-y-6">
      <div className="space-y-2">
        <h2 className="text-xl font-bold tracking-tight text-slate-900">{labels.qaHeading}</h2>
        <p className="text-sm text-slate-600">{labels.qaIntro}</p>
        <p className="rounded-lg bg-slate-100 px-4 py-2 text-xs text-slate-700">
          {labels.qaSecurityNotice}
        </p>
      </div>

      {!aiEnabled && (
        <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-950">
          {labels.qaOfflineBanner}
        </p>
      )}

      <form action={action} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <label className="block text-sm font-medium text-slate-800">
          {labels.qaQuestionLabel}
          <textarea
            name="question"
            rows={2}
            maxLength={500}
            value={questionText}
            onChange={(e) => setQuestionText(e.target.value)}
            placeholder={labels.qaQuestionPlaceholder}
            className={`${field} py-2 text-sm`}
          />
        </label>
        <button type="submit" disabled={pending} className={button}>
          {pending ? labels.qaAsking : labels.qaAskAction}
        </button>
      </form>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <p className="text-sm font-semibold text-slate-900">{labels.qaPresetsHeading}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {(Object.keys(PRESET_LABEL_MAP) as QaPreset[]).map((preset) => (
            <form key={preset} action={action}>
              <input type="hidden" name="preset" value={preset} />
              <button type="submit" disabled={pending} className={plainButton}>
                {labels[PRESET_LABEL_MAP[preset]]}
              </button>
            </form>
          ))}
        </div>
      </div>

      {result && (
        <div className="space-y-4">
          {result.errorKey && (
            <p role="alert" className={errorBox}>
              {labels[result.errorKey]}
            </p>
          )}

          {result.answer && (
            <article role="status" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-lg font-bold">{labels.qaAnswerHeading}</h3>
                {result.model && (
                  <span className="text-xs text-slate-500">
                    {labels.aiModelLabel.replace('{model}', result.model)}
                  </span>
                )}
              </div>
              <p className="mt-2 whitespace-pre-wrap text-base leading-relaxed">{result.answer}</p>
            </article>
          )}

          {result.sql && (
            <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold">{labels.qaCountedHeading}</h3>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                  {labels.qaRowCountLabel.replace('{n}', String(result.rowCount))}
                </span>
              </div>

              <div className="mt-2">
                <p className="text-xs font-medium text-slate-600">{labels.qaExecutedSql}</p>
                <pre className="mt-1 overflow-x-auto rounded-md bg-slate-900 p-3 text-xs text-slate-100">
                  <code>{result.sql}</code>
                </pre>
              </div>

              {result.rows.length === 0 ? (
                <p className="mt-3 text-sm text-slate-600">{labels.qaNoRows}</p>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="min-w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50">
                        {result.columns.map((col) => (
                          <th key={col} className="px-3 py-2 font-semibold text-slate-700">
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {result.rows.map((row, idx) => (
                        <tr key={idx}>
                          {result.columns.map((col) => (
                            <td key={col} className="px-3 py-2 align-top text-slate-800">
                              {row[col] === null ? '—' : String(row[col])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </article>
          )}
        </div>
      )}
    </section>
  );
}
