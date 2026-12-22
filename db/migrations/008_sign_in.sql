-- migrate:up
ALTER TABLE users
  ADD COLUMN failed_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN reset_required boolean NOT NULL DEFAULT false,
  ADD COLUMN must_change_password boolean NOT NULL DEFAULT false;

-- One row per sign-in. It ends at expires_at, however often its tokens are renewed.
CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE INDEX ON sessions (user_id);

-- Only hashes are stored. A used token that comes back revokes its session.
CREATE TABLE refresh_tokens (
  token_hash bytea PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES sessions ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz
);

CREATE TABLE sign_in_failures (
  address text NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON sign_in_failures (address, at);

-- migrate:down
DROP TABLE sign_in_failures, refresh_tokens, sessions;
ALTER TABLE users DROP COLUMN failed_attempts, DROP COLUMN reset_required, DROP COLUMN must_change_password;
