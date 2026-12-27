-- „Notizen“ as a scratch pad: every line can have a page of its own (lines under a line), labels of their own, deleting with a way back. Rules in src/notes.js.
ALTER TABLE notes ADD COLUMN parent_id TEXT;  -- the line this one is written under; `day` is always that of the page the top line is on
ALTER TABLE notes ADD COLUMN labels TEXT;     -- JSON list of names from note_labels, nothing to do with the tags of tasks
ALTER TABLE notes ADD COLUMN deleted_at TEXT; -- gone for the app; really deleted a day later, until then „Rückgängig“ works
CREATE INDEX IF NOT EXISTS idx_notes_parent ON notes (parent_id) WHERE parent_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS note_labels (
  name TEXT PRIMARY KEY COLLATE NOCASE,
  color TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
);
