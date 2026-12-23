-- migrate:up
ALTER TABLE ward_reviews
  ADD COLUMN ai_status suggestion_status NOT NULL DEFAULT 'off',
  ADD COLUMN ai_generated_at timestamptz;

-- migrate:down
ALTER TABLE ward_reviews
  DROP COLUMN ai_generated_at,
  DROP COLUMN ai_status;
