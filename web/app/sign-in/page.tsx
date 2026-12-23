import { redirect } from 'next/navigation';
import { getStaff, HOME } from '@/lib/auth/staff';
import { getI18n } from '@/lib/i18n';
import { SignInForm } from './form';

export default async function SignIn() {
  const staff = await getStaff();
  if (staff) redirect(staff.mustChangePassword ? '/change-password' : HOME[staff.role]);
  const { t } = await getI18n();
  return (
    <div className="mx-auto max-w-md py-4 sm:py-8">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t('staffSignIn')}</h1>
          <p className="text-sm text-slate-600">{t('tagline')}</p>
        </div>
        <SignInForm
          labels={{
            staffId: t('staffId'),
            password: t('password'),
            submit: t('signIn'),
            wrong: t('signInWrong'),
            address: t('signInAddress'),
          }}
        />
      </div>
    </div>
  );
}
