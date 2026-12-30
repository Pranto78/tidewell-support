CREATE TABLE IF NOT EXISTS documents (
  source text PRIMARY KEY,
  body text NOT NULL
);
CREATE TABLE IF NOT EXISTS orders (
  id text PRIMARY KEY, status text NOT NULL, last_four text, fallback_email text,
  visit_day date, window_label text
);
CREATE TABLE IF NOT EXISTS conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guest_hash text NOT NULL,
  state jsonb NOT NULL DEFAULT '{}',
  last_seen bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  chat uuid NOT NULL REFERENCES conversations ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user','assistant','staff')),
  body text NOT NULL, source text,
  input_tokens integer NOT NULL DEFAULT 0, output_tokens integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_history ON messages(chat,id);
-- Upgrade older databases. guest_hash identifies a browser, which can hold many chats.
ALTER TABLE conversations DROP CONSTRAINT IF EXISTS conversations_guest_hash_key;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS last_seen bigint NOT NULL DEFAULT 0;
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_role_check;
ALTER TABLE messages ADD CONSTRAINT messages_role_check CHECK (role IN ('user','assistant','staff'));
CREATE INDEX IF NOT EXISTS browser_chats ON conversations(guest_hash,updated_at DESC);
CREATE TABLE IF NOT EXISTS handoffs (
  chat uuid PRIMARY KEY REFERENCES conversations ON DELETE CASCADE,
  reason text NOT NULL, summary text NOT NULL, contact text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id text UNIQUE REFERENCES orders,
  chat uuid REFERENCES conversations ON DELETE CASCADE,
  technician text NOT NULL, visit_day date NOT NULL, window_label text NOT NULL,
  place smallint NOT NULL CHECK (place IN (1,2)),
  customer jsonb, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((order_id IS NULL) <> (chat IS NULL))
);
-- Keep cancelled visits for staff without occupying a technician's slot.
ALTER TABLE visits ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
ALTER TABLE visits ADD COLUMN IF NOT EXISTS reschedules smallint NOT NULL DEFAULT 0 CHECK (reschedules BETWEEN 0 AND 2);
CREATE UNIQUE INDEX IF NOT EXISTS active_visit_slot ON visits(technician,visit_day,window_label,place)
  WHERE cancelled_at IS NULL;
ALTER TABLE visits DROP CONSTRAINT IF EXISTS visits_technician_visit_day_window_label_place_key;

CREATE TABLE IF NOT EXISTS request_limits (
  bucket text PRIMARY KEY, since timestamptz NOT NULL DEFAULT now(), hits int NOT NULL DEFAULT 1
);
CREATE SEQUENCE IF NOT EXISTS model_call_count;

CREATE TABLE IF NOT EXISTS ai_config (
  id smallint PRIMARY KEY CHECK (id = 1),
  model text NOT NULL CHECK (model IN ('openai/gpt-oss-120b','openai/gpt-oss-20b')),
  encrypted_key bytea
);
