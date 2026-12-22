import { redirect } from 'next/navigation';
import { getStaff, HOME } from '@/lib/auth/staff';
import { getI18n } from '@/lib/i18n';
import { SignInForm } from './form';

export default async function SignIn() {
  const staff = await getStaff();
  if (staff) redirect(staff.mustChangePassword ? '/change-password' : HOME[staff.role]);
  const { t } = await getI18n();
  return (
    <>
      <h1 className="text-2xl font-bold">{t('staffSignIn')}</h1>
      <SignInForm
        labels={{
          staffId: t('staffId'),
          password: t('password'),
          submit: t('signIn'),
          wrong: t('signInWrong'),
          address: t('signInAddress'),
        }}
      />
    </>
  );
}
