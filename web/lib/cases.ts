// What the Complaint Officer sees and does. Every query is limited to the officer's wards.
import { record } from '@/lib/audit';
import { db, transaction } from '@/lib/db';

export const TABS = {
  queue: ['filed', 'returned'],
  held: ['on_hold'],
  flagged: ['flagged'],
  assigned: ['assigned'],
} as const;
export type Tab = keyof typeof TABS;

export const SEVERITIES = ['low', 'medium', 'high'] as const;
export const FLAG_REASONS = ['spam', 'duplicate', 'other_agency', 'other'] as const;

export type CaseRow = {
  id: string;
  tracking_number: string;
  status: string;
  source: 'online' | 'walk_in' | 'phone';
  description: string | null;
  ward: string;
  lng: number;
  lat: number;
  accuracy_m: number | null;
  created_at: Date;
  phone: string | null;
  caller_name: string | null;
  suggestion: string;
  suggested_type: string | null;
  suggested_severity: (typeof SEVERITIES)[number] | null;
  urgency: number | null;
  urgency_model: string | null;
  type: string | null;
  severity: string | null;
  officer: string | null;
  deadline_at: Date | null;
  deadline_hours: number | null;
  deadline_urgent: boolean;
  overdue_at: Date | null;
  overdue: boolean;
  time_left_seconds: number | null;
  hold_reason: string | null;
  return_reason: string | null;
  ward_return_reason: string | null;
  flag_reason: (typeof FLAG_REASONS)[number] | null;
  flag_note: string | null;
  photos: string[];
};

/** Most urgent first by the model's rating; unrated cases follow, oldest first. */
export async function listCases(wards: string[], tab: Tab) {
  const rows = await db()<CaseRow[]>`
    SELECT c.id, c.tracking_number, c.status, c.source, c.description, c.ward::text AS ward,
           ST_X(c.location) AS lng, ST_Y(c.location) AS lat, c.accuracy_m, c.created_at,
           coalesce(c.caller_phone, u.whatsapp_number) AS phone, c.caller_name,
           c.suggestion, c.suggested_type, c.suggested_severity, c.urgency, c.urgency_model,
           c.type, c.severity, o.staff_id || ' · ' || o.name AS officer,
           c.deadline_at, c.deadline_hours, c.deadline_urgent, c.overdue_at,
           (c.status NOT IN ('rejected', 'closed') AND c.deadline_at IS NOT NULL AND (c.overdue_at IS NOT NULL OR c.deadline_at <= now())) AS overdue,
           case_time_left_seconds(c.status, c.deadline_at) AS time_left_seconds,
           c.hold_reason, c.return_reason, c.ward_return_reason, c.flag_reason, c.flag_note,
           ARRAY(SELECT id::text FROM complaint_photos WHERE complaint_id = c.id AND kind = 'complaint' ORDER BY created_at, id) AS photos
      FROM complaints c
      LEFT JOIN users u ON u.id = c.citizen_id
      LEFT JOIN users o ON o.id = c.officer_id
     WHERE c.ward::text = ANY(${wards}) AND c.status::text = ANY(${[...TABS[tab]]})
     ORDER BY (c.status NOT IN ('rejected', 'closed') AND c.deadline_at IS NOT NULL AND (c.overdue_at IS NOT NULL OR c.deadline_at <= now())) DESC,
              c.urgency DESC NULLS LAST,
              c.deadline_at ASC NULLS LAST,
              c.created_at ASC
     LIMIT 50`;
  return [...rows];
}

export async function countCases(wards: string[]) {
  const rows = await db()<{ status: string; n: number }[]>`
    SELECT status::text AS status, count(*)::int AS n FROM complaints WHERE ward::text = ANY(${wards}) GROUP BY 1`;
  const of = new Map(rows.map((r) => [r.status, r.n]));
  return Object.fromEntries(
    Object.entries(TABS).map(([tab, statuses]) => [tab, statuses.reduce((sum, s) => sum + (of.get(s) ?? 0), 0)]),
  ) as Record<Tab, number>;
}

export type Officer = { id: string; label: string; department: string; open: number; metres: number | null };

/**
 * Field officers who cover each case's ward, in the order to offer them: fewest open cases,
 * then the one with an open case nearest to this one.
 */
export async function officersFor(caseIds: string[]) {
  const rows = await db()<(Officer & { case_id: string })[]>`
    SELECT c.id AS case_id, u.id, u.staff_id || ' · ' || u.name AS label, u.department,
           count(o.id)::int AS open,
           min(ST_Distance(o.location::geography, c.location::geography)) AS metres
      FROM complaints c
      JOIN user_wards w ON w.ward = c.ward
      JOIN users u ON u.id = w.user_id AND u.role = 'field_officer' AND u.active
      LEFT JOIN complaints o ON o.officer_id = u.id AND o.status IN ('assigned','inspected','approved') AND o.id <> c.id
     WHERE c.id = ANY(${caseIds}::bigint[])
     GROUP BY c.id, u.id
     ORDER BY open, metres NULLS LAST, u.staff_id`;
  const byCase: Record<string, Officer[]> = {};
  for (const { case_id, ...officer } of rows) (byCase[case_id] ??= []).push(officer);
  return byCase;
}

type Actor = { id: string; staffId: string; wards: { code: string }[] };
type Locked = { tracking_number: string; status: string; ward: string; created_at: Date };

/** Runs `change` on a case in the officer's wards, if it is in one of the `from` states. */
function onCase(actor: Actor, caseId: string, from: readonly string[], change: (sql: Parameters<Parameters<typeof transaction>[0]>[0], c: Locked) => Promise<boolean>) {
  if (!/^\d+$/.test(caseId)) return Promise.resolve(false);
  return transaction(async (sql) => {
    const [c] = await sql<Locked[]>`
      SELECT tracking_number, status, ward::text AS ward, created_at FROM complaints
       WHERE id = ${caseId} AND ward::text = ANY(${actor.wards.map((w) => w.code)}) FOR UPDATE`;
    return c && from.includes(c.status) ? change(sql, c) : false;
  });
}

type Assignment = { type: string; department: string; severity: string; officerId: string; deadlineUrgent?: boolean };

/** Confirms what the case is and gives it to a field officer, with its own copy of the rules for that type. */
export function assignCase(actor: Actor, caseId: string, a: Assignment, address: string) {
  return onCase(actor, caseId, TABS.queue, async (sql, c) => {
    const [type] = await sql<{ deadline_hours: number; checklist: string[] }[]>`
      SELECT t.deadline_hours, cat.checklist FROM complaint_types t JOIN categories cat ON cat.code = t.category
       WHERE t.code::text = ${a.type}`;
    const [officer] = await sql<{ staff_id: string }[]>`
      SELECT u.staff_id FROM users u JOIN user_wards w ON w.user_id = u.id
       WHERE u.id::text = ${a.officerId} AND u.role = 'field_officer' AND u.active
         AND u.department::text = ${a.department} AND w.ward = ${c.ward}::ward_code`;
    if (!type || !officer || !(SEVERITIES as readonly string[]).includes(a.severity)) return false;

    const deadlineUrgent = Boolean(a.deadlineUrgent);
    const effectiveHours = deadlineUrgent ? Math.max(1, Math.floor(type.deadline_hours / 2)) : type.deadline_hours;

    // The deadline counts from filing (K2), and re-assignment clears overdue_at only if the new deadline is still ahead (D51).
    await sql`UPDATE complaints SET status = 'assigned', type = ${a.type}::complaint_type_code,
                department = ${a.department}::department_code, severity = ${a.severity}::severity,
                officer_id = ${a.officerId}, assigned_at = now(), checklist = ${type.checklist},
                deadline_hours = ${effectiveHours}, deadline_urgent = ${deadlineUrgent},
                deadline_at = created_at + make_interval(hours => ${effectiveHours}),
                overdue_at = CASE
                  WHEN created_at + make_interval(hours => ${effectiveHours}) > now() THEN NULL
                  ELSE overdue_at
                END,
                hold_reason = NULL, return_reason = NULL, ward_return_reason = NULL
              WHERE id = ${caseId}`;
    await record(sql, {
      actor, action: 'case_assigned', target: c.tracking_number, address,
      new: {
        type: a.type,
        department: a.department,
        severity: a.severity,
        officer: officer.staff_id,
        deadline_hours: effectiveHours,
        ...(deadlineUrgent && { deadline_urgent: true }),
      },
    });
    return true;
  });
}

export function holdCase(actor: Actor, caseId: string, reason: string, address: string) {
  return onCase(actor, caseId, TABS.queue, async (sql, c) => {
    await sql`UPDATE complaints SET status = 'on_hold', hold_reason = ${reason} WHERE id = ${caseId}`;
    await record(sql, { actor, action: 'case_held', target: c.tracking_number, new: { reason }, address });
    return true;
  });
}

export function resumeCase(actor: Actor, caseId: string, address: string) {
  return onCase(actor, caseId, TABS.held, async (sql, c) => {
    await sql`UPDATE complaints SET status = 'filed' WHERE id = ${caseId}`;
    await record(sql, { actor, action: 'case_resumed', target: c.tracking_number, address });
    return true;
  });
}

/** The officer cannot close a case. Flagging hands it to the Ward Officer. */
export function flagCase(actor: Actor, caseId: string, reason: string, note: string, address: string) {
  return onCase(actor, caseId, [...TABS.queue, ...TABS.held], async (sql, c) => {
    if (!(FLAG_REASONS as readonly string[]).includes(reason)) return false;
    await sql`UPDATE complaints SET status = 'flagged', flag_reason = ${reason}::flag_reason, flag_note = ${note}
              WHERE id = ${caseId}`;
    await record(sql, { actor, action: 'case_flagged', target: c.tracking_number, new: { reason, note }, address });
    return true;
  });
}
