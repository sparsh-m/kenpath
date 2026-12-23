// Civic rule & BMC policy matching, embedding backfill, and officer curation (X12, AI17, AI18, D12, D64-D68).
import { record } from '@/lib/audit';
import type { Role } from '@/lib/auth/staff';
import { db, transaction } from '@/lib/db';
import { selectApplicableRules, type RuleCandidate } from '@/lib/jev';
import { EMBEDDING_DIM, embedText, hasOpenRouterKey } from '@/lib/openrouter';
import { readPhotoDataUrlSafe } from '@/lib/photos';

export const RULE_LABEL_KEYS = [
  'rulesHeading', 'rulesGuiltDisclaimer', 'ruleUncheckedWarning', 'ruleSectionLabel', 'rulePageLabel',
  'ruleSuggestedBadge', 'ruleAcceptedBadge', 'ruleSourceAi', 'ruleSourceManual',
  'ruleKind_prohibition', 'ruleKind_duty', 'ruleKind_power',
  'ruleAcceptAction', 'ruleRemoveAction', 'ruleAttachHeading', 'ruleAttachSelect', 'ruleAttachAction',
  'ruleRelevantTag', 'rulesPendingNotice', 'rulesFailedNotice', 'rulesOffNotice', 'rulesNoneNotice',
  'ruleSaved_accepted', 'ruleSaved_removed', 'ruleSaved_attached', 'caseInvalid', 'ruleInvalid',
] as const;

export const MAX_RULE_CANDIDATES = 10;
const VECTOR_TOP_K = 8;
const MIN_RULE_SIMILARITY = 0.2;
const EMBED_BATCH_SIZE = 5;

export type RuleKind = 'prohibition' | 'duty' | 'power';
export type RuleSource = 'ai' | 'manual';
export type RuleStatus = 'suggested' | 'accepted' | 'removed';
export type RuleActionError = 'caseInvalid' | 'ruleInvalid';
export type RuleFormState = { error?: RuleActionError; saved?: 'accepted' | 'removed' | 'attached' };

export type ComplaintRuleItem = {
  rule_key: string;
  document_key: string;
  document_title: string;
  text_as_on: string;
  section: string;
  kind: RuleKind;
  summary: string;
  text: string;
  pdf_page: number;
  note: string | null;
  checked: boolean;
  source: RuleSource;
  status: Exclude<RuleStatus, 'removed'>;
  candidate_method: 'type_map' | 'vector' | 'both' | null;
  similarity: number | null;
  confidence: number | null;
  model: string | null;
  decided_by_label: string | null;
  decided_at: Date | null;
};

export type CatalogueRuleOption = {
  key: string;
  document_key: string;
  document_title: string;
  section: string;
  kind: RuleKind;
  summary: string;
  checked: boolean;
  mapped_types: string[];
};

type RuleToEmbed = {
  key: string;
  document_title: string;
  section: string;
  kind: string;
  summary: string;
  text: string;
};

let inflightRuleBackfill: Promise<number> | null = null;

export function buildRuleEmbeddingInput(rule: Pick<RuleToEmbed, 'document_title' | 'section' | 'kind' | 'summary' | 'text'>) {
  return `${rule.document_title} | Section ${rule.section} (${rule.kind}) | ${rule.summary}\n${rule.text}`;
}

/**
 * Lazily embeds rules missing `embedding`, deduplicated in-process with small concurrent batches
 * outside any DB transaction (D65). Never alters verbatim text, section, summary, or checked.
 */
export async function ensureRuleEmbeddings(force = false): Promise<number> {
  if (!hasOpenRouterKey()) return 0;
  if (inflightRuleBackfill) return inflightRuleBackfill;

  inflightRuleBackfill = (async () => {
    const sql = db();
    const model = process.env.EMBEDDING_MODEL || undefined;
    const rows = force
      ? await sql<RuleToEmbed[]>`
          SELECT r.key, d.title AS document_title, r.section, r.kind::text AS kind, r.summary, r.text
            FROM rules r
            JOIN rule_documents d ON d.key = r.document
           ORDER BY r.key`
      : await sql<RuleToEmbed[]>`
          SELECT r.key, d.title AS document_title, r.section, r.kind::text AS kind, r.summary, r.text
            FROM rules r
            JOIN rule_documents d ON d.key = r.document
           WHERE r.embedding IS NULL
           ORDER BY r.key`;

    if (rows.length === 0) return 0;

    let updated = 0;
    for (let i = 0; i < rows.length; i += EMBED_BATCH_SIZE) {
      const batch = rows.slice(i, i + EMBED_BATCH_SIZE);
      const settled = await Promise.allSettled(
        batch.map(async (r) => {
          const emb = await embedText(buildRuleEmbeddingInput(r), model);
          return { key: r.key, emb };
        }),
      );

      for (const res of settled) {
        if (res.status === 'fulfilled') {
          const vecLiteral = `[${res.value.emb.vector.join(',')}]`;
          await sql`
            UPDATE rules
               SET embedding = ${vecLiteral}::vector,
                   embedding_model = ${res.value.emb.model},
                   embedded_at = now()
             WHERE key = ${res.value.key}`;
          updated += 1;
        } else {
          console.error('rule embedding failed:', res.reason instanceof Error ? res.reason.message : res.reason);
        }
      }
    }
    return updated;
  })();

  try {
    return await inflightRuleBackfill;
  } finally {
    inflightRuleBackfill = null;
  }
}

type CandidateRow = RuleCandidate & {
  similarity: number | null;
};

/**
 * Retrieves candidate rules from the catalogue (type-mapped + pgvector cosine similarity)
 * and asks Jev `/decisions` which candidates apply (D12, D64, D66, D67).
 */
export async function matchComplaintRules(complaintId: string) {
  if (!/^\d+$/.test(complaintId)) return;
  const sql = db();
  try {
    const [c] = await sql<{
      id: string;
      tracking_number: string;
      description: string | null;
      description_en: string | null;
      embedding_text: string | null;
      effective_type: string | null;
      type_name: string | null;
      rule_match_status: string;
    }[]>`
      SELECT c.id, c.tracking_number, c.description, c.description_en,
             c.embedding::text AS embedding_text,
             coalesce(c.type::text, c.suggested_type::text) AS effective_type,
             t.name AS type_name,
             c.rule_match_status::text AS rule_match_status
        FROM complaints c
        LEFT JOIN complaint_types t ON t.code = coalesce(c.type, c.suggested_type)
       WHERE c.id = ${complaintId}`;
    if (!c) return;

    if (!hasOpenRouterKey()) {
      await sql`
        UPDATE complaints
           SET rule_match_status = 'off'
         WHERE id = ${complaintId} AND rule_match_status = 'pending'`;
      return;
    }

    await ensureRuleEmbeddings().catch((err) => {
      console.error('rule embedding backfill error:', err instanceof Error ? err.message : err);
    });

    const matchText = (c.description_en ?? c.description)?.trim() || null;
    let queryVecLiteral: string | null = null;
    if (matchText) {
      if (!c.description_en && c.embedding_text) {
        queryVecLiteral = c.embedding_text;
      } else {
        try {
          const emb = await embedText(matchText);
          if (emb.vector.length === EMBEDDING_DIM) {
            queryVecLiteral = `[${emb.vector.join(',')}]`;
          }
        } catch (err) {
          console.error('rule query embedding failed:', err instanceof Error ? err.message : err);
        }
      }
    }

    const [typeRows, vectorRows] = await Promise.all([
      c.effective_type
        ? sql<CandidateRow[]>`
            SELECT r.key, d.title AS "documentTitle", r.section, r.kind::text AS kind, r.summary, r.text,
                   NULL::real AS similarity
              FROM rule_complaint_types rct
              JOIN rules r ON r.key = rct.rule
              JOIN rule_documents d ON d.key = r.document
             WHERE rct.type = ${c.effective_type}::complaint_type_code
             ORDER BY r.key`
        : Promise.resolve([] as CandidateRow[]),
      queryVecLiteral
        ? sql<CandidateRow[]>`
            SELECT r.key, d.title AS "documentTitle", r.section, r.kind::text AS kind, r.summary, r.text,
                   (1 - (r.embedding <=> ${queryVecLiteral}::vector))::real AS similarity
              FROM rules r
              JOIN rule_documents d ON d.key = r.document
             WHERE r.embedding IS NOT NULL
               AND (1 - (r.embedding <=> ${queryVecLiteral}::vector)) >= ${MIN_RULE_SIMILARITY}
             ORDER BY r.embedding <=> ${queryVecLiteral}::vector ASC, r.key ASC
             LIMIT ${VECTOR_TOP_K}`
        : Promise.resolve([] as CandidateRow[]),
    ]);

    const merged = new Map<
      string,
      RuleCandidate & { method: 'type_map' | 'vector' | 'both'; similarity: number | null }
    >();

    for (const row of typeRows) {
      merged.set(row.key, {
        key: row.key,
        documentTitle: row.documentTitle,
        section: row.section,
        kind: row.kind,
        summary: row.summary,
        text: row.text,
        method: 'type_map',
        similarity: null,
      });
    }
    for (const row of vectorRows) {
      const existing = merged.get(row.key);
      if (existing) {
        existing.method = 'both';
        existing.similarity = row.similarity;
      } else {
        merged.set(row.key, {
          key: row.key,
          documentTitle: row.documentTitle,
          section: row.section,
          kind: row.kind,
          summary: row.summary,
          text: row.text,
          method: 'vector',
          similarity: row.similarity,
        });
      }
    }

    const methodRank = { both: 0, type_map: 1, vector: 2 } as const;
    const candidates = [...merged.values()]
      .sort((a, b) => {
        const mr = methodRank[a.method] - methodRank[b.method];
        if (mr !== 0) return mr;
        const simDiff = (b.similarity ?? -1) - (a.similarity ?? -1);
        if (simDiff !== 0) return simDiff;
        return a.key.localeCompare(b.key);
      })
      .slice(0, MAX_RULE_CANDIDATES);

    if (candidates.length === 0) {
      await transaction(async (tx) => {
        const [locked] = await tx<{ effective_type: string | null }[]>`
          SELECT coalesce(type::text, suggested_type::text) AS effective_type
            FROM complaints
           WHERE id = ${complaintId}
           FOR UPDATE`;
        if (!locked || locked.effective_type !== c.effective_type) return;

        await tx`
          DELETE FROM complaint_rules
           WHERE complaint_id = ${complaintId} AND source = 'ai' AND status = 'suggested'`;
        await tx`
          UPDATE complaints
             SET rule_match_status = 'done', rules_matched_at = now()
           WHERE id = ${complaintId}`;
      });
      return;
    }

    const photoRows = await sql<{ id: string; content_type: string }[]>`
      SELECT id, content_type FROM complaint_photos
       WHERE complaint_id = ${complaintId} AND kind = 'complaint'
       ORDER BY created_at, id`;
    const photos = (await Promise.all(photoRows.map((p) => readPhotoDataUrlSafe(p.id, p.content_type))))
      .filter((url): url is string => url !== null);

    const selection = await selectApplicableRules({
      description: matchText,
      photos,
      typeCode: c.effective_type,
      typeName: c.type_name,
      candidates,
    });

    const candidateByKey = new Map(candidates.map((cand) => [cand.key, cand]));
    await transaction(async (tx) => {
      const [locked] = await tx<{ effective_type: string | null }[]>`
        SELECT coalesce(type::text, suggested_type::text) AS effective_type
          FROM complaints
         WHERE id = ${complaintId}
         FOR UPDATE`;
      if (!locked || locked.effective_type !== c.effective_type) return;

      await tx`
        DELETE FROM complaint_rules
         WHERE complaint_id = ${complaintId} AND source = 'ai' AND status = 'suggested'`;

      for (const s of selection.selected) {
        const cand = candidateByKey.get(s.key);
        if (!cand) continue;
        await tx`
          INSERT INTO complaint_rules (
            complaint_id, rule_key, source, status, candidate_method, similarity, confidence, model, suggested_at
          )
          VALUES (
            ${complaintId}, ${s.key}, 'ai', 'suggested', ${cand.method}, ${cand.similarity},
            ${s.confidence}, ${selection.model}, now()
          )
          ON CONFLICT (complaint_id, rule_key) DO UPDATE
            SET candidate_method = excluded.candidate_method,
                similarity = excluded.similarity,
                confidence = excluded.confidence,
                model = excluded.model,
                suggested_at = excluded.suggested_at,
                updated_at = now()
          WHERE complaint_rules.status = 'suggested'`;
      }

      await tx`
        UPDATE complaints
           SET rule_match_status = 'done',
               rule_match_model = ${selection.model},
               rules_matched_at = now()
         WHERE id = ${complaintId}`;
    });
  } catch (error) {
    console.error('rule matching failed:', error instanceof Error ? error.message : error);
    await sql`
      UPDATE complaints
         SET rule_match_status = 'failed', rules_matched_at = now()
       WHERE id = ${complaintId} AND rule_match_status <> 'done'`;
  }
}

/** Fetches active (`suggested` or `accepted`) verbatim rules for a list of complaints. */
export async function getComplaintRules(caseIds: string[]): Promise<Record<string, ComplaintRuleItem[]>> {
  if (caseIds.length === 0) return {};
  const rows = await db()<(ComplaintRuleItem & { complaint_id: string })[]>`
    SELECT cr.complaint_id::text AS complaint_id,
           r.key AS rule_key,
           r.document AS document_key,
           d.title AS document_title,
           d.text_as_on,
           r.section,
           r.kind::text AS kind,
           r.summary,
           r.text,
           r.pdf_page,
           r.note,
           r.checked,
           cr.source,
           cr.status,
           cr.candidate_method,
           cr.similarity,
           cr.confidence,
           cr.model,
           CASE WHEN u.id IS NOT NULL THEN u.staff_id || ' · ' || u.name ELSE NULL END AS decided_by_label,
           cr.decided_at
      FROM complaint_rules cr
      JOIN rules r ON r.key = cr.rule_key
      JOIN rule_documents d ON d.key = r.document
      LEFT JOIN users u ON u.id = cr.decided_by
     WHERE cr.complaint_id = ANY(${caseIds}::bigint[])
       AND cr.status IN ('suggested', 'accepted')
     ORDER BY (cr.status = 'accepted') DESC, cr.confidence DESC NULLS LAST, r.key ASC`;

  const byCase: Record<string, ComplaintRuleItem[]> = {};
  for (const { complaint_id, ...item } of rows) {
    (byCase[complaint_id] ??= []).push(item);
  }
  return byCase;
}

/** Fetches the full 41-rule catalogue for manual attachment when AI is off or officers add a rule (T1, X12). */
export async function listCatalogueRules(): Promise<CatalogueRuleOption[]> {
  const rows = await db()<CatalogueRuleOption[]>`
    SELECT r.key,
           r.document AS document_key,
           d.title AS document_title,
           r.section,
           r.kind::text AS kind,
           r.summary,
           r.checked,
           ARRAY(SELECT type::text FROM rule_complaint_types WHERE rule = r.key ORDER BY type) AS mapped_types
      FROM rules r
      JOIN rule_documents d ON d.key = r.document
     ORDER BY d.title ASC, r.section ASC, r.key ASC`;
  return [...rows];
}

const ALLOWED_RULE_STATUSES: Record<'complaint_officer' | 'field_officer' | 'ward_officer', readonly string[]> = {
  complaint_officer: ['filed', 'returned', 'on_hold'],
  field_officer: ['assigned', 'approved'],
  ward_officer: ['inspected', 'flagged'],
};

type RuleActor = {
  id: string;
  staffId: string;
  role: Role;
  wards: { code: string }[];
};

function withAuthorizedCase(
  actor: RuleActor,
  caseId: string,
  work: (
    sql: Parameters<Parameters<typeof transaction>[0]>[0],
    c: { tracking_number: string },
  ) => Promise<RuleFormState>,
): Promise<RuleFormState> {
  if (actor.role === 'administrator') return Promise.resolve({ error: 'caseInvalid' });
  if (!/^\d+$/.test(caseId)) return Promise.resolve({ error: 'caseInvalid' });
  const allowedStatuses = ALLOWED_RULE_STATUSES[actor.role];

  return transaction(async (sql) => {
    const [c] = await sql<{ tracking_number: string; status: string; officer_id: string | null }[]>`
      SELECT tracking_number, status::text AS status, officer_id
        FROM complaints
       WHERE id = ${caseId} AND ward::text = ANY(${actor.wards.map((w) => w.code)})
       FOR UPDATE`;
    if (!c || !allowedStatuses.includes(c.status)) return { error: 'caseInvalid' };
    if (actor.role === 'field_officer' && c.officer_id !== actor.id) return { error: 'caseInvalid' };
    return work(sql, c);
  });
}

/** Officer accepts an AI-suggested rule on a case (AI18, D68). */
export function acceptComplaintRule(actor: RuleActor, caseId: string, ruleKey: string, address: string) {
  if (!ruleKey.trim()) return Promise.resolve<RuleFormState>({ error: 'ruleInvalid' });
  return withAuthorizedCase(actor, caseId, async (sql, c) => {
    const [existing] = await sql<{ status: RuleStatus; source: RuleSource; confidence: number | null; model: string | null; document: string; section: string }[]>`
      SELECT cr.status, cr.source, cr.confidence, cr.model, r.document, r.section
        FROM complaint_rules cr
        JOIN rules r ON r.key = cr.rule_key
       WHERE cr.complaint_id = ${caseId} AND cr.rule_key = ${ruleKey}
       FOR UPDATE OF cr`;
    if (!existing || existing.status !== 'suggested') return { error: 'ruleInvalid' };

    await sql`
      UPDATE complaint_rules
         SET status = 'accepted',
             decided_by = ${actor.id},
             decided_at = now(),
             updated_at = now()
       WHERE complaint_id = ${caseId} AND rule_key = ${ruleKey}`;

    await record(sql, {
      actor,
      action: 'rule_accepted',
      target: c.tracking_number,
      new: {
        rule_key: ruleKey,
        document: existing.document,
        section: existing.section,
        was_ai_suggested: existing.source === 'ai',
        ...(existing.confidence !== null && { confidence: existing.confidence }),
        ...(existing.model && { model: existing.model }),
      },
      address,
    });
    return { saved: 'accepted' };
  });
}

/** Officer removes a suggested or accepted rule on a case (AI18, D68). */
export function removeComplaintRule(actor: RuleActor, caseId: string, ruleKey: string, address: string) {
  if (!ruleKey.trim()) return Promise.resolve<RuleFormState>({ error: 'ruleInvalid' });
  return withAuthorizedCase(actor, caseId, async (sql, c) => {
    const [existing] = await sql<{ status: RuleStatus; source: RuleSource; document: string; section: string }[]>`
      SELECT cr.status, cr.source, r.document, r.section
        FROM complaint_rules cr
        JOIN rules r ON r.key = cr.rule_key
       WHERE cr.complaint_id = ${caseId} AND cr.rule_key = ${ruleKey}
       FOR UPDATE OF cr`;
    if (!existing || existing.status === 'removed') return { error: 'ruleInvalid' };

    await sql`
      UPDATE complaint_rules
         SET status = 'removed',
             decided_by = ${actor.id},
             decided_at = now(),
             updated_at = now()
       WHERE complaint_id = ${caseId} AND rule_key = ${ruleKey}`;

    await record(sql, {
      actor,
      action: 'rule_removed',
      target: c.tracking_number,
      old: { status: existing.status },
      new: {
        rule_key: ruleKey,
        document: existing.document,
        section: existing.section,
        was_ai_suggested: existing.source === 'ai',
      },
      address,
    });
    return { saved: 'removed' };
  });
}

/** Officer manually attaches a verbatim rule from the catalogue (T1, X12, D68). */
export function attachManualRule(actor: RuleActor, caseId: string, ruleKey: string, address: string) {
  const cleanKey = ruleKey.trim();
  if (!cleanKey) return Promise.resolve<RuleFormState>({ error: 'ruleInvalid' });
  return withAuthorizedCase(actor, caseId, async (sql, c) => {
    const [rule] = await sql<{ key: string; document: string; section: string }[]>`
      SELECT key, document, section FROM rules WHERE key = ${cleanKey}`;
    if (!rule) return { error: 'ruleInvalid' };

    const [existing] = await sql<{ status: RuleStatus }[]>`
      SELECT status FROM complaint_rules
       WHERE complaint_id = ${caseId} AND rule_key = ${cleanKey}
       FOR UPDATE`;
    if (existing?.status === 'accepted') return { error: 'ruleInvalid' };

    await sql`
      INSERT INTO complaint_rules (complaint_id, rule_key, source, status, decided_by, decided_at)
      VALUES (${caseId}, ${cleanKey}, 'manual', 'accepted', ${actor.id}, now())
      ON CONFLICT (complaint_id, rule_key) DO UPDATE
        SET source = 'manual',
            status = 'accepted',
            decided_by = ${actor.id},
            decided_at = now(),
            updated_at = now()`;

    await record(sql, {
      actor,
      action: 'rule_attached',
      target: c.tracking_number,
      new: {
        rule_key: cleanKey,
        document: rule.document,
        section: rule.section,
      },
      address,
    });
    return { saved: 'attached' };
  });
}

export function handleRuleFormAction(
  actor: RuleActor,
  form: FormData,
  address: string,
): Promise<RuleFormState> {
  const caseId = String(form.get('id') ?? '').trim();
  const ruleKey = String(form.get('ruleKey') ?? '').trim();
  const intent = String(form.get('intent') ?? '').trim();
  if (intent === 'accept') return acceptComplaintRule(actor, caseId, ruleKey, address);
  if (intent === 'remove') return removeComplaintRule(actor, caseId, ruleKey, address);
  if (intent === 'attach') return attachManualRule(actor, caseId, ruleKey, address);
  return Promise.resolve({ error: 'ruleInvalid' });
}
