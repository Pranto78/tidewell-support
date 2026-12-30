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
  guest_hash text UNIQUE NOT NULL,
  state jsonb NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  chat uuid NOT NULL REFERENCES conversations ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user','assistant')),
  body text NOT NULL, source text,
  input_tokens integer NOT NULL DEFAULT 0, output_tokens integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_history ON messages(chat,id);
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
  UNIQUE(technician,visit_day,window_label,place),
  CHECK ((order_id IS NULL) <> (chat IS NULL))
);
CREATE TABLE IF NOT EXISTS request_limits (
  bucket text PRIMARY KEY, since timestamptz NOT NULL DEFAULT now(), hits int NOT NULL DEFAULT 1
);
CREATE SEQUENCE IF NOT EXISTS model_call_count;
