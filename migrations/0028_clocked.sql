-- Clocked (Arbeitszeit-App): Abgleich mit dem iPhone und Zugriff für Claude. Eigene Tabellen, nichts davon gehört zu NTD's.
-- Das iPhone bleibt das Original; hier liegt der letzte gemeinsame Stand. Die Firmenadresse wird nie übertragen.

-- Je Tag eine Zeile (key = 2027-01-04), dazu key = 'settings'. data NULL = gelöscht. rev steigt mit jeder Änderung.
CREATE TABLE clocked_items (
  key TEXT PRIMARY KEY,
  data TEXT,
  rev INTEGER NOT NULL,
  by TEXT NOT NULL,
  change TEXT,
  changed_at TEXT NOT NULL
);
CREATE INDEX clocked_items_rev ON clocked_items (rev);

-- Was Claude geändert hat, mit dem Stand davor: so lässt es sich zurücknehmen.
CREATE TABLE clocked_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  change TEXT NOT NULL,
  at TEXT NOT NULL,
  key TEXT NOT NULL,
  before TEXT,
  after TEXT,
  text TEXT
);
CREATE INDEX clocked_log_change ON clocked_log (change);

CREATE TABLE clocked_devices (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  name TEXT,
  app_version TEXT,
  tz TEXT,
  push_token TEXT,
  push_env TEXT NOT NULL DEFAULT 'production',
  push_error TEXT,
  created_at TEXT NOT NULL,
  last_seen TEXT
);
