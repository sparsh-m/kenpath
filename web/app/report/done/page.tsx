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
    <>
      <h1 className="text-2xl font-bold">{t('filedHeading')}</h1>
      <p className="mt-3">{t('trackingNumber')}</p>
      <p className="text-3xl font-bold">{complaint.tracking_number}</p>
      <p className="mt-3">
        {t('filedWard')}: {name('wards', complaint.ward, complaint.ward_name)}
      </p>
      <Link href="/report" prefetch={false} className="mt-4 inline-block underline">
        {t('reportAnother')}
      </Link>
    </>
  );
}
