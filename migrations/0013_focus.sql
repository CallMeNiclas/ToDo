-- Fokus-Modus: jede Fokus-Phase (voll oder abgebrochen) für Statistik & Aufgaben-Summen.
-- Der laufende Timer selbst liegt als JSON im Setting 'focus' (eine Sitzung, geräteübergreifend).
CREATE TABLE IF NOT EXISTS focus_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id TEXT,
  title TEXT,
  seconds INTEGER NOT NULL,
  completed INTEGER NOT NULL DEFAULT 0,
  ended_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_focus_log_ended ON focus_log (ended_at);
CREATE INDEX IF NOT EXISTS idx_focus_log_task ON focus_log (task_id);
