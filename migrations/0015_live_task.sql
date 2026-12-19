-- iOS-App: Aufgabe auf dem Sperrbildschirm (Live Activity "TaskAttributes") – eigenes Push-to-Start-Token je Gerät.
ALTER TABLE native_devices ADD COLUMN la_task_token TEXT;
