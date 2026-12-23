import Link from 'next/link';
import { requireRole } from '@/lib/auth/staff';
import { db } from '@/lib/db';
import { formatTimeLeft } from '@/lib/deadlines';
import { getI18n } from '@/lib/i18n';
import { formatPriorityBadge } from '@/lib/priority';
import { countWardCases, listWardCases, WARD_TABS, type WardTab } from '@/lib/ward';
import { PriorityFacts } from '../priority-panel';
import { button } from '../ui';
import { WardNav } from './ward-nav';

const TAB_LABELS = {
  review: 'tabToReview',
  completions: 'tabCompletionReview',
  flagged: 'tabFlagged',
  decided: 'tabDecided',
} as const;
const URGENCY_STYLE = { high: 'bg-red-100 text-red-800', medium: 'bg-amber-100 text-amber-800', low: 'bg-slate-100 text-slate-700' };
const DECISION_STYLE = {
  approved: 'bg-green-100 text-green-800',
  returned: 'bg-amber-100 text-amber-900',
  rejected: 'bg-red-100 text-red-800',
  flag_closed: 'bg-slate-200 text-slate-800',
  flag_returned: 'bg-amber-100 text-amber-900',
} as const;

export default async function WardOfficer({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    approved?: string;
    returned?: string;
    rejected?: string;
    closed?: string;
    routed?: string;
    accepted?: string;
    compReturned?: string;
  }>;
}) {
  const staff = await requireRole('ward_officer');
  const { t, name, lang } = await getI18n();
  const params = await searchParams;
  const tab: WardTab = params.tab && Object.hasOwn(WARD_TABS, params.tab) ? (params.tab as WardTab) : 'review';
  const wards = staff.wards.map((w) => w.code);
  const sql = db();
  const [rows, counts, types, departments, wardRows] = await Promise.all([
    listWardCases(wards, tab),
    countWardCases(wards),
    sql<{ code: string; name: string }[]>`SELECT code, name FROM complaint_types`,
    sql<{ code: string; name: string }[]>`SELECT code, name FROM departments`,
    sql<{ code: string; name: string }[]>`SELECT code, name FROM wards`,
  ]);

  const typeName = new Map(types.map((x) => [x.code, name('complaint_types', x.code, x.name)]));
  const deptName = new Map(departments.map((d) => [d.code, name('departments', d.code, d.name)]));
  const wardName = new Map(wardRows.map((w) => [w.code, name('wards', w.code, w.name)]));
  const time = new Intl.DateTimeFormat(lang === 'mr' ? 'mr-IN-u-nu-latn' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  });

  const factLabels = { repeatSpotCount: t('repeatSpotCount'), duplicateReportsCount: t('duplicateReportsCount') };

  const banners = [
    { key: params.approved, text: t('caseApprovedBanner'), cls: 'border-green-300 bg-green-50' },
    { key: params.returned, text: t('wardReturnedBanner'), cls: 'border-amber-300 bg-amber-50' },
    { key: params.rejected, text: t('caseRejectedBanner'), cls: 'border-red-300 bg-red-50' },
    { key: params.closed, text: t('flagClosedBanner'), cls: 'border-slate-300 bg-slate-100' },
    { key: params.routed, text: t('flagReturnedBanner'), cls: 'border-amber-300 bg-amber-50' },
    { key: params.accepted, text: t('completionAcceptedBanner'), cls: 'border-green-300 bg-green-50' },
    { key: params.compReturned, text: t('completionReturnedBanner'), cls: 'border-amber-300 bg-amber-50' },
  ].filter((b) => b.key && /^WP-\d{4}-\d+$/.test(b.key));

  return (
    <>
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t('ward_officer')}</h1>
        <p className="text-sm text-slate-600">
          {t('yourWards')}: {staff.wards.map((w) => wardName.get(w.code) ?? w.name).join(', ')}
        </p>
      </div>

      <WardNav
        active="cases"
        ariaLabel={t('wardNavAriaLabel')}
        labels={{ cases: t('wardNavCases'), spots: t('wardNavSpots'), ask: t('wardNavAsk') }}
      />

      {banners.map((b) => (
        <p key={`${b.text}-${b.key}`} role="status" className={`mt-4 rounded-lg border px-4 py-2 text-sm ${b.cls}`}>
          {b.text} <strong>{b.key}</strong>
        </p>
      ))}

      <nav className="mt-6 flex flex-wrap gap-2">
        {(Object.keys(WARD_TABS) as WardTab[]).map((k) => (
          <Link
            key={k}
            href={`/ward-officer?tab=${k}`}
            prefetch={false}
            aria-current={k === tab ? 'page' : undefined}
            className="inline-flex min-h-10 items-center rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition hover:bg-slate-50 aria-[current=page]:border-slate-900 aria-[current=page]:bg-slate-900 aria-[current=page]:text-white"
          >
            {t(TAB_LABELS[k])} ({counts[k]})
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <p className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">{t('noCases')}</p>
      ) : (
        <ol className="mt-6 space-y-4">
          {rows.map((r) => {
            const u = formatPriorityBadge(r, t as never);
            const timeLeft = r.status !== 'rejected' && r.status !== 'closed' ? formatTimeLeft(r.time_left_seconds, r.overdue, t as never) : null;
            const title = r.type
              ? (typeName.get(r.type) ?? r.type)
              : r.suggested_type
                ? `${t('suggested')}: ${typeName.get(r.suggested_type) ?? r.suggested_type}`
                : t('typeNotKnown');
            return (
              <li key={r.id}>
                <article id={r.tracking_number} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                  <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:p-6">
                    {r.photos.length > 0 ? (
                      // eslint-disable-next-line @next/next/no-img-element -- private file served after ward check
                      <img
                        src={`/photos/${r.photos[0]}`}
                        alt={t('photo')}
                        loading="lazy"
                        className="h-28 w-full shrink-0 rounded-lg bg-slate-100 object-cover sm:w-28"
                      />
                    ) : (
                      <p className="flex h-28 w-full shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xs font-medium text-slate-600 sm:w-28">
                        {t('noPhoto')}
                      </p>
                    )}
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {r.overdue && (
                          <span className="rounded-full bg-red-600 px-2.5 py-1 font-semibold text-white">{t('overdue')}</span>
                        )}
                        <span className={`rounded-full px-2.5 py-1 font-medium ${URGENCY_STYLE[u.level ?? 'low']}`}>{u.label}</span>
                        {r.flag_reason && tab === 'flagged' && (
                          <span className="rounded-full bg-amber-100 px-2.5 py-1 font-medium text-amber-950">
                            {t('flagReason')}: {t(r.flag_reason)}
                          </span>
                        )}
                        {tab === 'completions' && r.completion_ai_improvement && (
                          <span className="rounded-full bg-amber-100 px-2.5 py-1 font-medium text-amber-950">
                            {t('aiImprovementLabel')}: {t(`aiVerdict_${r.completion_ai_improvement}` as never)}
                          </span>
                        )}
                        {tab === 'completions' && r.completion_has_ai14_flags && (
                          <span className="rounded-full bg-red-100 px-2.5 py-1 font-medium text-red-900">{t('photoAuthenticityFlaggedBadge')}</span>
                        )}
                        {r.decision && tab === 'decided' && (
                          <span className={`rounded-full px-2.5 py-1 font-medium ${DECISION_STYLE[r.decision]}`}>
                            {t(`decision_${r.decision}`)}
                          </span>
                        )}
                        {tab === 'decided' && r.status === 'closed' && r.has_completion && (
                          <span className="rounded-full bg-green-100 px-2.5 py-1 font-medium text-green-900">{t('status_closed')}</span>
                        )}
                      </div>
                      <h2 className="text-lg font-bold tracking-tight text-slate-900">{title}</h2>
                      <p className="text-sm text-slate-600">
                        {r.tracking_number} · {wardName.get(r.ward) ?? r.ward}
                        {r.department ? ` · ${deptName.get(r.department) ?? r.department}` : ''}
                        {r.severity ? ` · ${t('severity')}: ${t(r.severity)}` : ''}
                      </p>
                      {r.officer && (
                        <p className="text-sm text-slate-600">
                          {t('fieldOfficer')}: {r.officer}
                        </p>
                      )}
                      {r.flag_note && tab === 'flagged' && <p className="text-sm text-amber-900">{r.flag_note}</p>}
                      {r.deadline_at && r.status !== 'rejected' && r.status !== 'closed' && (
                        <p className={`text-sm ${r.overdue ? 'font-semibold text-red-700' : 'text-slate-600'}`}>
                          {[timeLeft, `${t('deadline')}: ${time.format(r.deadline_at)}`].filter(Boolean).join(' · ')}
                        </p>
                      )}
                      <PriorityFacts
                        repeatCount={r.repeat_count}
                        duplicateCount={r.duplicate_count}
                        overrideReason={r.priority_override_reason}
                        labels={factLabels}
                      />
                      {r.submitted_at && tab === 'review' && (
                        <p className="text-sm text-slate-600">
                          {t('submittedAt')}: {time.format(r.submitted_at)}
                        </p>
                      )}
                      {r.completion_submitted_at && tab === 'completions' && (
                        <p className="text-sm text-slate-600">
                          {t('submittedAt')}: {time.format(r.completion_submitted_at)}
                        </p>
                      )}
                      {r.decided_at && tab === 'decided' && (
                        <p className="text-sm text-slate-600">
                          {t('decidedAt')}: {time.format(r.decided_at)}
                        </p>
                      )}
                      {r.closed_at && tab === 'decided' && (
                        <p className="text-sm text-slate-600">
                          {t('closedAt')}: {time.format(r.closed_at)}
                        </p>
                      )}
                      {r.description && <p className="line-clamp-2 text-sm">{r.description}</p>}
                    </div>
                    <Link href={`/ward-officer/${r.id}`} prefetch={false} className={`${button} flex shrink-0 items-center justify-center`}>
                      {tab === 'decided' ? t('viewCase') : t('reviewCase')}
                    </Link>
                  </div>
                </article>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}
