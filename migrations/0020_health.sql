-- Apple Health: what the iPhone reports per day. Reaches the habits only by the rules in src/health.js.
CREATE TABLE health_days (
  kind TEXT NOT NULL,                        -- steps | sleep
  day TEXT NOT NULL,                         -- local date; a night belongs to the day of getting up
  value REAL NOT NULL,                       -- steps, or minutes asleep
  span TEXT,                                 -- sleep: "22:58–06:46"
  PRIMARY KEY (kind, day)
);
-- opts: sleep { wake, wake_we, remind, cal } · steps { sync: "23:30", sync_from }
ALTER TABLE habit_items ADD COLUMN opts TEXT NOT NULL DEFAULT '{}';
-- note: sleep "22:58–06:46" ("m…" = corrected by hand) · steps "health" = raised by the sync, "m" = changed by hand after that
ALTER TABLE habit_days ADD COLUMN note TEXT;
UPDATE habit_items SET opts = '{"sync":"23:30","sync_from":"2026-12-25"}' WHERE id = 'steps';
