"""App Store Connect für Clocked. Gibt nie Schlüssel aus.
  asc.py pruefen            Zugang und App-Eintrag da? Sonst verständlicher Fehler. Fehlende Bundle-IDs legt es an,
                            sonst stehen sie beim Anlegen der App nicht zur Auswahl.
  asc.py faellig <tage>     schreibt „bauen=ja/nein“: ja, wenn der neueste TestFlight-Build so alt ist oder keiner da ist."""
import datetime, json, os, sys, time, urllib.error, urllib.parse, urllib.request
import jwt

APP = "de.callmeniclas.clocked"
IDS = {APP: "Clocked", APP + ".widgets": "Clocked Widgets"}
clean = lambda n: "".join(os.environ.get(n, "").split())


def token():
    key = os.environ["ASC_KEY_P8"].replace("\r", "").strip() + "\n"
    now = int(time.time())
    try:
        return jwt.encode({"iss": clean("ASC_ISSUER_ID"), "iat": now, "exp": now + 600, "aud": "appstoreconnect-v1"}, key,
                          algorithm="ES256", headers={"kid": clean("ASC_KEY_ID"), "typ": "JWT"})
    except Exception:
        sys.exit("::error::ASC_KEY_P8 lässt sich nicht lesen: ganzen Inhalt der .p8 inkl. BEGIN/END eintragen.")


def call(path, query=None, body=None):
    url = "https://api.appstoreconnect.apple.com" + path + ("?" + urllib.parse.urlencode(query) if query else "")
    head = {"Authorization": "Bearer " + token(), "Content-Type": "application/json"}
    for left in (2, 1, 0):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, json.dumps(body).encode() if body else None, head), timeout=30) as r:
                return json.load(r)["data"]
        except urllib.error.HTTPError as e:
            if e.code >= 500 and left:
                time.sleep(20)
                continue
            why = {401: "Apple lehnt den API-Schlüssel ab.", 403: "Schlüssel ohne Rechte, oder bei Apple wartet eine Vereinbarung auf Zustimmung."}
            sys.exit(f"::error::App Store Connect {e.code}: {why.get(e.code, e.reason)}")
        except urllib.error.URLError:
            if not left:
                sys.exit("::error::App Store Connect ist nicht erreichbar.")
            time.sleep(20)


def register():
    have = {b["attributes"]["identifier"] for b in call("/v1/bundleIds", {"filter[identifier]": ",".join(IDS), "limit": 200})}
    for i in IDS.keys() - have:
        call("/v1/bundleIds", body={"data": {"type": "bundleIds", "attributes": {"identifier": i, "name": IDS[i], "platform": "IOS"}}})
        print("Bundle-ID angelegt:", i)
    # Push für die App einschalten, sonst fehlt die Berechtigung im Profil
    main = next(b["id"] for b in call("/v1/bundleIds", {"filter[identifier]": APP, "limit": 200}) if b["attributes"]["identifier"] == APP)
    if "PUSH_NOTIFICATIONS" not in {c["attributes"]["capabilityType"] for c in call(f"/v1/bundleIds/{main}/bundleIdCapabilities")}:
        call("/v1/bundleIdCapabilities", body={"data": {"type": "bundleIdCapabilities", "attributes": {"capabilityType": "PUSH_NOTIFICATIONS"},
             "relationships": {"bundleId": {"data": {"type": "bundleIds", "id": main}}}}})
        print("Push für die App-ID eingeschaltet")


def app():
    hits = [a for a in call("/v1/apps", {"filter[bundleId]": APP}) if a["attributes"]["bundleId"] == APP]
    return hits[0]["id"] if hits else None


def age(uploaded, now):
    """Alter in ganzen Tagen"""
    return (now - datetime.datetime.fromisoformat(uploaded)).days


def newest(app_id):
    # ungültige Builds zählen nicht, die kann niemand installieren
    b = [x["attributes"] for x in call("/v1/builds", {"filter[app]": app_id, "sort": "-uploadedDate", "limit": 20})]
    return next((x for x in b if x.get("processingState") in ("VALID", "PROCESSING") and not x.get("expired")), None)


if __name__ == "__main__":
    if sys.argv[1] == "pruefen":
        register()
    found = app()
    if sys.argv[1] == "pruefen":
        if not found:
            sys.exit(f"::error::In App Store Connect fehlt noch die App mit der Bundle-ID {APP}: appstoreconnect.apple.com → Apps → + → Neue App.")
        print("App Store Connect: Zugang und App-Eintrag ok")
    else:
        limit, b = int(sys.argv[2]), newest(found) if found else None
        days = age(b["uploadedDate"], datetime.datetime.now(datetime.timezone.utc)) if b else None
        due = found is not None and (b is None or days >= limit)
        print(f"Neuester Build: {b['version'] + ', ' + str(days) + ' Tage alt' if b else 'keiner'}; neu ab {limit} Tagen: {'ja' if due else 'nein'}")
        with open(os.environ["GITHUB_OUTPUT"], "a") as f:
            f.write(f"bauen={'ja' if due else 'nein'}\n")
