# NTD's – Übergabe für neue Chats

Persönliche To-Do-App von Niclas („Nic“), gebaut mit Claude. Kommunikation: Deutsch, direkt & knapp.
Wenn ein neuer Chat startet: diese Datei lesen, dann `README.md` / `SETUP.md` nur bei Bedarf.

## Links
- App: https://todo.hinske-niclas.workers.dev
- Claude-Connector (MCP): https://todo.hinske-niclas.workers.dev/mcp
- Repo: https://github.com/CallMeNiclas/ToDo (Branch `main`, Push = automatischer Deploy über Cloudflare Workers Builds, `npm run deploy` inkl. D1-Migrationen)

## Stack
- Cloudflare Worker (`src/`), statische PWA (`public/`, Vanilla JS, kein Build), D1 (`todo-db`), KV (`OAUTH_KV`), Cron jede Minute, Smart Placement
- Login: Google OAuth, nur `hinske.niclas@gmail.com`. Secrets in Cloudflare: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- Google-App veröffentlicht (unverifiziert), Scope für Kalender wird genutzt
- Zeitzone Europe/Berlin

## Konzept (seit 12/2026: Neuaufbau „Things 3 + Todoist“)
- **Struktur wie Things 3:** Eingang, Heute (inkl. „Heute Abend“), Geplant, Jederzeit, Irgendwann, Logbuch; Bereiche (`projects.is_main=1`) → Projekte (`parent_id`) → Überschriften (`headings`); Checklisten = Unteraufgaben (1 Ebene)
- **„Wann“:** `due_date` (+ `evening=1` für Heute Abend), `someday=1` für Irgendwann, kein Datum = Jederzeit. Deadline separat (`deadline`)
- **Todoist-Funktionen:** Priorität 1–4, Tags, Schnelleingabe in natürlicher Sprache (+ „heute abend“, „irgendwann“), Wiederholungen, Erinnerungen, Dauer, gespeicherte Filter (`filters`), Suche
- **Fokus-Modus (Pomodoro):** `#/focus`, eigener Vollbild-Screen auf dem iPhone, Seite auf iPad/PC. Start aus der Aufgabenkarte (Timer-Symbol) oder ohne Aufgabe mit Auswahl/Neuanlage. Eine Sitzung für alle Geräte als JSON im Setting `focus`; Phasen Fokus → kurze/lange Pause (Einstellungen `focus_min`, `short_min`, `long_min`, `long_every`, `auto_break`). Phasenende verarbeitet der Cron sekundengenau (wartet im Lauf bis `ends_at`) bzw. die App beim Countdown-Ende; Compare-and-set verhindert doppelte Pushover-Nachrichten. Runden in `focus_log`. Live-Aktivität nur über iOS-Kurzbefehl (`focus_shortcut`, startet Uhr-Timer) – echte Live Activities bräuchten eine native App
- **Such- und Eingabeleiste unten (alle Geräte):** ersetzt Plus-Knopf und Suche. Tippen = Live-Suche (Listen + offene Aufgaben, Treffer öffnet `#/task/<id>`); ↵ oder + legt den Text als neue Aufgabe an (Schnelleingabe-Syntax, Kontext der aktuellen Liste). Tasten `n`, `q`, `/` fokussieren sie. iPhone/iPad: Leiste wandert per `visualViewport` über die Tastatur. Einstellungen-Zahnrad oben neben „NTD’s“. Heute-Symbol = Kalenderblatt mit Tagesdatum (`P.today`)
- **Behalten aus alter Version:** Offline-Modus (Queue für Anlegen/Abhaken, idempotente Client-IDs), Spracheingabe, Google-Kalender in Heute/Geplant, Standort-Erinnerungen (iOS-Kurzbefehl → `/hooks/location`)
- **Pushover (empfohlen für iPhone/iPad):** Nic trägt User Key + API Token in den Einstellungen ein (gespeichert in D1-Setting `pushover`, nie im Bootstrap). Läuft parallel zu Web-Push; beim Verbinden werden iPhone/iPad-Web-Push-Geräte stumm geschaltet (`push_subscriptions.muted`) und bekommen nur bei Pushover-Ausfall Ersatz. Priorität: Deadline/Standort = hoch, P1 = Einstellung `pushover_p1` (normal/hoch/Notfall – Notfall wiederholt alle 2 Min. bis bestätigt, wird beim Abhaken/Löschen über `pushover_receipts` abgebrochen). Lokal testen mit `PUSHOVER_API` in `.dev.vars` gegen einen Mock
- **Statistik & Wrapped:** Seite „Statistik“ (`#/stats`): erledigt heute/Woche/Monat/Jahr, Verlauf (Tage/Wochen/Monate/Jahre), nach Projekt, Wochentag/Tageszeit, Fokuszeit (heute/Woche/Monat/gesamt, Verlauf, Aufgaben mit der meisten Fokuszeit, aus `focus_log`). Grundlage ist die Tabelle `completions` (ein Eintrag je Abhaken, auch je Wiederholung; Rückgängig löscht den letzten Eintrag). Aggregation per SQL in D1 (CPU-Limit), lokale Zeit über Zeitzonen-Segmente (`src/stats.js`). Monatsrückblick „NTD’s Wrapped“ als Story (`#/wrapped/YYYY-MM`); der Cron schickt am 1. um 09:00 (Berlin) einmalig eine Push/Pushover-Nachricht für den Vormonat (Setting `wrapped_announced`), nur wenn etwas erledigt oder mindestens 1 Min. fokussiert wurde. Das Wrapped hat zwei Fokus-Slides (Fokuszeit mit Runden, Aufgaben mit der meisten Fokuszeit); `get_stats` liefert auch Fokus-Minuten
- **Push (zuverlässig):** Cron claimt fällige Einträge (`sent_at` als Lease), bis 5 Versuche mit Backoff 2/4/8/16 Min., Geräte werden nur bei 404/410 gelöscht, Gesundheit je Gerät (`last_ok`, `last_error`, `fail_count`), Protokoll `push_log`; App meldet das Gerät bei jedem Start neu an, Service Worker behandelt `pushsubscriptionchange` und setzt das App-Badge

## Dateien
| Datei | Inhalt |
|---|---|
| `src/index.js` | Routing, OAuth-Provider für Claude (`/authorize`, `/oauth/*`), Cron (Erinnerungen, Wrapped, Fokus) |
| `src/api.js` | REST-API (`/api/*`), Bootstrap |
| `src/mcp.js` | MCP-Tools für Claude (Aufgaben, Bereiche/Projekte, Überschriften, Kalender, Orte, Statistik `get_stats`) |
| `src/tasks.js` | Datenlogik, Validierung, Wiederholungen, Erinnerungsplanung, Filter, Settings |
| `src/notify.js` | Versand (Pushover + Web-Push, Ersatz bei Ausfall) mit Retry, Geräte-Status, Protokoll, Standort-Webhook |
| `src/focus.js` | Fokus-Modus: Sitzung, Phasen, Benachrichtigung am Phasenende |
| `src/stats.js` | Statistik, Wrapped-Daten, Wrapped-Ankündigung am Monatsersten |
| `src/pushover.js` | Pushover-API: verbinden/prüfen, senden, Notfall-Quittungen abbrechen |
| `src/google.js` | Google Token, Kalender |
| `src/push.js` | Web Push (VAPID + aes128gcm) |
| `public/js/app.js` | gesamte Oberfläche (Things-Stil, Karten-Editor, Popover, Quick Entry, Such-/Eingabeleiste `omni*`) |
| `public/js/parse.js` | Schnelleingabe-Parser (Deutsch, auch gesprochen) |
| `public/css/app.css` | Styles, hell/dunkel nach System, Mobil: Listen-Startseite + Zurück |
| `public/sw.js` | Service Worker (App-Shell-Cache, Push, Badge, Abo-Erneuerung). Bei UI-Änderungen `ntd-shell-vNN` hochzählen |
| `public/icons/icon-v4.svg` | App-Icon (oranges N-Haken auf Blau); PNGs neu erzeugen mit `node scripts/icons.cjs` |
| `migrations/` | D1-Schema, fortlaufend nummeriert (0010 = Neuaufbau, 0011 = Pushover, 0012 = Statistik, 0013 = Fokus) |

## Nics Daten
- Bereich `🛋️fundus7` mit Projekten; `🫡Nic` (Privat)
- Geräte: iPhone 18 Pro Max, iPad Pro M4 13", Windows-PC. Große Touch-Ziele, kein Zoomen.

## Arbeitsweise
- Lokal: `.dev.vars` mit `DEV_LOGIN=1`, `npx wrangler d1 migrations apply todo-db --local`, `npx wrangler dev`, Login über `/auth/dev`
- Tests: `node scripts/test-mcp.mjs` (Connector inkl. OAuth), Playwright-Screenshots
- Vor dem Push: `npx wrangler deploy --dry-run`, Service-Worker-Version hochzählen
- `/api/bootstrap` = ein `DB.batch`; kein `new Intl.DateTimeFormat` in Schleifen

## Entfernt
11/2026: Apple Health, Gewohnheiten/Streaks, Hintergrundbilder. 12/2026: Dashboard, Fokus-Modus Arbeit/Privat, Fokus-Timer, Mail bei Prio 1.
Alte Tabellen/Spalten bleiben liegen, werden nicht genutzt.
