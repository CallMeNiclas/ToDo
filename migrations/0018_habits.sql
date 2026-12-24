-- Habits. goals = JSON [{from, goal}]: a new goal counts from that day on, older days keep theirs.
-- run / run_end: length and last day (or Monday of the last week) of the latest streak, refreshed on every entry.
CREATE TABLE habit_items (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT 'habits',
  category TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#2fa858',
  kind TEXT NOT NULL DEFAULT 'check',        -- check | number | focus
  period TEXT NOT NULL DEFAULT 'day',        -- day | week
  goals TEXT NOT NULL DEFAULT '[]',
  unit TEXT NOT NULL DEFAULT '',
  times TEXT NOT NULL DEFAULT '[]',          -- reminders: local "HH:MM"
  days TEXT NOT NULL DEFAULT '[]',           -- weekdays for reminders (1 = Monday), empty = every day
  focus_min INTEGER,                         -- check/number: optional focus timer
  in_today INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  start_day TEXT NOT NULL,
  run INTEGER NOT NULL DEFAULT 0,
  run_end TEXT,
  last_slot TEXT NOT NULL DEFAULT '',        -- last reminder handled: "YYYY-MM-DDTHH:MM"
  snooze_at TEXT,                            -- UTC: remind once more ("Später")
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE habit_days (
  habit_id TEXT NOT NULL,
  day TEXT NOT NULL,                         -- local date
  value REAL NOT NULL DEFAULT 0,             -- check: 0/1, number: total of the day, focus: minutes
  focus_sec INTEGER NOT NULL DEFAULT 0,
  done_at TEXT,                              -- UTC, when the day's goal was reached
  PRIMARY KEY (habit_id, day)
);
CREATE INDEX idx_habit_days_day ON habit_days (day);

ALTER TABLE focus_log ADD COLUMN habit_id TEXT;
-- how often a task was moved to a later day (suggests turning it into a habit)
ALTER TABLE tasks ADD COLUMN postponed INTEGER NOT NULL DEFAULT 0;

INSERT INTO habit_items (id, name, icon, category, color, kind, goals, unit, times, sort, start_day) VALUES
  ('steps', 'Schritte', 'shoe', 'Bewegung', '#2fa858', 'number', '[{"from":"2026-12-24","goal":8000}]', 'Schritte', '["12:00","17:00","20:30"]', 1, '2026-12-24'),
  ('ag1', 'AG1', 'drink', 'Supplements', '#d9781c', 'check', '[{"from":"2026-12-24","goal":1}]', '', '["09:00","13:00","18:00"]', 2, '2026-12-24');
