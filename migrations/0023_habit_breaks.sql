-- „Urlaub & Pause“: a span of days in which habits rest or have a goal of their own (src/habits.js)
-- habits = JSON { habit id: null (rests) | own goal }; habits that are not in it go on as usual. to_day NULL = open end.
CREATE TABLE habit_breaks (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'holiday', -- holiday | sick | pause
  from_day TEXT NOT NULL,
  to_day TEXT,
  habits TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
