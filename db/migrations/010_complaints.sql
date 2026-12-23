-- migrate:up
ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'complaint_filed';
ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'type_suggested';

-- One-time codes for citizens. Only the hash is stored.
CREATE TABLE otp_codes (
  phone text PRIMARY KEY CHECK (phone ~ '^\+91[6-9][0-9]{9}$'),
  code_hash bytea NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  sent_at timestamptz NOT NULL DEFAULT now()
);

CREATE TYPE complaint_status AS ENUM ('filed');  -- later steps add the rest
CREATE TYPE suggestion_status AS ENUM ('pending','done','unclear','failed','off');

CREATE TABLE complaints (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tracking_number text NOT NULL UNIQUE,
  citizen_id bigint NOT NULL REFERENCES users,
  status complaint_status NOT NULL DEFAULT 'filed',
  description text CHECK (length(description) <= 1000),
  location geometry(Point, 4326) NOT NULL,
  accuracy_m integer,                    -- NULL when the citizen placed the point on the map
  ward ward_code NOT NULL REFERENCES wards,
  -- Set when the Complaint Officer confirms the type, as the case's own copy.
  type complaint_type_code REFERENCES complaint_types,
  department department_code REFERENCES departments,
  deadline_at timestamptz,
  checklist text[],
  -- What the decision model proposed. It decides nothing.
  suggestion suggestion_status NOT NULL,
  suggested_type complaint_type_code,
  suggestion_confidence real,
  suggestion_model text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON complaints (ward, status);
CREATE INDEX ON complaints (citizen_id, created_at);
CREATE SEQUENCE tracking_numbers;

-- The files are on the app server, named by id.
CREATE TABLE complaint_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complaint_id bigint NOT NULL REFERENCES complaints ON DELETE CASCADE,
  content_type text NOT NULL CHECK (content_type IN ('image/jpeg','image/png')),
  bytes integer NOT NULL,
  sha256 bytea NOT NULL
);
CREATE INDEX ON complaint_photos (complaint_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON otp_codes TO wardpravah_app;
GRANT SELECT, INSERT, UPDATE ON complaints TO wardpravah_app;
GRANT SELECT, INSERT ON complaint_photos TO wardpravah_app;
GRANT USAGE ON SEQUENCE tracking_numbers TO wardpravah_app;

-- migrate:down
DROP TABLE complaint_photos, complaints, otp_codes;
DROP SEQUENCE tracking_numbers;
DROP TYPE suggestion_status, complaint_status;
-- PostgreSQL cannot remove the two audit_action values.
