// CLI backfill for rule catalogue embeddings (`rules.embedding`, D55, D65).
//   docker compose exec web node scripts/embed-rules.mjs [--force]
import postgres from 'postgres';

const EMBEDDING_DIM = 1536;
const BATCH_SIZE = 5;
const DEFAULT_BASE_URL = 'https://openrouter.ai/api/v1';
const DEFAULT_EMBEDDING_MODEL = 'openai/text-embedding-3-small';

const apiKey = process.env.OPENROUTER_API_KEY?.trim();
if (!apiKey) {
  console.error('OPENROUTER_API_KEY is not set.');
  process.exit(1);
}

const force = process.argv.includes('--force');
const baseUrl = (process.env.OPENROUTER_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
const model = process.env.EMBEDDING_MODEL || DEFAULT_EMBEDDING_MODEL;
const sql = postgres(process.env.DATABASE_URL);

async function embedOne(input) {
  const res = await fetch(`${baseUrl}/embeddings`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(20_000),
    body: JSON.stringify({ model, input }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error(`OpenRouter /embeddings ${res.status}: ${err?.error?.message ?? res.statusText}`);
  }
  const data = await res.json();
  const vec = data?.data?.[0]?.embedding;
  if (!Array.isArray(vec) || vec.length !== EMBEDDING_DIM) {
    throw new Error(`unexpected embedding shape (expected ${EMBEDDING_DIM})`);
  }
  return { vector: vec, model: data.model ?? model };
}

try {
  const rows = force
    ? await sql`
        SELECT r.key, d.title AS document_title, r.section, r.kind::text AS kind, r.summary, r.text
          FROM rules r JOIN rule_documents d ON d.key = r.document
         ORDER BY r.key`
    : await sql`
        SELECT r.key, d.title AS document_title, r.section, r.kind::text AS kind, r.summary, r.text
          FROM rules r JOIN rule_documents d ON d.key = r.document
         WHERE r.embedding IS NULL
         ORDER BY r.key`;

  let updated = 0;
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const batch = rows.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(
      batch.map(async (r) => {
        const text = `${r.document_title} | Section ${r.section} (${r.kind}) | ${r.summary}\n${r.text}`;
        const emb = await embedOne(text);
        return { key: r.key, emb };
      }),
    );
    for (const { key, emb } of results) {
      const vecLiteral = `[${emb.vector.join(',')}]`;
      await sql`
        UPDATE rules
           SET embedding = ${vecLiteral}::vector,
               embedding_model = ${emb.model},
               embedded_at = now()
         WHERE key = ${key}`;
      updated += 1;
    }
  }
  console.log(`Embedded ${updated} rule(s).`);
} finally {
  await sql.end();
}
