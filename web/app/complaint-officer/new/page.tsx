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
    <div className="mx-auto max-w-2xl space-y-4">
      <Link href="/complaint-officer" prefetch={false} className="inline-flex min-h-9 items-center text-sm font-medium text-slate-700 underline underline-offset-4 hover:text-slate-900">
        {t('back')}
      </Link>
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t('registerComplaint')}</h1>
        <RegisterForm labels={{ ...(Object.fromEntries(keys.map((k) => [k, t(k)])) as Record<(typeof keys)[number], string>), tapMap: t('markOnMap') }} />
      </div>
    </div>
  );
}
