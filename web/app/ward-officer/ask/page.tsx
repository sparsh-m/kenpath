import { requireRole } from '@/lib/auth/staff';
import { db } from '@/lib/db';
import { getI18n } from '@/lib/i18n';
import { hasOpenRouterKey } from '@/lib/openrouter';
import { WardNav } from '../ward-nav';
import { QaPanel, type QaPanelLabels } from './qa-panel';

const QA_LABEL_KEYS = [
  'qaHeading',
  'qaIntro',
  'qaSecurityNotice',
  'qaOfflineBanner',
  'qaQuestionLabel',
  'qaQuestionPlaceholder',
  'qaAskAction',
  'qaAsking',
  'qaPresetsHeading',
  'qaPresetPendingSummary',
  'qaPresetPendingDept',
  'qaPresetOverdue',
  'qaPresetPendingType',
  'qaAnswerHeading',
  'qaCountedHeading',
  'qaExecutedSql',
  'qaRowCountLabel',
  'qaNoRows',
  'qaEmptyQuestion',
  'qaSqlRejected',
  'qaDbError',
  'qaOffNotice',
  'qaFailedNotice',
  'aiModelLabel',
] as const;

export default async function WardAskPage() {
  const staff = await requireRole('ward_officer');
  const { t, name } = await getI18n();
  const sql = db();
  const wardRows = await sql<{ code: string; name: string }[]>`SELECT code, name FROM wards`;
  const wardName = new Map(wardRows.map((w) => [w.code, name('wards', w.code, w.name)]));
  const labels = Object.fromEntries(QA_LABEL_KEYS.map((k) => [k, t(k)])) as QaPanelLabels;

  return (
    <>
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t('ward_officer')}</h1>
        <p className="text-sm text-slate-600">
          {t('yourWards')}: {staff.wards.map((w) => wardName.get(w.code) ?? w.name).join(', ')}
        </p>
      </div>

      <WardNav
        active="ask"
        ariaLabel={t('wardNavAriaLabel')}
        labels={{ cases: t('wardNavCases'), spots: t('wardNavSpots'), ask: t('wardNavAsk') }}
      />

      <QaPanel aiEnabled={hasOpenRouterKey()} labels={labels} />
    </>
  );
}
