import Link from 'next/link';
import { db } from '@/lib/db';
import { getI18n } from '@/lib/i18n';
import { SolvedHistogram, type TrackerCategory, type TrackerWeek } from './solved-histogram';

type Category = { code: string; name: string };

export default async function Home() {
  const { lang, t, name } = await getI18n();
  const sql = db();
  const [categories, [{ wards, serviceCount, solved }], weeklyRows] = await Promise.all([
    sql<Category[]>`SELECT code, name FROM categories ORDER BY code`,
    sql<{ wards: number; serviceCount: number; solved: number }[]>`
      SELECT (SELECT count(*)::int FROM wards) AS wards,
             (SELECT count(*)::int FROM complaint_types) AS "serviceCount",
             (SELECT count(*)::int FROM complaints WHERE status = 'closed') AS solved`,
    sql<{ week_key: string; week_start: Date; is_current: boolean; category: string | null; count: number }[]>`
      WITH weeks AS (
        SELECT generate_series(
          date_trunc('week', now()) - interval '51 weeks',
          date_trunc('week', now()),
          interval '1 week'
        ) AS week_start
      ),
      counts AS (
        SELECT date_trunc('week', COALESCE(c.closed_at, c.created_at)) AS week_start,
               t.category::text AS category,
               count(*)::int AS count
          FROM complaints c
          JOIN complaint_types t ON t.code = c.type
         WHERE c.status = 'closed'
           AND COALESCE(c.closed_at, c.created_at) >= date_trunc('week', now()) - interval '51 weeks'
         GROUP BY 1, 2
      )
      SELECT to_char(w.week_start, 'IYYY-IW') AS week_key,
             w.week_start,
             (w.week_start = date_trunc('week', now())) AS is_current,
             cnt.category,
             COALESCE(cnt.count, 0)::int AS count
        FROM weeks w
        LEFT JOIN counts cnt ON cnt.week_start = w.week_start
       ORDER BY w.week_start, cnt.category`,
  ]);

  const catNameByCode = new Map(categories.map((c) => [c.code, name('categories', c.code, c.name)]));
  const locale = lang === 'mr' ? 'mr-IN' : 'en-IN';
  const numFmt = new Intl.NumberFormat(locale);
  const shortMonthFmt = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' });
  const shortDayFmt = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const fullDayFmt = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

  const weekMap = new Map<string, TrackerWeek>();
  const usedCatTotals = new Map<string, number>();

  for (const row of weeklyRows) {
    let w = weekMap.get(row.week_key);
    if (!w) {
      const start = new Date(row.week_start);
      const end = new Date(start.getTime() + 6 * 24 * 60 * 60 * 1000);
      w = {
        key: row.week_key,
        monthLabel: shortMonthFmt.format(start),
        axisLabel: shortDayFmt.format(start),
        rangeLabel: `${shortDayFmt.format(start)} – ${fullDayFmt.format(end)}`,
        isCurrent: row.is_current,
        total: 0,
        counts: {},
      };
      weekMap.set(row.week_key, w);
    }
    if (row.category && row.count > 0) {
      w.counts[row.category] = (w.counts[row.category] ?? 0) + row.count;
      w.total += row.count;
      usedCatTotals.set(row.category, (usedCatTotals.get(row.category) ?? 0) + row.count);
    }
  }

  const trackerWeeks = Array.from(weekMap.values());
  const trackerCategories: TrackerCategory[] = Array.from(usedCatTotals.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([code]) => ({ code, label: catNameByCode.get(code) ?? code }));

  return (
    <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
      {/* Hero — top on mobile (order-1), right column on desktop (lg:order-2) */}
      <section className="relative order-1 flex min-w-0 flex-col justify-between overflow-hidden rounded-3xl bg-slate-900 p-6 text-white shadow-sm sm:p-8 lg:order-2 lg:col-span-5">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-amber-400/15 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-24 -left-16 h-56 w-56 rounded-full bg-sky-400/15 blur-3xl"
        />

        <div className="relative">
          <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-slate-100">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            {t('heroBadge')}
          </span>

          <h1 className="mt-4 text-2xl font-bold leading-tight tracking-tight sm:text-3xl">
            {t('heroTitle')}
          </h1>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-300 sm:text-base">{t('heroSubtitle')}</p>

          <div className="mt-6">
            <Link
              href="/report"
              prefetch={false}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-white px-6 text-sm font-semibold text-slate-900 shadow-sm transition hover:bg-slate-100 sm:w-auto sm:text-base"
            >
              {t('reportProblem')}
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14m-6-6 6 6-6 6" />
              </svg>
            </Link>
          </div>
        </div>

        <dl className="relative mt-8 grid grid-cols-2 gap-6 border-t border-white/10 pt-6 sm:grid-cols-4 lg:mt-12 lg:grid-cols-2">
          <div>
            <dt className="text-xs font-medium text-slate-300">{t('statSolved')}</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums text-emerald-400">{numFmt.format(solved)}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-300">{t('statWards')}</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums text-white">{numFmt.format(wards)}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-300">{t('statCategories')}</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums text-white">{numFmt.format(categories.length)}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-300">{t('statServices')}</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums text-white">{numFmt.format(serviceCount)}</dd>
          </div>
        </dl>
      </section>

      {/* OpenRouter-style weekly stacked tracker — below on mobile (order-2), left column on desktop (lg:order-1) */}
      <div className="order-2 min-w-0 lg:order-1 lg:col-span-7">
        <SolvedHistogram
          weeks={trackerWeeks}
          categories={trackerCategories}
          totalSolved={solved}
          locale={locale}
          heading={t('histogramHeading')}
          subtitle={t('histogramSubtitle')}
          totalLabel={t('histogramTotalLabel')}
          linearLabel={t('scaleLinear')}
          logLabel={t('scaleLog')}
          inProgressLabel={t('inProgressWeek')}
          emptyLabel={t('histogramEmpty')}
        />
      </div>
    </div>
  );
}
