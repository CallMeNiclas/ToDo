-- History of a task: who created it and when, every move to another day, automatic priority changes.
-- who = nic | claude | auto; kind = create | move | prio; old/new = dates or priorities. tasks.postponed (0018) holds the number of moves.
CREATE TABLE task_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id TEXT NOT NULL,
  at TEXT NOT NULL,                          -- UTC
  who TEXT NOT NULL,
  kind TEXT NOT NULL,
  old TEXT,
  new TEXT
);
CREATE INDEX idx_task_log_task ON task_log (task_id, id);
