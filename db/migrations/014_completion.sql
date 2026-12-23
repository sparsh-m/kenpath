-- migrate:up
ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'case_closed';

CREATE TABLE completions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  complaint_id bigint NOT NULL REFERENCES complaints ON DELETE CASCADE,
  officer_id bigint NOT NULL REFERENCES users,
  note text CHECK (length(note) <= 2000),
  -- Hooks for AI9 (before/after improvement check) and W3 (Ward Officer review of flagged completion).
  ai_improvement text CHECK (ai_improvement IN ('improved', 'not_improved', 'cannot_tell')),
  ai_improvement_note text,
  ai_model text,
  ward_decision ward_decision,
  ward_officer_id bigint REFERENCES users,
  ward_reason text CHECK (length(ward_reason) <= 1000),
  ward_decided_at timestamptz,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT completion_ward_decision_complete CHECK ((ward_decision IS NULL) = (ward_decided_at IS NULL))
);
CREATE INDEX completions_complaint_submitted ON completions (complaint_id, submitted_at);

ALTER TABLE complaint_photos
  ADD COLUMN completion_id bigint REFERENCES completions ON DELETE CASCADE;
CREATE INDEX complaint_photos_completion_idx ON complaint_photos (completion_id) WHERE completion_id IS NOT NULL;

GRANT SELECT, INSERT, UPDATE ON completions TO wardpravah_app;

-- migrate:down
REVOKE SELECT, INSERT, UPDATE ON completions FROM wardpravah_app;
DROP INDEX complaint_photos_completion_idx;
ALTER TABLE complaint_photos DROP COLUMN completion_id;
DROP TABLE completions;
-- PostgreSQL cannot remove the added audit_action value.
