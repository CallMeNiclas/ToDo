-- Pushover as an additional, native delivery channel (iPhone/iPad app).
-- Web push devices can be muted when Pushover takes over (they still get a fallback if Pushover fails).
ALTER TABLE push_subscriptions ADD COLUMN muted INTEGER NOT NULL DEFAULT 0;

-- receipts of "emergency" messages (repeat until acknowledged), cancelled when the task is done
CREATE TABLE IF NOT EXISTS pushover_receipts (
  receipt TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pushover_receipts_task ON pushover_receipts (task_id);
