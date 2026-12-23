import Link from 'next/link';
import { requireRole } from '@/lib/auth/staff';
import { CO_PAGE_SIZE, countCases, EMERGENCY_SERVICES, FLAG_REASONS, listCases, officersFor, SEVERITIES, TABS, type Tab } from '@/lib/cases';
import { formatTimeLeft } from '@/lib/deadlines';
import { formatCaseHistory, getCaseHistoryRows } from '@/lib/history';
import { getI18n } from '@/lib/i18n';
import { formatPriorityBadge } from '@/lib/priority';
import { getCachedCatalogueRules, getComplaintTypes, getDepartments, getWards } from '@/lib/ref-cache';
import { getComplaintRules, RULE_LABEL_KEYS } from '@/lib/rules';
import { button } from '../ui';
import { Deck, type Card } from './deck';

const TAB_LABELS = { queue: 'tabQueue', held: 'tabHeld', flagged: 'tabFlagged', assigned: 'tabAssigned' } as const;

export default async function ComplaintOfficer({ searchParams }: { searchParams: Promise<{ tab?: string; registered?: string; page?: string }> }) {
  const staff = await requireRole('complaint_officer');
  const { t, name, lang } = await getI18n();
  const params = await searchParams;
  const tab: Tab = params.tab && Object.hasOwn(TABS, params.tab) ? (params.tab as Tab) : 'queue';
  const requestedPage = Math.max(1, Number.parseInt(params.page ?? '1', 10) || 1);
  const wards = staff.wards.map((w) => w.code);
  const [counts, types, allDepartments, wardRows] = await Promise.all([
    countCases(wards),
    getComplaintTypes(),
    getDepartments(),
    getWards(),
  ]);
  const totalInTab = counts[tab];
  const totalPages = Math.max(1, Math.ceil(totalInTab / CO_PAGE_SIZE));
  const page = Math.min(requestedPage, totalPages);
  const canEditRules = tab === 'queue' || tab === 'held';
  const [rows, catalogueRules] = await Promise.all([
    listCases(wards, tab, page),
    canEditRules ? getCachedCatalogueRules() : Promise.resolve([]),
  ]);
  const departments = allDepartments.filter((d) => !d.outside_agency);
  const [officers, historyByTarget, rulesByCase] = await Promise.all([
    tab === 'queue' && rows.length ? officersFor(rows.map((r) => r.id)) : Promise.resolve({} as Awaited<ReturnType<typeof officersFor>>),
    rows.length ? getCaseHistoryRows(rows.map((r) => r.tracking_number)) : Promise.resolve({} as Awaited<ReturnType<typeof getCaseHistoryRows>>),
    rows.length ? getComplaintRules(rows.map((r) => r.id)) : Promise.resolve({} as Awaited<ReturnType<typeof getComplaintRules>>),
  ]);

  const typeName = new Map(types.map((x) => [x.code, name('complaint_types', x.code, x.name)]));
  const deptName = new Map(allDepartments.map((d) => [d.code, name('departments', d.code, d.name)]));
  const wardName = new Map(wardRows.map((w) => [w.code, name('wards', w.code, w.name)]));
  const departmentOfType = Object.fromEntries(types.map((x) => [x.code, x.department]));
  const deadlineOfType = Object.fromEntries(types.map((x) => [x.code, x.deadline_hours]));
  // Digits stay 0-9 in Marathi as well.
  const time = new Intl.DateTimeFormat(lang === 'mr' ? 'mr-IN-u-nu-latn' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });

  const cards: Card[] = rows.map((r) => {
    const showDeadline = Boolean(r.deadline_at && r.status !== 'rejected' && r.status !== 'closed');
    return {
      id: r.id,
      number: r.tracking_number,
      lng: r.lng,
      lat: r.lat,
      photos: r.photos,
      title: r.type ? typeName.get(r.type)! : r.suggested_type ? `${t('suggested')}: ${typeName.get(r.suggested_type)}` : t('typeNotKnown'),
      ward: wardName.get(r.ward)!,
      filed: time.format(r.created_at),
      urgency: formatPriorityBadge(r, t as never),
      overdue: r.overdue,
      deadlineText: showDeadline && r.deadline_at ? `${t('deadline')}: ${time.format(r.deadline_at)}` : null,
      timeLeftText: showDeadline ? formatTimeLeft(r.time_left_seconds, r.overdue, t as never) : null,
      repeatCount: r.repeat_count,
      duplicateCount: r.duplicate_count,
      priorityOverride: r.priority_override,
      priorityOverrideReason: r.priority_override_reason,
      canOverridePriority: tab === 'queue' || tab === 'held',
      rules: (rulesByCase[r.id] ?? []).map((rule) => ({
        rule_key: rule.rule_key,
        document_title: rule.document_title,
        section: rule.section,
        kind: rule.kind,
        summary: rule.summary,
        text: rule.text,
        pdf_page: rule.pdf_page,
        note: rule.note,
        checked: rule.checked,
        source: rule.source,
        status: rule.status,
        confidence: rule.confidence,
      })),
      ruleMatchStatus: r.rule_match_status,
      effectiveType: r.type ?? r.suggested_type,
      canEditRules: tab === 'queue' || tab === 'held',
      source: t(r.source),
      description: r.description,
      descriptionEn: r.description_en && r.description_en !== r.description ? r.description_en : null,
      contact: r.phone || r.caller_name ? [r.caller_name, r.phone].filter(Boolean).join(' · ') : null,
      facts: (() => {
        const lastReturn = [...(historyByTarget[r.tracking_number] ?? [])]
          .reverse()
          .find((h) => h.action === 'case_returned' || h.action === 'flag_returned');
        const returnPrefix = lastReturn?.action === 'flag_returned' ? t('returnedByWard') : t('returnedCase');
        return [
          r.status === 'returned' && (r.return_reason ? `${returnPrefix}: ${r.return_reason}` : returnPrefix),
          r.accuracy_m !== null && t('accuracy', { n: r.accuracy_m }),
          r.severity && `${t('severity')}: ${t(r.severity as 'low')}`,
          r.officer && `${t('fieldOfficer')}: ${r.officer}`,
          r.hold_reason && r.status === 'on_hold' && `${t('holdReason')}: ${r.hold_reason}`,
          r.flag_reason && `${t('flagReason')}: ${t(r.flag_reason)} · ${r.flag_note}`,
        ].filter((f): f is string => Boolean(f));
      })(),
      history: formatCaseHistory(historyByTarget[r.tracking_number] ?? [], {
        t: t as never,
        typeName: (code) => typeName.get(code) ?? code,
        departmentName: (code) => deptName.get(code) ?? code,
        formatTime: (d) => time.format(d),
      }),
      form:
        tab === 'queue'
          ? {
              type: r.suggested_type ?? '',
              severity: r.suggested_severity ?? '',
              suggestedDeadlineUrgent: r.suggested_deadline_urgent,
              officers: (officers[r.id] ?? []).map((o) => ({
                id: o.id,
                department: o.department,
                label: `${o.label} (${t('openCases', { n: o.open })}${o.metres === null ? '' : `, ${t('kmAway', { n: (o.metres / 1000).toFixed(1) })}`})`,
              })),
            }
          : null,
      canResume: tab === 'held',
      canFlag: tab === 'queue' || tab === 'held',
      aiEmergency: { flagged: r.ai_emergency, reason: r.ai_emergency_reason },
      aiOtherAgency: { flagged: r.ai_other_agency, agency: r.ai_other_agency_name, reason: r.ai_other_agency_reason },
      duplicateBadge: r.duplicate_candidates.length > 0 ? t('aiDuplicateBadge', { n: r.duplicate_candidates.length }) : null,
      duplicateCandidates: r.duplicate_candidates.map((d) => ({
        id: d.candidate_id,
        number: d.tracking_number,
        title: d.type
          ? (typeName.get(d.type) ?? d.type)
          : d.suggested_type
            ? `${t('suggested')}: ${typeName.get(d.suggested_type) ?? d.suggested_type}`
            : t('typeNotKnown'),
        status: t(`status_${d.status}` as never),
        distanceText: t('distanceMetres', { n: Math.round(d.distance_m) }),
        similarityText: d.similarity === null ? null : t('matchPercent', { n: Math.round(d.similarity * 100) }),
        description: d.description,
        prefillNote: `${t('possibleDuplicateNote')} ${d.tracking_number} (${t('distanceMetres', { n: Math.round(d.distance_m) })}${d.similarity === null ? '' : `, ${t('matchPercent', { n: Math.round(d.similarity * 100) })}`})`.slice(0, 500),
      })),
      emergencyReferral:
        r.emergency_referred_at && r.emergency_service
          ? {
              badge: t('emergencyReferredBadge', { service: t(`emergency_${r.emergency_service}` as never) }),
              banner: t('emergencyReferredBanner', { service: t(`emergency_${r.emergency_service}` as never) }),
              note: r.emergency_note ?? '',
              at: time.format(r.emergency_referred_at),
            }
          : null,
    };
  });

  const options = <K extends Parameters<typeof t>[0]>(keys: readonly K[]) => keys.map((k) => ({ value: k, label: t(k) }));
  const emergencyOptions = EMERGENCY_SERVICES.map((code) => ({ value: code, label: t(`emergency_${code}` as never) }));
  const labelKeys = [
    'previous', 'next', 'details', 'photo', 'noPhoto', 'mapFailed', 'type', 'chooseType', 'department', 'severity',
    'fieldOfficer', 'noOfficer', 'assign', 'holdCase', 'holdReason', 'resume', 'flagCase', 'flagReason', 'flagNote',
    'reasonNeeded', 'caseHistory', 'overdue', 'aiEmergencyBadge', 'aiOtherAgencyBadge', 'aiEmergencyHeading', 'aiOtherAgencyHeading',
    'aiDuplicatesHeading', 'prefillFlag', 'emergencyReferralHeading', 'emergencyService', 'emergencyNote', 'referEmergencyAction',
    'priorityFactsHeading', 'repeatSpotCount', 'duplicateReportsCount', 'priorityOverrideHeading', 'priorityOverrideSelect',
    'priorityUseCalculated', 'priorityReason', 'priorityUpdateAction', 'priorityUpdated', 'low', 'medium', 'high',
    'urgentHalfDeadlineLabel', 'urgentDeadlinePreview', 'aiSuggestedUrgentDeadline', 'aiSuggestedNormalDeadline',
    'translatedDescriptionHeading', 'rulesCountBadge',
    ...RULE_LABEL_KEYS,
  ] as const;

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t('complaint_officer')}</h1>
          <p className="text-sm text-slate-600">
            {t('yourWards')}: {staff.wards.map((w) => wardName.get(w.code)).join(', ')}
          </p>
        </div>
        <Link href="/complaint-officer/new" prefetch={false} className={`${button} inline-flex items-center`}>
          {t('registerComplaint')}
        </Link>
      </div>
      {params.registered && /^WP-\d{4}-\d+$/.test(params.registered) && (
        <p role="status" className="mt-4 rounded-lg border border-green-300 bg-green-50 px-4 py-2 text-sm text-green-950">
          {t('registered')} <strong>{params.registered}</strong>
        </p>
      )}
      <nav className="mt-6 flex flex-wrap gap-2">
        {(Object.keys(TABS) as Tab[]).map((k) => (
          <Link
            key={k}
            href={`/complaint-officer?tab=${k}`}
            prefetch={false}
            aria-current={k === tab ? 'page' : undefined}
            className="inline-flex min-h-10 items-center rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition hover:bg-slate-50 aria-[current=page]:border-slate-900 aria-[current=page]:bg-slate-900 aria-[current=page]:text-white"
          >
            {t(TAB_LABELS[k])} ({counts[k]})
          </Link>
        ))}
      </nav>
      {cards.length === 0 ? (
        <p className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">{t('noCases')}</p>
      ) : (
        <>
          <Deck
            key={`${tab}-${page}`}
            cards={cards}
            catalogue={catalogueRules}
            labels={Object.fromEntries(labelKeys.map((k) => [k, t(k)])) as Record<(typeof labelKeys)[number], string>}
            lists={{
              types: types.map((x) => ({ value: x.code, label: typeName.get(x.code)! })),
              departments: departments.map((d) => ({ value: d.code, label: name('departments', d.code, d.name) })),
              severities: options(SEVERITIES),
              reasons: options(FLAG_REASONS),
              emergencyServices: emergencyOptions,
              departmentOfType,
              typeDeadlines: deadlineOfType,
            }}
          />
          {totalPages > 1 && (
            <nav aria-label={t('pageOfTotal', { page, total: totalPages, n: totalInTab })} className="mt-6 flex items-center justify-between gap-2 text-sm">
              {page > 1 ? (
                <Link
                  href={`/complaint-officer?tab=${tab}&page=${page - 1}`}
                  prefetch={false}
                  className="inline-flex min-h-10 items-center rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium text-slate-900 hover:bg-slate-50"
                >
                  ‹ {t('previous')}
                </Link>
              ) : (
                <span className="inline-flex min-h-10 items-center rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-slate-600 opacity-70">‹ {t('previous')}</span>
              )}
              <span className="text-slate-600">{t('pageOfTotal', { page, total: totalPages, n: totalInTab })}</span>
              {page < totalPages ? (
                <Link
                  href={`/complaint-officer?tab=${tab}&page=${page + 1}`}
                  prefetch={false}
                  className="inline-flex min-h-10 items-center rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium text-slate-900 hover:bg-slate-50"
                >
                  {t('next')} ›
                </Link>
              ) : (
                <span className="inline-flex min-h-10 items-center rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-slate-600 opacity-70">{t('next')} ›</span>
              )}
            </nav>
          )}
        </>
      )}
    </>
  );
}
