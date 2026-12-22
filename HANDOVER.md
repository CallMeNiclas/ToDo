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
- **Struktur wie Things 3:** Inbox, Overview, Heute (inkl. „Heute Abend“), Geplant, Jederzeit, Logbuch (Tabs „Erledigt“/„Statistik“); Bereiche (`projects.is_main=1`) → Projekte (`parent_id`) → Überschriften (`headings`); Checklisten = Unteraufgaben (1 Ebene)
- **„Wann“:** `due_date` (+ `evening=1` für Heute Abend), kein Datum = Jederzeit. „Irgendwann“ wurde 12/2026 in Jederzeit aufgelöst (Migration 0016, IDs gesichert in `someday_backup_2026_12`); Spalte `someday` bleibt, ist immer 0, `when: "someday"` wird als „anytime“ angenommen. Deadline separat (`deadline`)
- **Todoist-Funktionen:** Priorität 1–4, Tags, Schnelleingabe in natürlicher Sprache (+ „heute abend“, „irgendwann“), Wiederholungen, Erinnerungen, Dauer, gespeicherte Filter (`filters`), Suche
- **Updates:** Service Worker liefert die App sofort aus dem Cache und lädt im Hintergrund nach. Offene Tabs prüfen alle 15 Min. auf eine neue Version und laden selbst neu, sobald nichts offen/getippt ist (`reloadIfQuiet`). Bei UI-Änderungen `CACHE` in `public/sw.js` und `?v=` in `index.html` hochzählen
- **Fokus-Modus (Pomodoro):** `#/focus`, eigener Vollbild-Screen auf dem iPhone, Seite auf iPad/PC. Start aus der Aufgabenkarte (Timer-Symbol) oder ohne Aufgabe mit Auswahl/Neuanlage. Eine Sitzung für alle Geräte als JSON im Setting `focus`; Phasen Fokus → kurze/lange Pause (Einstellungen `focus_min`, `short_min`, `long_min`, `long_every`, `auto_break`). Phasenende verarbeitet der Cron sekundengenau (wartet im Lauf bis `ends_at`) bzw. die App beim Countdown-Ende; Compare-and-set verhindert doppelte Pushover-Nachrichten. Runden in `focus_log`. Echte Live Activity in der iOS-App (siehe unten); im Browser/PWA weiter der iOS-Kurzbefehl (`focus_shortcut`, startet Uhr-Timer)
- **Such- und Eingabeleiste unten (alle Geräte):** ersetzt Plus-Knopf und Suche. Tippen = Live-Suche (Listen + offene Aufgaben, Treffer öffnet `#/task/<id>`); ↵ oder + legt den Text als neue Aufgabe an (Schnelleingabe-Syntax, Kontext der aktuellen Liste). Tasten `n`, `q`, `/` fokussieren sie. iPhone/iPad: Leiste wandert per `visualViewport` über die Tastatur. Einstellungen-Zahnrad oben neben „NTD’s“. Heute-Symbol = Kalenderblatt mit Tagesdatum (`P.today`)
- **Aufgabe bearbeiten:** geöffnete Aufgabe zeigt Werte als Chips + beschriftete Schnellknöpfe; „Alle Details“ = Blatt mit der Aufgabe im Kopf und allen Feldern (Priorität, Wann, Deadline 🎯, Erinnerung mit Schnellauswahl, Dauer ⌛, Tags, Checkliste, Ort, Liste, Fokus). Reihenfolge in den Einstellungen (`detail_order`) oder direkt im Blatt („Anpassen“, ziehen). Alle Auswahlfenster zeigen den Aufgabentitel (`popHead`)
- **Overview (`#/overview`, seit 12/2026, hieß bis 22.12. „Übersicht“):** Tagesseite, im Menü bei der Inbox: Fortschritt (erledigt/offen/überfällig), „Als Nächstes“ bzw. „Läuft gerade“, Fokus heute, Top 3, Tagesplan (Google-Termine + Aufgaben mit Uhrzeit, rote Jetzt-Linie), weitere Aufgaben für heute, Deadlines der nächsten 7 Tage, Morgen. Nur Frontend (`viewOverview` in `app.js`), keine eigene API
- **Top 3 (seit 12/2026):** Block oben in „Heute“ und vorne im Widget. Logik in `public/js/top3.js` (läuft in Web-App *und* Worker): Kandidaten = heute/überfällig geplant oder Deadline ≤ 2 Tage; braucht einen Grund (Deadline ≤ 7 Tage, P1–P3 oder Dauer > 60 Min.); Rang Deadline → Prio → große Aufgaben zuerst. Pro Tag anpinnen/entfernen über `POST /api/top3 {action: pin|remove|reset, task_id}` (Setting `top3` = `{date, pin[], skip[]}`, max. 3 Pins)
- **Heute = Kalender + Aufgaben (seit 20.12.2026):** ganztägige Termine als ruhige Zeile unter dem Datum (`alldayHtml`), Top 3 bleibt, darunter „Tagesplan“: Termine mit Uhrzeit und Aufgaben mit Uhrzeit heute in einer Liste nach Zeit (`planItems`/`planHtml`; Termin = farbiger Block, vergangene gedimmt, „läuft“, rote Jetzt-Linie zwischen Vergangenem und Kommendem, verpasste Aufgaben-Uhrzeit rot), danach „Ohne Uhrzeit“, dann „Heute Abend“. Mit Tag-Filter keine Termine. Top-3-Aufgaben erscheinen nicht doppelt im Plan
- **Heute im neuen Look (seit 22.12.2026):** jeder Abschnitt eine Kachel (`.sec.crd`, Helfer `sec()` in `viewToday`): Top 3, Tagesplan, Ohne Uhrzeit, Heute Abend, je mit eigenem Icon (`pin`/`clock`/`clip`/`moon` in `icons.js`). Termine = Blöcke in Kalenderfarbe (`.pl-b`, `--ev`)
- **Aufgabenzeile überall gleich (`rowHtml`):** Titel volle Breite, darunter eine Zeile: Deadline · Zeit · Dauer · Projektname, dann kleine Icons, dann Tag-Pillen. Priorität zeigt nur die Kästchenfarbe (kein Fähnchen). Flächen: Seite `--page` (hell grau), Kacheln `--card`; Hover je nach Untergrund `--hover-page`/`--hover-card`
- **Aufgabe öffnen:** am PC Karte in der Liste mit „Fertig“ (`.c-done`, `data-collapse`) + Esc + Klick daneben; auf dem iPhone/schmal (`isMobile()`) als Blatt von unten (`syncTaskSheet()` nach jedem `render()`, `#tsheet`, z-index 40/41 unter den Auswahl-Popups mit 50) – schließen per Wischen nach unten (`sheetSwipe(el, onClose)`), „Fertig“, Tippen daneben oder Esc; Zeile in der Liste bleibt markiert (`.task.open`)
- **Feedback (seit 20.12.2026):** Abhaken = Kästchen füllt sich in Prio-Farbe, Zeile bleibt 1,4 s (`TICK_MS`, nochmal tippen = zurück), faltet sich dann weg (`leaveAnim`) und erst dann `complete()` (+ Hinweis „Erledigt · Rückgängig“); beim Seitenwechsel/App in den Hintergrund sofort (`flushTicks`). Offene Aufgabe bleibt in ihrer Liste, auch wenn sie verschoben wurde (`S.keep` + `keepIn(pred)` in Heute/Inbox/Projekt); beim Schließen faltet sie sich weg + „Verschoben auf Morgen · Rückgängig“ (`leaveView`). Menü-Einträge auf dem iPhone 54 px hoch
- **Menü (seit 22.12.2026, erster Teil des neuen Looks):** Gruppen Inbox+Overview / Heute+Geplant+Jederzeit / Logbuch+Fokus / je Bereich; auf dem iPhone als Karten. Eigene farbige Icons als SVG in `public/js/icons.js` (`art()`, „Geplant“ zeigt die nächsten zwei Monate; `leaf()` = Kalenderblatt mit Datum, im Menü mit rotem Rahmen), Zugriff in `app.js` über `li(name)`; dieselben Icons in Seitenköpfen, Suche und „Verschieben nach“. Bereiche einklappbar (`toggleFold`, je Gerät in `localStorage` `ntd.folded`): offener Karton = Projekte sichtbar, geschlossener = eingeklappt mit Summe der offenen Aufgaben. „Eingang“ heißt überall Inbox (Migration 0017; Claude/MCP versteht „Eingang“ weiter)
- **Behalten aus alter Version:** Offline-Modus (Queue für Anlegen/Abhaken, idempotente Client-IDs), Spracheingabe, Google-Kalender in Heute/Geplant, Standort-Erinnerungen (iOS-Kurzbefehl → `/hooks/location`)
- **Pushover (empfohlen für iPhone/iPad):** Nic trägt User Key + API Token in den Einstellungen ein (gespeichert in D1-Setting `pushover`, nie im Bootstrap). Läuft parallel zu Web-Push; beim Verbinden werden iPhone/iPad-Web-Push-Geräte stumm geschaltet (`push_subscriptions.muted`) und bekommen nur bei Pushover-Ausfall Ersatz. Priorität: Deadline/Standort = hoch, P1 = Einstellung `pushover_p1` (normal/hoch/Notfall – Notfall wiederholt alle 2 Min. bis bestätigt, wird beim Abhaken/Löschen über `pushover_receipts` abgebrochen). Lokal testen mit `PUSHOVER_API` in `.dev.vars` gegen einen Mock
- **Statistik & Wrapped:** Tab „Statistik“ im Logbuch (`#/stats`, Menüpunkt Logbuch bleibt aktiv): erledigt heute/Woche/Monat/Jahr, Verlauf (Tage/Wochen/Monate/Jahre), nach Projekt, Wochentag/Tageszeit, Fokuszeit (heute/Woche/Monat/gesamt, Verlauf, Aufgaben mit der meisten Fokuszeit, aus `focus_log`). Grundlage ist die Tabelle `completions` (ein Eintrag je Abhaken, auch je Wiederholung; Rückgängig löscht den letzten Eintrag). Aggregation per SQL in D1 (CPU-Limit), lokale Zeit über Zeitzonen-Segmente (`src/stats.js`). Monatsrückblick „NTD’s Wrapped“ als Story (`#/wrapped/YYYY-MM`); der Cron schickt am 1. um 09:00 (Berlin) einmalig eine Push/Pushover-Nachricht für den Vormonat (Setting `wrapped_announced`), nur wenn etwas erledigt oder mindestens 1 Min. fokussiert wurde. Das Wrapped hat zwei Fokus-Slides (Fokuszeit mit Runden, Aufgaben mit der meisten Fokuszeit); `get_stats` liefert auch Fokus-Minuten
- **Native iOS-App (`ios/`, seit 12/2026):** SwiftUI-Hülle um die Web-App (WKWebView mit App-Bound Domain → Service Worker/Offline bleiben), Bundle `de.callmeniclas.ntd`, Widgets `de.callmeniclas.ntd.widgets`, iOS 17.2+. Projekt per XcodeGen (`ios/project.yml`), gebaut auf GitHub (`.github/workflows/ios.yml`, macOS-Runner, kein Mac nötig): Push auf `ios/**` + monatlich am 1. → TestFlight. Ohne Secrets nur Simulator-Build. Build-Nummer = Lauf-Nr. + 100. Schritt „Apple-Zugang prüfen“ (`ios/ci/asc_check.py`) testet den API-Schlüssel und meldet verständlich, was fehlt. Xcode braucht mindestens ein registriertes Gerät (Nics iPhone ist eingetragen); UDID eines neuen Geräts ohne Mac: in Safari `/auth/native/udid` öffnen (iOS-Profile-Service, installiert nichts)
  - **Login:** App öffnet `/auth/native/start?challenge=` im System-Browser-Fenster → Google → `ntd://auth?code=` → `POST /api/native/exchange {code, verifier}` → Geräte-Token (Keychain, geteilt mit Widgets über Keychain-Gruppe). Web-View holt sich per `GET /auth/native/web` (Bearer) das normale Session-Cookie. `/api/*` akzeptiert neben dem Cookie auch `Authorization: Bearer <Geräte-Token>` (Tabelle `native_devices`, nur SHA-256-Hash gespeichert)
  - **Mitteilungen über APNs** (`src/apns.js`, ES256-JWT per WebCrypto, 40 Min. gecacht): `deliver()` schickt zuerst an die App; Setting `push_channel` = `auto` (Pushover nur, wenn die App nichts zustellen konnte), `both`, `pushover`. Buttons „Erledigt“ / „1 Std.“ / „Morgen“ (`/api/native/snooze`). Ungültige Tokens (410) werden gelöscht
  - **Live Activity (Fokus):** `liveActivitySync()` in `src/native.js` läuft nach jeder Fokus-Änderung (Web, App, Cron): Start per Push-to-Start (`la_start_token`), Updates/Ende über die Tokens je Aktivität (`live_activities`; `push_token` NULL = Start verschickt, `''` = weggewischt → in der Sitzung kein Neustart). Buttons in der Live Activity = `LiveActivityIntent` → `POST /api/focus` mit Bearer. ContentState muss zu `ios/Shared/Focus.swift` passen (`endsAt` = Unix-Sekunden)
  - **Aufgabe auf dem Sperrbildschirm:** „iPhone → Auf Sperrbildschirm anpinnen“ im Detailblatt → `POST /api/native/live-task {task_id|null}` (Setting `live_task` = `{id, task_id, started_at}`). `liveTaskSync()` startet per eigenem Push-to-Start-Token (`native_devices.la_task_token`, Typ `TaskAttributes` in `ios/Shared/LiveTask.swift`), Zeilen in `live_activities` mit `session_id = task:<id>`. Ändern/Erledigen/Löschen der Aufgabe → Update bzw. Ende (`withLive` in `src/api.js`), Cron beendet sie bei Erledigung von außen und startet nach ~8 h neu (iOS-Limit, nur 7–23 Uhr). Buttons „Erledigt“/„Lösen“ = `LiveActivityIntent`
  - **Zahl am App-Icon:** = offene Aufgaben für heute inkl. überfällig (`badgeCount`). `badgeSync()` schickt bei jeder Änderung einen stillen Badge-Push (nach Bearbeiten/Erledigen sofort, sonst per Cron ≤ 1 Min., auch um Mitternacht; letzter Wert im Setting `badge_last`). Die App holt die Zahl zusätzlich beim Öffnen und nach Änderungen (`GET /api/native/badge`)
  - **Widgets:** „Heute“ (abhaken direkt im Widget; groß: Top 3 + weitere, 🎯 Deadline-Text) und „Fokus“ (klein/mittel + Sperrbildschirm; Look „Glow“: fast schwarz, leuchtender Verlaufsring in Segmenten = Runden bis zur langen Pause, Pausen als durchgehender Mint-Ring; Knöpfe per `FocusActionIntent` (optional `taskId`), Ring wandert über Timeline-Einträge ~60 pro Phase, Countdown per `Text(timerInterval:)`; ohne Fokus: heutige Runden/Minuten + Vorschlag = erste Top-3-Aufgabe), Daten von `GET /api/native/widget` (inkl. `focus_min`, `focus_today {seconds, rounds}`); Web-App meldet Änderungen über `window.webkit.messageHandlers.ntd` (`changed` → Widgets neu laden). App erkennt die Web-App am User-Agent `NTDApp/<Version>` (`NATIVE` in `app.js`): blendet Web-Push und Kurzbefehl aus, zeigt „NTD’s-App“ in den Einstellungen (Geräte, Kanal, Test)
  - **Secrets:** GitHub Actions `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8`, `APPLE_TEAM_ID` (App-Store-Connect-API-Key für Signierung + Upload). Cloudflare Worker `APNS_KEY_P8`, `APNS_KEY_ID`, `APPLE_TEAM_ID`. `/api/native/probe` prüft, ob der Worker APNs per HTTP/2 erreicht (`http2_ok: true`). Lokal testen: `APNS_HOST` in `.dev.vars` auf einen Mock (wrangler dev kann kein HTTP/2 zu Apple)
- **Push (zuverlässig):** Cron claimt fällige Einträge (`sent_at` als Lease), bis 5 Versuche mit Backoff 2/4/8/16 Min., Geräte werden nur bei 404/410 gelöscht, Gesundheit je Gerät (`last_ok`, `last_error`, `fail_count`), Protokoll `push_log`; App meldet das Gerät bei jedem Start neu an, Service Worker behandelt `pushsubscriptionchange` und setzt das App-Badge

## Dateien
| Datei | Inhalt |
|---|---|
| `src/index.js` | Routing, OAuth-Provider für Claude (`/authorize`, `/oauth/*`), Cron (Erinnerungen, Wrapped, Fokus) |
| `src/api.js` | REST-API (`/api/*`), Bootstrap |
| `src/mcp.js` | MCP-Tools für Claude (Aufgaben, Bereiche/Projekte, Überschriften, Kalender, Orte, Statistik `get_stats`) |
| `src/tasks.js` | Datenlogik, Validierung, Wiederholungen, Erinnerungsplanung, Filter, Settings |
| `src/notify.js` | Versand (iOS-App + Pushover + Web-Push, Ersatz bei Ausfall) mit Retry, Geräte-Status, Protokoll, Standort-Webhook |
| `src/native.js` | iOS-App: Anmeldung, Geräte, APNs-Mitteilungen, Live-Activity-Sync, Widget-Daten, „Später“ |
| `src/apns.js` | Apple Push (Token-Auth, ES256) |
| `src/focus.js` | Fokus-Modus: Sitzung, Phasen, Benachrichtigung am Phasenende, Live-Activity-Sync |
| `src/stats.js` | Statistik, Wrapped-Daten, Wrapped-Ankündigung am Monatsersten |
| `src/pushover.js` | Pushover-API: verbinden/prüfen, senden, Notfall-Quittungen abbrechen |
| `src/google.js` | Google Token, Kalender |
| `src/push.js` | Web Push (VAPID + aes128gcm) |
| `public/js/app.js` | gesamte Oberfläche (Things-Stil, Karten-Editor, Popover, Quick Entry, Such-/Eingabeleiste `omni*`) |
| `public/js/parse.js` | Schnelleingabe-Parser (Deutsch, auch gesprochen) |
| `public/css/app.css` | Styles, hell/dunkel nach System, Mobil: Listen-Startseite + Zurück |
| `public/sw.js` | Service Worker (App-Shell-Cache, Push, Badge, Abo-Erneuerung). Bei UI-Änderungen `ntd-shell-vNN` hochzählen |
| `public/icons/icon-v4.svg` | App-Icon (oranges N-Haken auf Blau); PNGs neu erzeugen mit `node scripts/icons.cjs` |
| `migrations/` | D1-Schema, fortlaufend nummeriert (0010 = Neuaufbau, 0011 = Pushover, 0012 = Statistik, 0013 = Fokus, 0014 = iOS-App, 0015 = Sperrbildschirm-Aufgabe, 0016 = Irgendwann → Jederzeit) |
| `ios/` | Native iOS-App (SwiftUI, Widgets, Live Activity), `project.yml` für XcodeGen; `.xcodeproj` wird in CI erzeugt |

## Nics Daten
- Bereich `🛋️fundus7` mit Projekten; `🫡Nic` (Privat)
- Geräte: iPhone 18 Pro Max, iPad Pro M4 13", Windows-PC. Große Touch-Ziele, kein Zoomen.

## Arbeitsweise
- Lokal: `.dev.vars` mit `DEV_LOGIN=1`, `npx wrangler d1 migrations apply todo-db --local`, `npx wrangler dev`, Login über `/auth/dev`
- Tests: `node scripts/test-mcp.mjs` (Connector inkl. OAuth), Playwright-Screenshots
- Vor dem Push: `npx wrangler deploy --dry-run`, Service-Worker-Version hochzählen
- `/api/bootstrap` = ein `DB.batch`; kein `new Intl.DateTimeFormat` in Schleifen

## Offen / Ideen
- Widget-Design: „Heute“ (Build 112) und „Fokus“ (Glow + Segmente, 20.12.2026) neu – Rückmeldung von Nic auf dem iPhone steht noch aus
- Feature-Liste 12/2026: Ansicht nach iPhone-Fokus (Fokusfilter), Standort-Erinnerungen nativ, Habits + Apple Health
- **Neuer Look (Entwurf 22.12.2026):** Menü und Heute sind eingebaut; Overview, Geplant, Aufgabe/Details, Statistik, PC, heller Modus folgen Bild für Bild nach Nics Feedback. Overview (Entwurf Runde 2 verschickt, noch nicht gebaut): keine Top 3, Todos nur wenn auf dem Sperrbildschirm angepinnt (`liveTask`), Tagesplan nur Termine als Zeitachse in vollen Google-Farben, eigene Icons
- **Habit-Tracker – Entwurf 22.12.2026, Look gefällt Nic, noch NICHT bauen** (erst wird die komplette App überarbeitet, dann kommen die Habits). Gemerkt sind die ersten drei Entwürfe:
  1. *Habits-Seite:* eine Karte je Habit mit Farbkachel und Serie; täglich = 7-Tage-Trend, wöchentlich = Monatstrend nach Kalenderwochen; unten Vorschläge aus auffälligen Aufgaben
  2. *Habit anlegen (Blatt von unten):* Kategorie (eigene möglich), Art Abhaken/Zahl/Fokuszeit, täglich/wöchentlich, mehrere Erinnerungszeiten, Fokuszeit, „In Heute zeigen“
  3. *Heute:* eigene Kachel über den Top 3, überarbeitet und von Nic freigegeben („Geiler Entwurf“): fertiges Markup, CSS und Icons in `docs/habits-entwurf.md`
  - Wunsch von Nic: vorerst ohne Apple Health; Schritte 8.000 täglich und Supplement täglich; mehrmals am Tag erinnern; Habits und ihre Fokuszeiten auch in Statistik + Wrapped
  - Vorschlag, noch nicht bestätigt: erinnern nur solange offen; Ziel jederzeit änderbar, alte Tage behalten ihr altes Ziel; Habits zählen nicht als erledigte Aufgaben; „auffällig“ = Wiederholung täglich/wöchentlich, gleiche Aufgabe ≥ 3× in 14 Tagen angelegt oder ≥ 3× verschoben; „Nein danke“ gilt dauerhaft
  - Farben (auf Farbfehlsichtigkeit geprüft): Bewegung `#2fa858`, Supplements `#d9781c`, Kopf `#4a8cf7`. Alte Habit-Tabellen liegen ungenutzt in D1, nächste Migration = 0018

## Entfernt
11/2026: Apple Health (kommt evtl. über die iOS-App zurück), Gewohnheiten/Streaks, Hintergrundbilder. 12/2026: Dashboard, Fokus-Modus Arbeit/Privat, Fokus-Timer, Mail bei Prio 1, Liste „Irgendwann“ (→ Jederzeit), eigener Menüpunkt „Statistik“ (→ Logbuch).
Alte Tabellen/Spalten bleiben liegen, werden nicht genutzt.
