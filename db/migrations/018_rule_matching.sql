-- migrate:up
ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'rule_accepted';
ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'rule_removed';
ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'rule_attached';

ALTER TABLE rules
  ADD COLUMN embedding vector(1536),
  ADD COLUMN embedding_model text,
  ADD COLUMN embedded_at timestamptz;

CREATE INDEX rules_embedding_hnsw_idx
  ON rules USING hnsw (embedding vector_cosine_ops)
  WHERE embedding IS NOT NULL;

ALTER TABLE complaints
  ADD COLUMN rule_match_status suggestion_status NOT NULL DEFAULT 'off',
  ADD COLUMN rule_match_model text,
  ADD COLUMN rules_matched_at timestamptz;

-- Matched civic rules and BMC policies per complaint (X12, AI17, AI18, D12, D64-D68).
CREATE TABLE complaint_rules (
  complaint_id bigint NOT NULL REFERENCES complaints ON DELETE CASCADE,
  rule_key text NOT NULL REFERENCES rules,
  source text NOT NULL CHECK (source IN ('ai', 'manual')),
  status text NOT NULL CHECK (status IN ('suggested', 'accepted', 'removed')),
  candidate_method text CHECK (candidate_method IN ('type_map', 'vector', 'both')),
  similarity real CHECK (similarity IS NULL OR (similarity >= -1 AND similarity <= 1)),
  confidence real CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  model text,
  suggested_at timestamptz,
  decided_by bigint REFERENCES users,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (complaint_id, rule_key)
);

CREATE INDEX complaint_rules_complaint_status_idx
  ON complaint_rules (complaint_id, status);

GRANT SELECT, INSERT, UPDATE ON complaint_rules TO wardpravah_app;
GRANT UPDATE (embedding, embedding_model, embedded_at) ON rules TO wardpravah_app;

-- migrate:down
REVOKE UPDATE (embedding, embedding_model, embedded_at) ON rules FROM wardpravah_app;
REVOKE SELECT, INSERT, UPDATE ON complaint_rules FROM wardpravah_app;
DROP INDEX complaint_rules_complaint_status_idx;
DROP TABLE complaint_rules;
ALTER TABLE complaints
  DROP COLUMN rules_matched_at,
  DROP COLUMN rule_match_model,
  DROP COLUMN rule_match_status;
DROP INDEX rules_embedding_hnsw_idx;
ALTER TABLE rules
  DROP COLUMN embedded_at,
  DROP COLUMN embedding_model,
  DROP COLUMN embedding;
-- PostgreSQL cannot remove the added audit_action values.
