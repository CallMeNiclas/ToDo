"""Prüft den App-Store-Connect-API-Schlüssel, bevor Xcode signiert – mit verständlicher Fehlermeldung.
Gibt nur Längen und Apple-Antworten aus, nie die Schlüssel selbst."""
import json, os, sys, time, urllib.error, urllib.request
import jwt

kid, iss, team = os.environ["ASC_KEY_ID"], os.environ["ASC_ISSUER_ID"], os.environ["APPLE_TEAM_ID"]
key = open(os.environ["KEY_PATH"]).read()
print(f"Schlüssel-ID: {len(kid)} Zeichen (soll 10) · Aussteller-ID: {len(iss)} Zeichen (soll 36) · Team ID: {len(team)} Zeichen (soll 10)")
print(f"p8: BEGIN-Zeile {'ok' if 'BEGIN PRIVATE KEY' in key else 'FEHLT'}, END-Zeile {'ok' if 'END PRIVATE KEY' in key else 'FEHLT'}")

try:
    now = int(time.time())
    token = jwt.encode({"iss": iss, "iat": now, "exp": now + 600, "aud": "appstoreconnect-v1"}, key,
                       algorithm="ES256", headers={"kid": kid, "typ": "JWT"})
except Exception as e:
    sys.exit(f"::error::ASC_KEY_P8 lässt sich nicht lesen ({e}) – ganzen Inhalt der .p8 inkl. BEGIN/END eintragen.")

def get(path):
    req = urllib.request.Request("https://api.appstoreconnect.apple.com" + path, headers={"Authorization": "Bearer " + token})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)

try:
    ids = get("/v1/bundleIds?filter%5Bidentifier%5D=de.callmeniclas.ntd,de.callmeniclas.ntd.widgets")["data"]
except urllib.error.HTTPError as e:
    body = e.read().decode(errors="replace")
    print(f"App Store Connect antwortet {e.code}: {body[:600]}")
    if e.code == 401:
        sys.exit("::error::Apple lehnt den API-Schlüssel ab (401): Schlüssel-ID, Aussteller-ID und .p8 passen nicht zusammen "
                 "(oft: Push-Schlüssel statt App-Store-Connect-Schlüssel, oder Aussteller-ID falsch).")
    if e.code == 403:
        sys.exit("::error::Schlüssel gültig, aber ohne Rechte (403): Zugriff des Team-Schlüssels muss „Admin“ sein – "
                 "oder in App Store Connect / developer.apple.com wartet eine Vereinbarung auf Zustimmung.")
    sys.exit(f"::error::App Store Connect: HTTP {e.code}")

print("App Store Connect: Zugang ok")
for d in ids:
    a = d["attributes"]
    print(f"  {a['identifier']} (Präfix {a.get('seedId')})")
prefixes = {d["attributes"].get("seedId") for d in ids}
if prefixes and team not in prefixes:
    sys.exit("::error::APPLE_TEAM_ID passt nicht zum Team der App-IDs – Team ID unter developer.apple.com → Membership details prüfen.")

# Xcode signs the archive for development first; that profile needs at least one registered iPhone/iPad.
try:
    devices = get("/v1/devices?filter%5Bplatform%5D=IOS&limit=1")["data"]
except urllib.error.HTTPError as e:
    devices = None
    print(f"Geräteliste nicht lesbar: HTTP {e.code}")
if devices == []:
    sys.exit("::error::Kein Gerät registriert: iPhone unter developer.apple.com → Certificates, IDs & Profiles → Devices eintragen (UDID).")
