# To-Do

Persönliche To-Do-App (nur für den Besitzer) auf Cloudflare Workers.

- **Aufbau wie Things 3:** Inbox, Overview (Daily Missions der Woche, Termine als Zeitachse, Fortschritt, Fokus, angepinnte Aufgabe), Heute (mit zwei Daily Missions, Tagesauslastung, „Heute Abend“ und Google-Terminen), Geplant (mit „Woche im Blick“), Jederzeit, Logbuch (mit Statistik); Bereiche → Projekte → Überschriften; Checklisten
- **Funktionen wie Todoist:** Priorität 1–4, Tags, Filter, Suche, Deadlines, Dauer, Wiederholungen, Erinnerungen
- **Eine Leiste für Suche und Neu:** unten tippen, um zu suchen – nichts gefunden? ↵ legt die Aufgabe an
- **Schnelleingabe:** „Zahnarzt morgen 15 Uhr p1 #Privat @telefon 15min“, „heute abend“, „irgendwann“, „jeden Montag“ – auch per Sprache
- **Erinnerungen:** Pushover (native App, optional mit Notfall-Alarm bis zur Bestätigung) und Web-Push mit Wiederholversuchen und Geräte-Status (iPhone/iPad als Home-Bildschirm-App, PC), Standort per iOS-Kurzbefehl
- **Statistik (im Logbuch):** erledigte Aufgaben pro Tag, Woche, Monat, Jahr und Projekt, dazu Fokuszeit; monatliches „NTD’s Wrapped“ (inkl. Fokuszeit) am 1. um 9 Uhr
- **Fokus-Modus:** Pomodoro-Timer mit Aufgabe, eigener Fokus-Screen, Pushover am Ende jeder Phase
- **Offline:** Anlegen und Abhaken ohne Netz, Abgleich danach
- **iOS-App (TestFlight):** native Hülle mit echter Live Activity / Dynamic Island für den Fokus-Timer, Mitteilungen mit „Erledigt“/„Später“, Widgets „Heute“ und „Fokus“, Aufgabe auf dem Sperrbildschirm anpinnen; gebaut auf GitHub Actions ohne Mac (`ios/`)
- **Claude:** MCP-Server unter `/mcp` mit OAuth (Google-Login des Besitzers)

Einrichtung: siehe [SETUP.md](SETUP.md).

## Aufbau

| Pfad | Inhalt |
|---|---|
| `src/index.js` | Einstieg, Routing, OAuth für Claude |
| `src/api.js` | REST-API der Web-App |
| `src/mcp.js` | MCP-Server (Tools für Claude) |
| `src/tasks.js` | Datenlogik, Wiederholungen, Erinnerungsplanung |
| `src/notify.js` | Cron-Versand, Standort-Webhook |
| `src/push.js` | Web Push (VAPID + Verschlüsselung) |
| `src/pushover.js` | Pushover-Anbindung |
| `src/stats.js` | Statistik und Monatsrückblick |
| `src/focus.js` | Fokus-Modus (Pomodoro) |
| `src/native.js`, `src/apns.js` | iOS-App: Anmeldung, Apple Push, Live Activity, Widgets |
| `src/google.js` | Google Login, Kalender |
| `public/` | Oberfläche (PWA) |
| `ios/` | Native iOS-App (SwiftUI, XcodeGen) |
| `migrations/` | D1-Datenbankschema |
