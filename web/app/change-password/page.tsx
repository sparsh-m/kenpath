import { redirect } from 'next/navigation';
import { MIN_LENGTH } from '@/lib/auth/password';
import { getStaff } from '@/lib/auth/staff';
import { getI18n } from '@/lib/i18n';
import { ChangePasswordForm } from './form';

export default async function ChangePassword() {
  const staff = await getStaff();
  if (!staff) redirect('/sign-in');
  const { t } = await getI18n();
  return (
    <div className="mx-auto max-w-md py-4 sm:py-8">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t('changePassword')}</h1>
          {staff.mustChangePassword && <p className="text-sm text-amber-900">{t('mustChange')}</p>}
        </div>
        <ChangePasswordForm
          labels={{
            current: t('currentPassword'),
            next: t('newPassword'),
            again: t('newPasswordAgain'),
            submit: t('changePassword'),
            wrong: t('currentWrong'),
            short: t('passwordShort', { n: MIN_LENGTH }),
            long: t('passwordLong'),
            same: t('passwordSame'),
            mismatch: t('passwordMismatch'),
          }}
        />
      </div>
    </div>
  );
}
