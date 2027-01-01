# Clocked

Persönliche Arbeitszeit-App für iOS (SwiftUI, ohne Mac gebaut). Eigenständig, teilt mit NTD's nur das Repo und den Apple-Zugang.

**Öffentliches Repo:** keine echten Arbeitszeiten, Adressen oder Vertragsdaten in Code, Tests und Bildern. Beispieldaten sind erfunden.

| Ordner | Inhalt |
|---|---|
| `Core/` | Rechenkern ohne iOS: Pausen, Soll, Überstunden, Feiertage NRW, Stempeln. Läuft auf der Kommandozeile |
| `App/` | Oberfläche, Speicher (`Store`), Standort (`Geo`), Mitteilungen (`Notify`) |
| `Shared/` | Farben, Schrift, Knöpfe, Ablage für die Widgets (`Shelf`) |
| `Widgets/` | Live-Aktivität, Dynamic Island und fünf Widgets; `Faces.swift` zeichnet, die Seite `-demo widgets` zeigt alle Zustände |
| `UITests/` | Bilder aller Seiten und die wichtigsten Handgriffe |
| `ci/` | Tests des Rechenkerns, Signierung, App Store Connect, Bilder |
| `icon.svg`, `icon-dark.svg` | App-Icon, `node clocked/icons.cjs` erzeugt die PNGs |

## Regeln
- **Pause:** 30 Min. nach 6 Std., 60 nach 8, 90 nach 12, gleitend. Sa und So höchstens 30, erst ab 6 Std.
- **Soll:** Wochenstunden geteilt durch 5, Mo bis Fr ohne Feiertage. Wochenende und Feiertag: alles Überstunden.
- **Kurz weg (bis 45 Min.):** der Tag läuft weiter, die Zeit zählt als Pause. Länger weg: neuer Block; diese Pause wird nicht noch einmal abgezogen.
- **Urlaub, Krank:** Soll wird gutgeschrieben. **Frei:** geht von den Überstunden ab.
- **Start:** 1.1.2027 (änderbar). Davor zählt nichts und man kann nicht weiter zurückblättern.
- **Stundenkonto:** Stand am Starttag (trägt der Nutzer in der App ein, steht nicht im Repo) plus alles seitdem. Heute zählt erst nach dem Ausstempeln als Minus, ein leerer Arbeitstag ab dem Tag danach.
- **Restzeit:** Feierabend minus jetzt. Pausen, die noch fällig werden, stecken drin.
- **Mitteilungen:** Erinnerung Mo bis Fr (Start 09:30, änderbar), wenn noch nichts eingestempelt ist; nicht an Feiertagen, im Urlaub, krank oder frei. Dazu Tagessoll und Wochensoll, auf die Minute. Nach jeder Änderung wird neu geplant (`Core/Plan.swift`), iOS zeigt sie auch bei geschlossener App.
- **Widgets:** lesen einen Auszug aus dem gemeinsamen Schlüsselbund (ohne Adresse) und rechnen selbst weiter (`Core/Clock.swift`). Nur die App schreibt; die Knöpfe laufen in ihrem Prozess.
- **Live-Aktivität:** iOS zeichnet sie ohne die App genau einmal neu, zum Feierabend, manchmal ein bis zwei Minuten verspätet; so lange steht dort 0:00. Die Mitteilung kommt pünktlich. Wer danach noch über 12 Stunden kommt, sieht dort bis zum nächsten Öffnen bis zu 30 Min. zu viel; App und Widgets stimmen.
- **Standort:** unter 5 Min. da = vorbeigefahren, wird verworfen. Homeoffice und Dienstreise laufen beim Verlassen weiter.

## Bauen
- Rechenkern: `swiftc clocked/Core/*.swift clocked/ci/tests/main.swift -o kern && ./kern`
- `.github/workflows/clocked.yml`: Branch `claude/**` = prüfen und Bilder ins Protokoll (`ci/bilder.py lesen`), `main` = TestFlight
- **Nie abgelaufen:** jeden Montag fragt der Workflow App Store Connect nach dem neuesten Build. Ab 42 Tagen entsteht ein neuer, also spätestens nach 48; scheitert der Lauf, folgt der nächste Versuch eine Woche später (TestFlight: 90 Tage). Der Zeitplan schaltet sich selbst wieder ein, weil GitHub ihn nach 60 Tagen ohne Änderung im Repo abstellt.
- Secrets wie bei NTD's: `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8`, `APPLE_TEAM_ID`
- Einmalig von Hand: App in App Store Connect anlegen (Bundle-ID `de.callmeniclas.clocked`). Die Bundle-ID selbst legt der erste Lauf auf `main` an; ohne App-Eintrag endet er mit einem Hinweis.
