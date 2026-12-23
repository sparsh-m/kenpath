import Link from 'next/link';
import { requireRole } from '@/lib/auth/staff';
import { getI18n } from '@/lib/i18n';
import { RegisterForm } from './form';

export default async function Register() {
  await requireRole('complaint_officer');
  const { t } = await getI18n();
  const keys = ['walk_in', 'phone', 'howReceived', 'callerName', 'mobileNumber', 'description', 'photosOptional', 'submitComplaint',
    'submitting', 'needDescription', 'needLocation', 'notYourWard', 'badPhone', 'needPhoto', 'locationLabel', 'locating',
    'locationFound', 'locationChosen', 'noMap', 'noLocation'] as const;

  return (
    <>
      <Link href="/complaint-officer" prefetch={false} className="underline">
        {t('back')}
      </Link>
      <h1 className="mt-2 text-2xl font-bold">{t('registerComplaint')}</h1>
      <RegisterForm labels={{ ...(Object.fromEntries(keys.map((k) => [k, t(k)])) as Record<(typeof keys)[number], string>), tapMap: t('markOnMap') }} />
    </>
  );
}
