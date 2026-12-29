CREATE TABLE interactions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ip text NOT NULL,
  occurred_at bigint NOT NULL,
  type text COLLATE "C" NOT NULL,
  path text NOT NULL,
  section text COLLATE "C",
  target text COLLATE "C",
  user_agent text,
  referer text COLLATE "C",
  visitor_uuid text COLLATE "C",
  event_ref text NOT NULL UNIQUE
);
CREATE INDEX interactions_time ON interactions (occurred_at DESC, id DESC);
CREATE INDEX interactions_type_time ON interactions (type, occurred_at DESC, id DESC);
CREATE INDEX interactions_section_time ON interactions (section, occurred_at DESC, id DESC);
CREATE INDEX interactions_visitor_time ON interactions (visitor_uuid, occurred_at DESC, id DESC) WHERE visitor_uuid IS NOT NULL;

CREATE TABLE interaction_receipts (
  event_uuid text PRIMARY KEY,
  accepted_at bigint NOT NULL
);
CREATE INDEX interaction_receipts_time ON interaction_receipts (accepted_at);

CREATE TABLE interaction_sessions (
  token_hash text PRIMARY KEY,
  expires_at timestamptz NOT NULL
);
CREATE INDEX interaction_sessions_expiry ON interaction_sessions (expires_at);

CREATE TABLE interaction_rate_limits (
  window_end bigint NOT NULL,
  scope text NOT NULL,
  client_hash text NOT NULL,
  used integer NOT NULL CHECK (used > 0),
  PRIMARY KEY (window_end, scope, client_hash)
);

CREATE TABLE interaction_maintenance (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  next_run timestamptz NOT NULL DEFAULT '-infinity'
);
INSERT INTO interaction_maintenance DEFAULT VALUES;

CREATE TABLE interaction_sqlite_import (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  fingerprint text NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
