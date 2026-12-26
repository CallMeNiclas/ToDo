-- longest streak of a habit; NULL = not worked out yet (src/habits.js does that on the next read)
ALTER TABLE habit_items ADD COLUMN best INTEGER;
