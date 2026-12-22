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
    <>
      <h1 className="text-2xl font-bold">{t('changePassword')}</h1>
      {staff.mustChangePassword && <p className="mt-1">{t('mustChange')}</p>}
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
    </>
  );
}
