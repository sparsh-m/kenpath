import Link from 'next/link';
import { requireRole } from '@/lib/auth/staff';
import { db } from '@/lib/db';
import { getI18n } from '@/lib/i18n';
import { listRepeatSpots, SPOT_WINDOWS, type SpotWindow } from '@/lib/spots';
import { button } from '../../ui';
import { WardNav } from '../ward-nav';
import { SpotsMap } from './spots-map';

const WINDOW_LABELS: Record<SpotWindow, 'spotsWindow30d' | 'spotsWindow90d' | 'spotsWindowAll'> = {
  '30d': 'spotsWindow30d',
  '90d': 'spotsWindow90d',
  all: 'spotsWindowAll',
};

export default async function WardSpotsPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}) {
  const staff = await requireRole('ward_officer');
  const { t, name, lang } = await getI18n();
  const params = await searchParams;
  const win: SpotWindow =
    params.window && (SPOT_WINDOWS as readonly string[]).includes(params.window)
      ? (params.window as SpotWindow)
      : '90d';

  const wards = staff.wards.map((w) => w.code);
  const sql = db();
  const [spotList, types, departments, wardRows] = await Promise.all([
    listRepeatSpots(wards, win),
    sql<{ code: string; name: string }[]>`SELECT code, name FROM complaint_types`,
    sql<{ code: string; name: string }[]>`SELECT code, name FROM departments`,
    sql<{ code: string; name: string }[]>`SELECT code, name FROM wards`,
  ]);

  const { spots, totalSpots, activeSpots, totalComplaintsInSpots } = spotList;
  const typeName = new Map(types.map((x) => [x.code, name('complaint_types', x.code, x.name)]));
  const deptName = new Map(departments.map((d) => [d.code, name('departments', d.code, d.name)]));
  const wardName = new Map(wardRows.map((w) => [w.code, name('wards', w.code, w.name)]));
  const time = new Intl.DateTimeFormat(lang === 'mr' ? 'mr-IN-u-nu-latn' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  });

  const mapPins = spots.map((s) => {
    const title = s.dominant_type
      ? (typeName.get(s.dominant_type) ?? s.dominant_type)
      : s.dominant_suggested_type
        ? `${t('suggested')}: ${typeName.get(s.dominant_suggested_type) ?? s.dominant_suggested_type}`
        : t('typeNotKnown');
    return {
      id: s.spot_id,
      lng: s.centroid_lng,
      lat: s.centroid_lat,
      title,
      count: s.total_count,
      activeCount: s.active_count,
    };
  });

  return (
    <>
      <h1 className="text-2xl font-bold">{t('ward_officer')}</h1>
      <p className="text-sm text-slate-600">
        {t('yourWards')}: {staff.wards.map((w) => wardName.get(w.code) ?? w.name).join(', ')}
      </p>

      <WardNav
        active="spots"
        ariaLabel={t('wardNavAriaLabel')}
        labels={{ cases: t('wardNavCases'), spots: t('wardNavSpots'), ask: t('wardNavAsk') }}
      />

      <section className="mt-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold">{t('spotsHeading')}</h2>
            <p className="text-sm text-slate-600">{t('spotsIntro')}</p>
          </div>
          <nav aria-label={t('spotsWindowLabel')} className="flex flex-wrap gap-2">
            {SPOT_WINDOWS.map((w) => (
              <Link
                key={w}
                href={`/ward-officer/spots?window=${w}`}
                prefetch={false}
                aria-current={w === win ? 'page' : undefined}
                className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-sm aria-[current=page]:border-slate-900 aria-[current=page]:bg-slate-900 aria-[current=page]:text-white"
              >
                {t(WINDOW_LABELS[w])}
              </Link>
            ))}
          </nav>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <p className="text-xs text-slate-600">{t('spotsTotalCount')}</p>
            <p className="text-2xl font-bold">{totalSpots}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <p className="text-xs text-slate-600">{t('spotsActiveCount')}</p>
            <p className="text-2xl font-bold">{activeSpots}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <p className="text-xs text-slate-600">{t('spotsCasesCount')}</p>
            <p className="text-2xl font-bold">{totalComplaintsInSpots}</p>
          </div>
        </div>

        {totalSpots > spots.length && (
          <p className="text-sm text-slate-600">
            {t('spotsShowingTop', { shown: spots.length, total: totalSpots })}
          </p>
        )}

        {spots.length > 0 && <SpotsMap spots={mapPins} failed={t('mapFailed')} />}

        {spots.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-white p-4 text-slate-600">{t('spotsEmpty')}</p>
        ) : (
          <ol className="space-y-4">
            {spots.map((spot) => {
              const title = spot.dominant_type
                ? (typeName.get(spot.dominant_type) ?? spot.dominant_type)
                : spot.dominant_suggested_type
                  ? `${t('suggested')}: ${typeName.get(spot.dominant_suggested_type) ?? spot.dominant_suggested_type}`
                  : t('typeNotKnown');
              return (
                <li key={spot.spot_id}>
                  <article
                    id={spot.spot_id}
                    className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="rounded-full bg-slate-900 px-2.5 py-0.5 font-semibold text-white">
                            {t('spotsComplaintBadge', { n: spot.total_count })}
                          </span>
                          {spot.active_count > 0 && (
                            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-medium text-amber-900">
                              {t('spotsOpenBadge', { n: spot.active_count })}
                            </span>
                          )}
                          {spot.overdue_count > 0 && (
                            <span className="rounded-full bg-red-600 px-2.5 py-0.5 font-semibold text-white">
                              {t('spotsOverdueBadge', { n: spot.overdue_count })}
                            </span>
                          )}
                          {spot.match_methods.includes('vector_spatial') && (
                            <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-blue-900">
                              {spot.max_similarity !== null
                                ? `${t('spotsSemanticCluster')} (${Math.round(spot.max_similarity * 100)}%)`
                                : t('spotsSemanticCluster')}
                            </span>
                          )}
                          {spot.match_methods.includes('spatial_type') && (
                            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-700">
                              {t('spotsSpatialCluster')}
                            </span>
                          )}
                        </div>
                        <h3 className="text-lg font-bold">{title}</h3>
                        <p className="text-sm text-slate-600">
                          {wardName.get(spot.ward) ?? spot.ward}
                          {spot.dominant_department
                            ? ` · ${deptName.get(spot.dominant_department) ?? spot.dominant_department}`
                            : ''}
                          {` · ${t('spotsRadiusMetres', { n: spot.radius_m })}`}
                        </p>
                        <p className="text-xs text-slate-500">
                          {t('spotsTimeSpan', {
                            from: time.format(spot.first_seen),
                            to: time.format(spot.last_seen),
                          })}
                        </p>
                      </div>
                    </div>

                    <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-slate-50">
                      {spot.cases.map((c) => (
                        <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                          <div className="min-w-0 flex-1">
                            <p className="font-medium">
                              <Link href={`/ward-officer/${c.id}`} prefetch={false} className="underline">
                                {c.tracking_number}
                              </Link>{' '}
                              <span className="ml-1 rounded-full bg-white px-2 py-0.5 text-xs text-slate-700 ring-1 ring-slate-200">
                                {t(`status_${c.status}` as never)}
                              </span>
                              {c.overdue && (
                                <span className="ml-1 rounded-full bg-red-600 px-2 py-0.5 text-xs text-white">
                                  {t('overdue')}
                                </span>
                              )}
                            </p>
                            {c.description && <p className="line-clamp-1 text-xs text-slate-600">{c.description}</p>}
                            <p className="text-xs text-slate-500">{time.format(c.created_at)}</p>
                          </div>
                          <Link
                            href={`/ward-officer/${c.id}`}
                            prefetch={false}
                            className={`${button} flex items-center text-sm`}
                          >
                            {t('viewCase')}
                          </Link>
                        </li>
                      ))}
                    </ul>
                    {spot.total_count > spot.cases.length && (
                      <p className="mt-2 text-xs text-slate-600">
                        {t('spotsCasesShowingTop', { shown: spot.cases.length, total: spot.total_count })}
                      </p>
                    )}
                  </article>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </>
  );
}
