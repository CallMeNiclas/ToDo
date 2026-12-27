-- The water habit gets the new icon: a glass that fills up with every entry (public/js/icons.js, „glass“).
UPDATE habit_items SET icon = 'glass' WHERE kind = 'number' AND lower(name) LIKE '%wasser%';
