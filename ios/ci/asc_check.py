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

def get(path, body=None):
    req = urllib.request.Request("https://api.appstoreconnect.apple.com" + path, data=body and json.dumps(body).encode(),
                                 headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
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

# Apple Health: die App-ID braucht die Fähigkeit HealthKit, sonst fehlt die Berechtigung im Profil (signing.py check merkt das).
app = next((d for d in ids if d["attributes"]["identifier"] == "de.callmeniclas.ntd"), None)
if app:
    try:
        caps = {c["attributes"]["capabilityType"] for c in get(f"/v1/bundleIds/{app['id']}/bundleIdCapabilities")["data"]}
        print("  Fähigkeiten: " + ", ".join(sorted(caps)))
        if "HEALTHKIT" not in caps:
            get("/v1/bundleIdCapabilities", {"data": {"type": "bundleIdCapabilities", "attributes": {"capabilityType": "HEALTHKIT"},
                "relationships": {"bundleId": {"data": {"type": "bundleIds", "id": app["id"]}}}}})
            print("  HealthKit für die App-ID eingeschaltet")
    except urllib.error.HTTPError as e:
        print(f"::warning::HealthKit ließ sich nicht prüfen oder einschalten: HTTP {e.code} {e.read().decode(errors='replace')[:400]}")
