-- migrate:up
ALTER TYPE complaint_status ADD VALUE IF NOT EXISTS 'completion_review';

ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'completion_flagged';
ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'completion_accepted';
ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'completion_returned';

ALTER TABLE complaints
  ADD COLUMN completion_return_reason text CHECK (length(completion_return_reason) <= 500);

ALTER TABLE completions
  ADD COLUMN ai_status suggestion_status NOT NULL DEFAULT 'off';

ALTER TABLE complaint_photos
  ADD COLUMN capture_source text NOT NULL DEFAULT 'file_fallback' CHECK (capture_source IN ('in_app_camera', 'file_fallback')),
  ADD COLUMN captured_at timestamptz,
  ADD COLUMN capture_location geometry(Point, 4326),
  ADD COLUMN capture_accuracy_m integer CHECK (capture_accuracy_m IS NULL OR capture_accuracy_m >= 0),
  ADD COLUMN capture_distance_m real CHECK (capture_distance_m IS NULL OR capture_distance_m >= 0),
  ADD COLUMN exif_meta jsonb,
  ADD COLUMN c2pa_present boolean NOT NULL DEFAULT false,
  ADD COLUMN ai_authenticity_flags jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN reused_from_photo_id uuid REFERENCES complaint_photos ON DELETE SET NULL;

CREATE INDEX complaint_photos_sha256_idx ON complaint_photos (sha256);

-- migrate:down
DROP INDEX complaint_photos_sha256_idx;
ALTER TABLE complaint_photos
  DROP COLUMN reused_from_photo_id,
  DROP COLUMN ai_authenticity_flags,
  DROP COLUMN c2pa_present,
  DROP COLUMN exif_meta,
  DROP COLUMN capture_distance_m,
  DROP COLUMN capture_accuracy_m,
  DROP COLUMN capture_location,
  DROP COLUMN captured_at,
  DROP COLUMN capture_source;
ALTER TABLE completions DROP COLUMN ai_status;
ALTER TABLE complaints DROP COLUMN completion_return_reason;
-- PostgreSQL cannot remove the added enum values.
