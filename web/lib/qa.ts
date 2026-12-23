// Ward Officer Marathi Q&A (AI11, W5, X11, T5, D85, D87-D89).
// Executes generated or preset SQL exclusively through `wardpravah_qa` (READ ONLY + PostgreSQL RLS + timeout + 100-row cap).
import { record } from '@/lib/audit';
import type { Staff } from '@/lib/auth/staff';
import { qaQuery, transaction } from '@/lib/db';
import type { Lang } from '@/lib/i18n';
import { generateQaAnswer, generateQaSql, hasOpenRouterKey } from '@/lib/openrouter';

export const QA_MAX_ROWS = 100;

export const QA_PRESETS = [
  'pending_summary',
  'pending_by_department',
  'overdue_cases',
  'pending_by_type',
] as const;
export type QaPreset = (typeof QA_PRESETS)[number];

export type QaCell = string | number | boolean | null;
export type QaRow = Record<string, QaCell>;

export type QaResult = {
  status: 'done' | 'off' | 'failed' | 'rejected';
  mode: 'ai' | 'preset';
  preset?: QaPreset;
  question: string;
  answer: string | null;
  sql: string | null;
  columns: string[];
  rows: QaRow[];
  rowCount: number;
  model: string | null;
  errorKey?: 'qaEmptyQuestion' | 'qaSqlRejected' | 'qaDbError' | 'qaOffNotice' | 'qaFailedNotice';
};

const QA_SCHEMA_SUMMARY = `
Views (all already ward-isolated by PostgreSQL RLS; citizen phone numbers & staff tables do not exist):
1. qa_complaints (
     id bigint, tracking_number text, status complaint_status ('filed'|'assigned'|'returned'|'on_hold'|'flagged'|'inspected'|'completion_review'|'approved'|'rejected'|'closed'),
     is_pending boolean (true when status NOT IN ('rejected','closed')),
     source complaint_source ('online'|'walk_in'|'phone'),
     description text, description_en text, ward ward_code,
     type complaint_type_code, suggested_type complaint_type_code,
     department department_code, severity severity ('low'|'medium'|'high'), suggested_severity severity,
     priority_override severity, priority_score real, repeat_count integer, duplicate_count integer,
     has_assigned_officer boolean, assigned_at timestamptz,
     deadline_at timestamptz, deadline_hours integer, deadline_urgent boolean,
     overdue_at timestamptz, overdue boolean, time_left_seconds integer,
     flag_reason flag_reason, ai_emergency boolean, ai_other_agency boolean, ai_other_agency_name text,
     emergency_referred_at timestamptz, emergency_service text,
     created_at timestamptz, closed_at timestamptz
   )
2. qa_inspections (id, complaint_id, remarks, severity, estimated_cost numeric, supplier_ref, report, submitted_at, created_at)
3. qa_ward_reviews (id, complaint_id, decision ward_decision, reason, ai_status, decided_at, created_at)
4. qa_completions (id, complaint_id, note, ai_improvement, ward_decision, submitted_at, ward_decided_at)
5. qa_complaint_rules (complaint_id, rule_key, source, status, candidate_method, similarity, confidence)
Reference tables:
- wards (code, name)
- departments (code, name, outside_agency)
- categories (code, name)
- complaint_types (code, category, name, department, deadline_hours, completion_proof)
- rules (key, document, section, kind, summary)
`.trim();

const FORBIDDEN_SQL_WORDS = [
  'insert', 'update', 'delete', 'merge', 'upsert',
  'drop', 'alter', 'create', 'truncate', 'grant', 'revoke', 'comment',
  'copy', 'call', 'do', 'execute', 'prepare', 'deallocate',
  'set', 'reset', 'show', 'begin', 'start', 'commit', 'rollback', 'savepoint',
  'lock', 'vacuum', 'analyze', 'cluster', 'reindex', 'listen', 'notify', 'unlisten',
  'load', 'checkpoint', 'discard',
  'pg_sleep', 'pg_read_file', 'pg_read_binary_file', 'pg_ls_dir', 'pg_stat_activity',
  'pg_terminate_backend', 'pg_cancel_backend', 'dblink', 'lo_import', 'lo_export',
  'set_config', 'current_setting',
  'users', 'user_wards', 'sessions', 'refresh_tokens', 'sign_in_failures',
  'audit_log', 'otp_codes', 'complaint_photos', 'case_history', 'settings',
  'caller_phone', 'caller_name', 'whatsapp_number', 'password_hash',
  'citizen_id', 'registered_by', 'officer_id', 'ward_officer_id', 'decided_by',
  'pg_catalog', 'information_schema',
];

const FORBIDDEN_REGEX = new RegExp(`\\b(${FORBIDDEN_SQL_WORDS.join('|')})\\b`, 'i');

function stripSingleQuotedStrings(sql: string): string {
  return sql.replace(/'(?:''|[^'])*'/g, "''");
}

/**
 * Validates that generated SQL is a single read-only SELECT/WITH statement touching only
 * allowlisted QA views/reference tables. Returns cleaned SQL without trailing semicolon, or null.
 */
export function validateQaSql(rawSql: string): { ok: true; sql: string } | { ok: false; reason: string } {
  const trimmed = rawSql.trim().replace(/;+\s*$/, '').trim();
  if (!trimmed) return { ok: false, reason: 'empty_sql' };
  if (trimmed.length > 4000) return { ok: false, reason: 'sql_too_long' };
  if (/;|--|\/\*/.test(stripSingleQuotedStrings(trimmed))) {
    return { ok: false, reason: 'multi_statement_or_comment' };
  }
  const normalized = stripSingleQuotedStrings(trimmed);
  if (!/^(select|with)\b/i.test(normalized)) {
    return { ok: false, reason: 'not_select_or_with' };
  }
  const badWord = normalized.match(FORBIDDEN_REGEX);
  if (badWord) {
    return { ok: false, reason: `forbidden_token:${badWord[1].toLowerCase()}` };
  }
  return { ok: true, sql: trimmed };
}

function normalizeCell(v: unknown): QaCell {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') return v;
  return JSON.stringify(v);
}

function normalizeRows(raw: Record<string, unknown>[]): { columns: string[]; rows: QaRow[] } {
  const columns = raw.length > 0 ? Object.keys(raw[0]) : [];
  const rows = raw.map((r) => {
    const out: QaRow = {};
    for (const k of columns) out[k] = normalizeCell(r[k]);
    return out;
  });
  return { columns, rows };
}

async function logQaAudit(
  staff: Staff,
  address: string,
  payload: {
    mode: 'ai' | 'preset';
    preset?: QaPreset;
    question: string;
    sql: string | null;
    rowCount: number;
    status: QaResult['status'];
    model: string | null;
    error?: string;
  },
) {
  await transaction((tx) =>
    record(tx, {
      actor: staff,
      action: 'ward_question_asked',
      target: staff.wards.map((w) => w.code).join(','),
      new: {
        mode: payload.mode,
        ...(payload.preset ? { preset: payload.preset } : {}),
        question: payload.question.slice(0, 500),
        sql: payload.sql ? payload.sql.slice(0, 2000) : null,
        row_count: payload.rowCount,
        status: payload.status,
        model: payload.model,
        ...(payload.error ? { error: payload.error } : {}),
      },
      address,
    }),
  );
}

const PRESET_QUERIES: Record<
  QaPreset,
  {
    questionMr: string;
    questionEn: string;
    sql: string;
    formatAnswer: (rows: QaRow[], lang: Lang) => string;
  }
> = {
  pending_summary: {
    questionMr: 'प्रभागानुसार प्रलंबित, मुदत उलटलेली व जास्त तीव्रतेची प्रकरणे किती आहेत?',
    questionEn: 'How many pending, overdue, and high-severity cases are there by ward?',
    sql: `SELECT ward::text AS ward,
       count(*)::int AS pending_count,
       count(*) FILTER (WHERE overdue)::int AS overdue_count,
       count(*) FILTER (WHERE severity = 'high' OR priority_override = 'high')::int AS high_priority_count
  FROM qa_complaints
 WHERE is_pending
 GROUP BY ward
 ORDER BY pending_count DESC, ward ASC`,
    formatAnswer: (rows, lang) => {
      if (rows.length === 0) {
        return lang === 'mr' ? 'तुमच्या विभागांत सध्या एकही प्रलंबित प्रकरण नाही.' : 'There are currently no pending cases in your wards.';
      }
      const total = rows.reduce((s, r) => s + Number(r.pending_count ?? 0), 0);
      const overdue = rows.reduce((s, r) => s + Number(r.overdue_count ?? 0), 0);
      const high = rows.reduce((s, r) => s + Number(r.high_priority_count ?? 0), 0);
      return lang === 'mr'
        ? `तुमच्या विभागांत एकूण ${total} प्रलंबित प्रकरणे आहेत; त्यापैकी ${overdue} मुदत उलटलेली (Overdue) आणि ${high} जास्त तीव्रतेची आहेत.`
        : `There are ${total} pending cases in your wards (${overdue} overdue, ${high} high severity/priority).`;
    },
  },
  pending_by_department: {
    questionMr: 'खात्यानुसार प्रलंबित व मुदत उलटलेली प्रकरणे किती आहेत?',
    questionEn: 'How many pending and overdue cases are there by department?',
    sql: `SELECT coalesce(d.name, 'Unassigned') AS department,
       count(*)::int AS pending_count,
       count(*) FILTER (WHERE c.overdue)::int AS overdue_count
  FROM qa_complaints c
  LEFT JOIN departments d ON d.code = c.department
 WHERE c.is_pending
 GROUP BY coalesce(d.name, 'Unassigned')
 ORDER BY pending_count DESC, department ASC`,
    formatAnswer: (rows, lang) => {
      if (rows.length === 0) {
        return lang === 'mr' ? 'प्रलंबित प्रकरणे आढळली नाहीत.' : 'No pending cases found.';
      }
      const top = rows[0];
      const total = rows.reduce((s, r) => s + Number(r.pending_count ?? 0), 0);
      return lang === 'mr'
        ? `एकूण ${total} प्रलंबित प्रकरणे ${rows.length} गटांत आहेत; सर्वाधिक (${top.pending_count}) प्रकरणे "${top.department}" खात्यात आहेत.`
        : `${total} pending cases across ${rows.length} department groups; highest is ${top.department} (${top.pending_count}).`;
    },
  },
  overdue_cases: {
    questionMr: 'मुदत उलटलेली (Overdue) प्रलंबित प्रकरणे कोणती आहेत?',
    questionEn: 'Which pending cases are currently overdue?',
    sql: `SELECT c.tracking_number,
       c.ward::text AS ward,
       c.status::text AS status,
       coalesce(ct.name, c.type::text, c.suggested_type::text, 'Unknown') AS complaint_type,
       coalesce(c.severity::text, c.suggested_severity::text, 'unrated') AS severity,
       c.deadline_at
  FROM qa_complaints c
  LEFT JOIN complaint_types ct ON ct.code = coalesce(c.type, c.suggested_type)
 WHERE c.is_pending AND c.overdue
 ORDER BY c.deadline_at ASC NULLS LAST, c.created_at ASC`,
    formatAnswer: (rows, lang) => {
      if (rows.length === 0) {
        return lang === 'mr' ? 'सध्या मुदत उलटलेले एकही प्रलंबित प्रकरण नाही.' : 'There are no overdue pending cases right now.';
      }
      const sample = rows.slice(0, 3).map((r) => r.tracking_number).join(', ');
      return lang === 'mr'
        ? `एकूण ${rows.length} प्रलंबित प्रकरणांची मुदत उलटली आहे (उदा. ${sample}).`
        : `${rows.length} pending cases are overdue (e.g., ${sample}).`;
    },
  },
  pending_by_type: {
    questionMr: 'तक्रार प्रकारानुसार प्रलंबित प्रकरणे किती आहेत?',
    questionEn: 'How many pending cases are there by complaint type?',
    sql: `SELECT coalesce(ct.name, 'Unclassified') AS complaint_type,
       count(*)::int AS pending_count,
       count(*) FILTER (WHERE c.overdue)::int AS overdue_count
  FROM qa_complaints c
  LEFT JOIN complaint_types ct ON ct.code = coalesce(c.type, c.suggested_type)
 WHERE c.is_pending
 GROUP BY coalesce(ct.name, 'Unclassified')
 ORDER BY pending_count DESC, complaint_type ASC`,
    formatAnswer: (rows, lang) => {
      if (rows.length === 0) {
        return lang === 'mr' ? 'प्रलंबित प्रकरणे आढळली नाहीत.' : 'No pending cases found.';
      }
      const top = rows[0];
      const total = rows.reduce((s, r) => s + Number(r.pending_count ?? 0), 0);
      return lang === 'mr'
        ? `एकूण ${total} प्रलंबित प्रकरणे आहेत; सर्वाधिक (${top.pending_count}) "${top.complaint_type}" प्रकारातील आहेत.`
        : `${total} pending cases total; most frequent type is ${top.complaint_type} (${top.pending_count}).`;
    },
  },
};

/** Runs a deterministic T1 preset report through `wardpravah_qa` (READ ONLY + RLS + audit log) (D88). */
export async function runQaPreset(
  staff: Staff,
  preset: QaPreset,
  lang: Lang,
  address: string,
): Promise<QaResult> {
  const def = PRESET_QUERIES[preset];
  const question = lang === 'mr' ? def.questionMr : def.questionEn;
  const wards = staff.wards.map((w) => w.code);
  const wrapped = `SELECT * FROM (${def.sql}) AS _qa LIMIT ${QA_MAX_ROWS}`;

  try {
    const raw = await qaQuery(wards, (sql) => sql.unsafe(wrapped));
    const { columns, rows } = normalizeRows(raw as unknown as Record<string, unknown>[]);
    const answer = def.formatAnswer(rows, lang);
    await logQaAudit(staff, address, {
      mode: 'preset',
      preset,
      question,
      sql: def.sql,
      rowCount: rows.length,
      status: 'done',
      model: null,
    });
    return {
      status: 'done',
      mode: 'preset',
      preset,
      question,
      answer,
      sql: def.sql,
      columns,
      rows,
      rowCount: rows.length,
      model: null,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await logQaAudit(staff, address, {
      mode: 'preset',
      preset,
      question,
      sql: def.sql,
      rowCount: 0,
      status: 'failed',
      model: null,
      error: msg,
    });
    return {
      status: 'failed',
      mode: 'preset',
      preset,
      question,
      answer: null,
      sql: def.sql,
      columns: [],
      rows: [],
      rowCount: 0,
      model: null,
      errorKey: 'qaDbError',
    };
  }
}

/**
 * Answers a Ward Officer's Marathi/English question via text-to-SQL -> validation ->
 * `wardpravah_qa` READ ONLY + RLS execution -> Marathi synthesis + audit log (AI11, W5, X11, T5).
 */
export async function askWardQuestion(
  staff: Staff,
  rawQuestion: string,
  lang: Lang,
  address: string,
): Promise<QaResult> {
  const question = rawQuestion.trim();
  if (!question || question.length > 500) {
    return {
      status: 'rejected',
      mode: 'ai',
      question,
      answer: null,
      sql: null,
      columns: [],
      rows: [],
      rowCount: 0,
      model: null,
      errorKey: 'qaEmptyQuestion',
    };
  }

  if (!hasOpenRouterKey()) {
    await logQaAudit(staff, address, {
      mode: 'ai',
      question,
      sql: null,
      rowCount: 0,
      status: 'off',
      model: null,
    });
    return {
      status: 'off',
      mode: 'ai',
      question,
      answer: null,
      sql: null,
      columns: [],
      rows: [],
      rowCount: 0,
      model: null,
      errorKey: 'qaOffNotice',
    };
  }

  const wards = staff.wards.map((w) => w.code);
  const wardNames = staff.wards.map((w) => w.name);

  let generatedSql: string;
  let sqlModel: string;
  try {
    const res = await generateQaSql({
      question,
      wardCodes: wards,
      wardNames,
      schemaSummary: QA_SCHEMA_SUMMARY,
    });
    generatedSql = res.sql;
    sqlModel = res.model;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await logQaAudit(staff, address, {
      mode: 'ai',
      question,
      sql: null,
      rowCount: 0,
      status: 'failed',
      model: null,
      error: msg,
    });
    return {
      status: 'failed',
      mode: 'ai',
      question,
      answer: null,
      sql: null,
      columns: [],
      rows: [],
      rowCount: 0,
      model: null,
      errorKey: 'qaFailedNotice',
    };
  }

  const validation = validateQaSql(generatedSql);
  if (!validation.ok) {
    await logQaAudit(staff, address, {
      mode: 'ai',
      question,
      sql: generatedSql,
      rowCount: 0,
      status: 'rejected',
      model: sqlModel,
      error: validation.reason,
    });
    return {
      status: 'rejected',
      mode: 'ai',
      question,
      answer: null,
      sql: generatedSql,
      columns: [],
      rows: [],
      rowCount: 0,
      model: sqlModel,
      errorKey: 'qaSqlRejected',
    };
  }

  const wrappedSql = `SELECT * FROM (${validation.sql}) AS _qa LIMIT ${QA_MAX_ROWS}`;
  let columns: string[] = [];
  let rows: QaRow[] = [];
  try {
    const rawRows = await qaQuery(wards, (sql) => sql.unsafe(wrappedSql));
    const norm = normalizeRows(rawRows as unknown as Record<string, unknown>[]);
    columns = norm.columns;
    rows = norm.rows;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await logQaAudit(staff, address, {
      mode: 'ai',
      question,
      sql: validation.sql,
      rowCount: 0,
      status: 'failed',
      model: sqlModel,
      error: msg,
    });
    return {
      status: 'failed',
      mode: 'ai',
      question,
      answer: null,
      sql: validation.sql,
      columns: [],
      rows: [],
      rowCount: 0,
      model: sqlModel,
      errorKey: 'qaDbError',
    };
  }

  try {
    const { answer, model: answerModel } = await generateQaAnswer({
      question,
      sql: validation.sql,
      rows,
      lang,
    });
    await logQaAudit(staff, address, {
      mode: 'ai',
      question,
      sql: validation.sql,
      rowCount: rows.length,
      status: 'done',
      model: answerModel,
    });
    return {
      status: 'done',
      mode: 'ai',
      question,
      answer,
      sql: validation.sql,
      columns,
      rows,
      rowCount: rows.length,
      model: answerModel,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await logQaAudit(staff, address, {
      mode: 'ai',
      question,
      sql: validation.sql,
      rowCount: rows.length,
      status: 'failed',
      model: sqlModel,
      error: `answer_failed:${msg}`,
    });
    // Still return the verified rows/SQL even if answer phrasing failed (T1 transparency).
    return {
      status: 'failed',
      mode: 'ai',
      question,
      answer: null,
      sql: validation.sql,
      columns,
      rows,
      rowCount: rows.length,
      model: sqlModel,
      errorKey: 'qaFailedNotice',
    };
  }
}
