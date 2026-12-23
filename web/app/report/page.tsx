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
    <div className={citizen ? 'mx-auto max-w-2xl py-2 sm:py-4' : 'mx-auto max-w-md py-4 sm:py-8'}>
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t('reportProblem')}</h1>
          <p className="text-sm text-slate-600">{t('reportPageSubtitle')}</p>
        </div>
        {citizen ? (
          <ReportForm
            labels={{
              ...labels([
                'photos',
                'descriptionLabel',
                'submitComplaint',
                'submitting',
                'needPhoto',
                'needLocation',
                'outside',
                'longText',
                'dailyLimit',
                'locationLabel',
                'locating',
                'locationFound',
                'tapMap',
                'locationChosen',
                'noMap',
                'noLocation',
                'reportStepRequired',
                'reportStepOptional',
                'reportStepPhotosTitle',
                'reportStepLocationTitle',
                'reportStepDescTitle',
                'reportDropTitle',
                'reportDropHint',
                'reportTakePhoto',
                'reportFromGallery',
                'reportPhotoCount',
                'reportRemovePhoto',
                'reportDescPlaceholder',
                'reportQuickChipsLabel',
                'reportChipPothole',
                'reportChipGarbage',
                'reportChipStreetlight',
                'reportChipWaterLeak',
                'reportChipDrainage',
                'reportMissingPhoto',
                'reportMissingLocation',
              ]),
              mapPinHint: t('reportMapPinHint'),
              useMyLocation: t('reportUseMyLocation'),
              insideMumbai: t('reportInsideMumbai'),
              outsideMumbai: t('reportOutsideMumbai'),
            }}
          />
        ) : demoCodes() ? (
          <CitizenSignIn
            labels={labels(['mobileNumber', 'sendCode', 'codeLabel', 'signIn', 'demoCode', 'changeNumber', 'badPhone', 'badCode',
              'codeWait', 'tooMany', 'codeOff'])}
          />
        ) : (
          <p className={`mt-6 ${errorBox}`}>{t('codeOff')}</p>
        )}
      </div>
    </div>
  );
}
