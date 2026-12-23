import Link from 'next/link';
import { requireRole } from '@/lib/auth/staff';
import { db } from '@/lib/db';
import { formatTimeLeft } from '@/lib/deadlines';
import { getI18n } from '@/lib/i18n';
import { countFieldCases, FIELD_TABS, listFieldCases, type FieldTab } from '@/lib/inspections';
import { formatPriorityBadge } from '@/lib/priority';
import { PriorityFacts } from '../priority-panel';
import { button } from '../ui';

const TAB_LABELS = {
  pending: 'tabPendingInspection',
  approved: 'tabToComplete',
  submitted: 'tabSubmittedInspection',
  closed: 'tabClosed',
} as const;
const URGENCY_STYLE = { high: 'bg-red-100 text-red-800', medium: 'bg-amber-100 text-amber-800', low: 'bg-slate-100 text-slate-700' };

export default async function FieldOfficer({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; submitted?: string; returned?: string; closed?: string; held?: string }>;
}) {
  const staff = await requireRole('field_officer');
  const { t, name, lang } = await getI18n();
  const params = await searchParams;
  const tab: FieldTab = params.tab && Object.hasOwn(FIELD_TABS, params.tab) ? (params.tab as FieldTab) : 'pending';
  const wards = staff.wards.map((w) => w.code);
  const sql = db();
  const [rows, counts, types, wardRows] = await Promise.all([
    listFieldCases(staff.id, wards, tab),
    countFieldCases(staff.id, wards),
    sql<{ code: string; name: string }[]>`SELECT code, name FROM complaint_types`,
    sql<{ code: string; name: string }[]>`SELECT code, name FROM wards`,
  ]);

  const typeName = new Map(types.map((x) => [x.code, name('complaint_types', x.code, x.name)]));
  const wardName = new Map(wardRows.map((w) => [w.code, name('wards', w.code, w.name)]));
  const time = new Intl.DateTimeFormat(lang === 'mr' ? 'mr-IN-u-nu-latn' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  });

  const factLabels = { repeatSpotCount: t('repeatSpotCount'), duplicateReportsCount: t('duplicateReportsCount') };

  return (
    <>
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t('field_officer')}</h1>
        <p className="text-sm text-slate-600">
          {t('yourWards')}: {staff.wards.map((w) => wardName.get(w.code) ?? w.name).join(', ')}
        </p>
      </div>

      {params.submitted && /^WP-\d{4}-\d+$/.test(params.submitted) && (
        <p role="status" className="mt-4 rounded-lg border border-green-300 bg-green-50 px-4 py-2 text-sm text-green-950">
          {t('inspectionSubmittedBanner')} <strong>{params.submitted}</strong>
        </p>
      )}
      {params.returned && /^WP-\d{4}-\d+$/.test(params.returned) && (
        <p role="status" className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-950">
          {t('caseReturnedBanner')} <strong>{params.returned}</strong>
        </p>
      )}
      {params.closed && /^WP-\d{4}-\d+$/.test(params.closed) && (
        <p role="status" className="mt-4 rounded-lg border border-green-300 bg-green-50 px-4 py-2 text-sm text-green-950">
          {t('caseClosedBanner')} <strong>{params.closed}</strong>
        </p>
      )}
      {params.held && /^WP-\d{4}-\d+$/.test(params.held) && (
        <p role="status" className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-950">
          {t('completionHeldBanner')} <strong>{params.held}</strong>
        </p>
      )}

      <nav className="mt-6 flex flex-wrap gap-2">
        {(Object.keys(FIELD_TABS) as FieldTab[]).map((k) => (
          <Link
            key={k}
            href={`/field-officer?tab=${k}`}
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
            return (
              <li key={r.id}>
                <article id={r.tracking_number} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                  <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:p-6">
                    {r.photos.length > 0 ? (
                      // eslint-disable-next-line @next/next/no-img-element -- private file served after ward & assignment check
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
                        {r.has_draft && tab === 'pending' && (
                          <span className="rounded-full bg-blue-100 px-2.5 py-1 font-medium text-blue-900">{t('draftSaved')}</span>
                        )}
                        {r.ward_return_reason && tab === 'pending' && (
                          <span className="rounded-full bg-amber-100 px-2.5 py-1 font-medium text-amber-950">{t('returnedByWard')}</span>
                        )}
                        {r.completion_proof === 'night_photo' && tab === 'approved' && (
                          <span className="rounded-full bg-indigo-100 px-2.5 py-1 font-medium text-indigo-900">{t('nightPhotoBadge')}</span>
                        )}
                        {r.completion_return_reason && tab === 'approved' && (
                          <span className="rounded-full bg-amber-100 px-2.5 py-1 font-medium text-amber-950">{t('completionReturnedByWard')}</span>
                        )}
                        {tab === 'submitted' && r.status === 'completion_review' && (
                          <span className="rounded-full bg-amber-100 px-2.5 py-1 font-medium text-amber-950">{t('status_completion_review')}</span>
                        )}
                        {tab === 'closed' && (
                          <span className="rounded-full bg-green-100 px-2.5 py-1 font-medium text-green-900">{t('status_closed')}</span>
                        )}
                      </div>
                      <h2 className="text-lg font-bold tracking-tight text-slate-900">{typeName.get(r.type) ?? r.type}</h2>
                      {r.ward_return_reason && tab === 'pending' && (
                        <p className="text-sm text-amber-900">
                          {t('wardReturnReason')}: {r.ward_return_reason}
                        </p>
                      )}
                      {r.completion_return_reason && tab === 'approved' && (
                        <p className="text-sm text-amber-900">
                          {t('wardReturnReason')}: {r.completion_return_reason}
                        </p>
                      )}
                      <p className="text-sm text-slate-600">
                        {r.tracking_number} · {wardName.get(r.ward) ?? r.ward} · {t('severity')}: {t(r.severity)}
                      </p>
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
                      {r.submitted_at && tab === 'submitted' && (
                        <p className="text-sm text-slate-600">
                          {t('submittedAt')}: {time.format(r.submitted_at)}
                        </p>
                      )}
                      {r.approved_at && tab === 'approved' && (
                        <p className="text-sm text-slate-600">
                          {t('approvedAt')}: {time.format(r.approved_at)}
                        </p>
                      )}
                      {r.closed_at && tab === 'closed' && (
                        <p className="text-sm text-slate-600">
                          {t('closedAt')}: {time.format(r.closed_at)}
                        </p>
                      )}
                      {r.description && <p className="line-clamp-2 text-sm text-slate-800">{r.description}</p>}
                    </div>
                    <Link href={`/field-officer/${r.id}`} prefetch={false} className={`${button} inline-flex shrink-0 items-center justify-center`}>
                      {tab === 'pending' ? t('inspectCase') : tab === 'approved' ? t('completeCase') : t('viewCase')}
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
