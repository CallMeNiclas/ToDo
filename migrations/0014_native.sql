-- Native iOS-App: angemeldete Geräte (Token als SHA-256-Hash) und laufende Live Activities.
CREATE TABLE IF NOT EXISTS native_devices (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  name TEXT,
  model TEXT,
  app_version TEXT,
  apns_token TEXT,
  apns_env TEXT NOT NULL DEFAULT 'production',
  la_start_token TEXT,
  la_enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  last_seen TEXT,
  last_ok TEXT,
  last_error TEXT
);

-- Eine Zeile je Gerät und Fokus-Sitzung. push_token NULL = Start per Push verschickt, Token noch nicht gemeldet; '' = vom Nutzer weggewischt.
CREATE TABLE IF NOT EXISTS live_activities (
  device_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  push_token TEXT,
  started_at TEXT NOT NULL,
  PRIMARY KEY (device_id, session_id)
);
