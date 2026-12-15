-- NTD's rebuild: Things-style structure + reliable push. Existing data stays untouched.

-- Headings inside projects (Things "Überschriften" / Todoist sections)
CREATE TABLE IF NOT EXISTS headings (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_headings_project ON headings (project_id, sort);

-- "When" like Things: evening part of today, someday list
ALTER TABLE tasks ADD COLUMN evening INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tasks ADD COLUMN someday INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tasks ADD COLUMN heading_id TEXT REFERENCES headings(id) ON DELETE SET NULL;

-- project notes (Things shows them under the project title)
ALTER TABLE projects ADD COLUMN notes TEXT NOT NULL DEFAULT '';

-- saved filters (Todoist)
CREATE TABLE IF NOT EXISTS filters (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  query TEXT NOT NULL DEFAULT '{}',
  color TEXT NOT NULL DEFAULT '#3478f6',
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- push reliability: per-device health, retries, delivery log
ALTER TABLE push_subscriptions ADD COLUMN last_seen TEXT;
ALTER TABLE push_subscriptions ADD COLUMN last_ok TEXT;
ALTER TABLE push_subscriptions ADD COLUMN last_error TEXT;
ALTER TABLE push_subscriptions ADD COLUMN fail_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE notifications ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE notifications ADD COLUMN delivered INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS push_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  title TEXT NOT NULL DEFAULT '',
  devices INTEGER NOT NULL DEFAULT 0,
  ok INTEGER NOT NULL DEFAULT 0,
  detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_push_log_at ON push_log (at);
CREATE INDEX IF NOT EXISTS idx_tasks_open_proj ON tasks (completed_at, project_id);
