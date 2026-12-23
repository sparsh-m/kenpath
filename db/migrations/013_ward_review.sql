-- migrate:up
ALTER TYPE complaint_status ADD VALUE IF NOT EXISTS 'approved';
ALTER TYPE complaint_status ADD VALUE IF NOT EXISTS 'rejected';
ALTER TYPE complaint_status ADD VALUE IF NOT EXISTS 'closed';

ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'case_approved';
ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'ward_returned';
ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'case_rejected';
ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'flag_closed';
ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'flag_returned';

CREATE TYPE ward_decision AS ENUM ('approved', 'returned', 'rejected', 'flag_closed', 'flag_returned');

ALTER TABLE complaints
  ADD COLUMN ward_return_reason text CHECK (length(ward_return_reason) <= 500),
  ADD COLUMN duplicate_of_id bigint REFERENCES complaints,
  ADD COLUMN closed_at timestamptz,
  ADD CONSTRAINT duplicate_not_self CHECK (duplicate_of_id IS NULL OR duplicate_of_id <> id);

CREATE TABLE ward_reviews (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  complaint_id bigint NOT NULL REFERENCES complaints ON DELETE CASCADE,
  inspection_id bigint REFERENCES inspections,
  ward_officer_id bigint REFERENCES users,
  decision ward_decision,
  reason text CHECK (length(reason) <= 1000),
  order_text text CHECK (length(order_text) <= 4000),
  duplicate_of_id bigint REFERENCES complaints CHECK (duplicate_of_id IS NULL OR duplicate_of_id <> complaint_id),
  -- Hooks for AI7 (case summary & contradictions) and AI8 (Marathi order draft).
  ai_summary text,
  ai_contradictions jsonb,
  ai_order_draft text,
  ai_model text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ward_review_decision_complete CHECK ((decision IS NULL) = (decided_at IS NULL))
);
CREATE UNIQUE INDEX ward_reviews_one_open ON ward_reviews (complaint_id) WHERE decided_at IS NULL;
CREATE INDEX ward_reviews_complaint_decided ON ward_reviews (complaint_id, decided_at);

GRANT SELECT, INSERT, UPDATE ON ward_reviews TO wardpravah_app;

-- migrate:down
REVOKE SELECT, INSERT, UPDATE ON ward_reviews FROM wardpravah_app;
DROP TABLE ward_reviews;
ALTER TABLE complaints
  DROP CONSTRAINT duplicate_not_self,
  DROP COLUMN closed_at,
  DROP COLUMN duplicate_of_id,
  DROP COLUMN ward_return_reason;
DROP TYPE ward_decision;
-- PostgreSQL cannot remove the added enum values.
