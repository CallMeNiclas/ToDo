-- „Notizen“ (daily notes): loose points of a day that are not tasks yet. Rules in src/notes.js.
CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  day TEXT NOT NULL,                   -- the page it is on (local date)
  text TEXT NOT NULL,
  who TEXT NOT NULL DEFAULT 'nic',     -- nic | claude
  status TEXT NOT NULL DEFAULT 'open', -- open | done | dropped | task | project (turned into one)
  ref_id TEXT,                         -- that task or project …
  ref_title TEXT,                      -- … and its name, for when it is deleted
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  closed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_notes_day ON notes (day);
CREATE INDEX IF NOT EXISTS idx_notes_open ON notes (day) WHERE status = 'open';
