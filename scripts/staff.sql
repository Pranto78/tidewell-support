CREATE TABLE IF NOT EXISTS staff_users (
  id smallint PRIMARY KEY CHECK (id = 1),
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  window_start timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS staff_sessions (
  token_hash text PRIMARY KEY,
  staff_id smallint NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
  last_seen timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
