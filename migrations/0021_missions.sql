-- Daily Missions: the day a task is one of (at most) two missions for. Rules: public/js/rules.js, set in src/tasks.js.
ALTER TABLE tasks ADD COLUMN mission TEXT;
CREATE INDEX IF NOT EXISTS idx_tasks_mission ON tasks (mission) WHERE mission IS NOT NULL;
-- kept with the completion: done missions still count for their day, also those of recurring and deleted tasks
ALTER TABLE completions ADD COLUMN mission TEXT;
CREATE INDEX IF NOT EXISTS idx_completions_mission ON completions (mission) WHERE mission IS NOT NULL;
