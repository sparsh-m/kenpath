-- migrate:up
CREATE EXTENSION IF NOT EXISTS vector;

ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'emergency_referred';

ALTER TABLE complaints
  ADD COLUMN embedding vector(1536),
  ADD COLUMN embedding_model text,
  ADD COLUMN ai_flag_status suggestion_status NOT NULL DEFAULT 'pending',
  ADD COLUMN ai_emergency boolean NOT NULL DEFAULT false,
  ADD COLUMN ai_emergency_reason text CHECK (length(ai_emergency_reason) <= 500),
  ADD COLUMN ai_other_agency boolean NOT NULL DEFAULT false,
  ADD COLUMN ai_other_agency_name text CHECK (length(ai_other_agency_name) <= 100),
  ADD COLUMN ai_other_agency_reason text CHECK (length(ai_other_agency_reason) <= 500),
  ADD COLUMN ai_flag_model text,
  ADD COLUMN ai_flags_checked_at timestamptz,
  ADD COLUMN emergency_referred_at timestamptz,
  ADD COLUMN emergency_referred_by bigint REFERENCES users,
  ADD COLUMN emergency_service text CHECK (length(emergency_service) <= 100),
  ADD COLUMN emergency_note text CHECK (length(emergency_note) <= 500);

CREATE INDEX complaints_embedding_hnsw_idx
  ON complaints USING hnsw (embedding vector_cosine_ops)
  WHERE embedding IS NOT NULL;

CREATE INDEX complaints_location_gist_idx
  ON complaints USING gist ((location::geography));

-- Likely duplicate candidates detected on intake (AI3) and queried by prio (AI15) & rep (AI10/W4).
CREATE TABLE complaint_duplicate_candidates (
  complaint_id bigint NOT NULL REFERENCES complaints ON DELETE CASCADE,
  candidate_id bigint NOT NULL REFERENCES complaints ON DELETE CASCADE,
  similarity real CHECK (similarity IS NULL OR (similarity >= -1 AND similarity <= 1)),
  distance_m real NOT NULL CHECK (distance_m >= 0),
  match_method text NOT NULL CHECK (match_method IN ('vector_spatial', 'spatial_type')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (complaint_id, candidate_id),
  CHECK (complaint_id <> candidate_id)
);

CREATE INDEX complaint_dup_candidates_cand_idx
  ON complaint_duplicate_candidates (candidate_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON complaint_duplicate_candidates TO wardpravah_app;

-- migrate:down
REVOKE SELECT, INSERT, UPDATE, DELETE ON complaint_duplicate_candidates FROM wardpravah_app;
DROP TABLE complaint_duplicate_candidates;
DROP INDEX complaints_location_gist_idx;
DROP INDEX complaints_embedding_hnsw_idx;
ALTER TABLE complaints
  DROP COLUMN emergency_note,
  DROP COLUMN emergency_service,
  DROP COLUMN emergency_referred_by,
  DROP COLUMN emergency_referred_at,
  DROP COLUMN ai_flags_checked_at,
  DROP COLUMN ai_flag_model,
  DROP COLUMN ai_other_agency_reason,
  DROP COLUMN ai_other_agency_name,
  DROP COLUMN ai_other_agency,
  DROP COLUMN ai_emergency_reason,
  DROP COLUMN ai_emergency,
  DROP COLUMN ai_flag_status,
  DROP COLUMN embedding_model,
  DROP COLUMN embedding;
-- PostgreSQL cannot remove the added audit_action value.
