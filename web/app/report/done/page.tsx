import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCitizen } from '@/lib/auth/citizen';
import { db } from '@/lib/db';
import { getI18n } from '@/lib/i18n';

export default async function Done({ searchParams }: { searchParams: Promise<{ n?: string }> }) {
  const citizen = await getCitizen();
  const { n } = await searchParams;
  if (!citizen || !n) redirect('/report');
  // Only the citizen who filed it sees it here.
  const [complaint] = await db()<{ tracking_number: string; ward: string; ward_name: string }[]>`
    SELECT c.tracking_number, c.ward, w.name AS ward_name FROM complaints c JOIN wards w ON w.code = c.ward
     WHERE c.tracking_number = ${n} AND c.citizen_id = ${citizen.id}`;
  if (!complaint) redirect('/report');
  const { t, name } = await getI18n();

  return (
    <div className="mx-auto max-w-md py-4 sm:py-8">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t('filedHeading')}</h1>
        <div className="mt-6 space-y-1">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-600">{t('trackingNumber')}</p>
          <p className="text-3xl font-bold tabular-nums tracking-tight text-slate-900">{complaint.tracking_number}</p>
        </div>
        <p className="mt-4 text-sm text-slate-700">
          {t('filedWard')}: <strong className="font-semibold text-slate-900">{name('wards', complaint.ward, complaint.ward_name)}</strong>
        </p>
        <Link
          href="/report"
          prefetch={false}
          className="mt-6 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white transition hover:bg-slate-800"
        >
          {t('reportAnother')}
        </Link>
      </div>
    </div>
  );
}
