import { demoCodes, getCitizen } from '@/lib/auth/citizen';
import { getI18n } from '@/lib/i18n';
import { errorBox } from '../ui';
import { ReportForm } from './report-form';
import { CitizenSignIn } from './sign-in-form';

export default async function Report() {
  const citizen = await getCitizen();
  const { t } = await getI18n();
  const labels = <K extends Parameters<typeof t>[0]>(keys: K[]) =>
    Object.fromEntries(keys.map((k) => [k, t(k)])) as Record<K, string>;

  return (
    <>
      <h1 className="text-2xl font-bold">{t('reportProblem')}</h1>
      {citizen ? (
        <ReportForm
          labels={labels(['photos', 'descriptionLabel', 'submitComplaint', 'submitting', 'needPhoto', 'needLocation', 'outside',
            'longText', 'dailyLimit', 'locationLabel', 'locating', 'locationFound', 'tapMap', 'locationChosen',
            'noMap', 'noLocation'])}
        />
      ) : demoCodes() ? (
        <CitizenSignIn
          labels={labels(['mobileNumber', 'sendCode', 'codeLabel', 'signIn', 'demoCode', 'changeNumber', 'badPhone', 'badCode',
            'codeWait', 'tooMany', 'codeOff'])}
        />
      ) : (
        <p className={`mt-4 ${errorBox}`}>{t('codeOff')}</p>
      )}
    </>
  );
}
