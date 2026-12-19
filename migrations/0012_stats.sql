-- Statistics & monthly "Wrapped": keep enough context on each completion, even if the task is deleted later.
ALTER TABLE completions ADD COLUMN project_id TEXT;
ALTER TABLE completions ADD COLUMN priority INTEGER;
ALTER TABLE completions ADD COLUMN deadline TEXT;
ALTER TABLE completions ADD COLUMN task_created_at TEXT;
ALTER TABLE completions ADD COLUMN recurring INTEGER NOT NULL DEFAULT 0;

UPDATE completions SET
  project_id = (SELECT project_id FROM tasks WHERE tasks.id = completions.task_id),
  priority = (SELECT priority FROM tasks WHERE tasks.id = completions.task_id),
  deadline = (SELECT deadline FROM tasks WHERE tasks.id = completions.task_id),
  task_created_at = (SELECT created_at FROM tasks WHERE tasks.id = completions.task_id),
  recurring = COALESCE((SELECT recurrence IS NOT NULL FROM tasks WHERE tasks.id = completions.task_id), 0)
WHERE project_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_completions_task ON completions (task_id);
