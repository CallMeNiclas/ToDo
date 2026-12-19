-- "Irgendwann" entfällt: alle Irgendwann-Aufgaben landen in "Jederzeit".
-- Sicherung der betroffenen IDs, falls die Liste zurückkommen soll.
CREATE TABLE IF NOT EXISTS someday_backup_2026_12 AS SELECT id FROM tasks WHERE someday = 1;
UPDATE tasks SET someday = 0 WHERE someday = 1;
