-- a repeating task moved for one day in the plan: the time it goes back to when it is done ('-' = no time); NULL = not moved
ALTER TABLE tasks ADD COLUMN usual_time TEXT;
