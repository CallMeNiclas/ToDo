"""Signierung ohne Entwickler-Zertifikat. Jeder GitHub-Mac ist frisch und ließe Xcode sonst bei jedem Build ein neues
„Apple Development“-Zertifikat anlegen, bis Apples Höchstzahl erreicht ist. Darum: Archiv ohne Signatur bauen, hier ad hoc
mit den Berechtigungen signieren (`prepare`), echt signiert wird erst beim Export mit Apples Cloud-Zertifikat.
`check` prüft die exportierte App vor dem Hochladen. Gibt nie Team ID oder Schlüssel aus."""
import glob, os, plistlib, subprocess, sys, tempfile

TEAM = os.environ["C_TEAM_ID"]
PARTS = [("PlugIns/ClockedWidgets.appex", "Widgets/Widgets.entitlements"), ("", "App/Clocked.entitlements")]  # inner bundle first


def load(path):
    with open(path, "rb") as f:
        return plistlib.load(f)


def wanted(source, bundle_id):
    """Gemeinsamer Schlüsselbund, Push und die Pflichtangaben; Standort und Live-Aktivität gehen ohne Berechtigung."""
    with open(source) as f:
        ent = plistlib.loads(f.read().replace("$(AppIdentifierPrefix)", TEAM + ".").encode())
    return {**ent, "application-identifier": f"{TEAM}.{bundle_id}", "com.apple.developer.team-identifier": TEAM}


def prepare(archive):
    app = os.path.join(archive, "Products/Applications/Clocked.app")
    for sub, source in PARTS:
        path = os.path.join(app, sub).rstrip("/")
        with tempfile.NamedTemporaryFile(suffix=".plist") as f:
            plistlib.dump(wanted(source, load(path + "/Info.plist")["CFBundleIdentifier"]), f)
            f.flush()
            subprocess.run(["codesign", "--force", "--sign", "-", "--generate-entitlement-der", "--entitlements", f.name, path], check=True)
    info, main = load(archive + "/Info.plist"), load(app + "/Info.plist")
    props = info.setdefault("ApplicationProperties", {})
    props.setdefault("ApplicationPath", "Applications/Clocked.app")
    for k in ("CFBundleIdentifier", "CFBundleShortVersionString", "CFBundleVersion"):
        props.setdefault(k, main[k])
    props["Team"] = TEAM
    with open(archive + "/Info.plist", "wb") as f:
        plistlib.dump(info, f)
    print("Archiv vorbereitet")


def check(folder, build):
    ipa = glob.glob(folder + "/*.ipa")[0]
    out = tempfile.mkdtemp()
    subprocess.run(["unzip", "-q", ipa, "-d", out], check=True)
    bad = []
    for sub, source in PARTS:
        path = os.path.join(out, "Payload/Clocked.app", sub).rstrip("/")
        info = load(path + "/Info.plist")
        have = plistlib.loads(subprocess.run(["codesign", "-d", "--entitlements", "-", "--xml", path], check=True, capture_output=True).stdout)
        want = wanted(source, info["CFBundleIdentifier"])
        if "aps-environment" in want: # beim Export setzt Apple den Wert für TestFlight
            want["aps-environment"] = "production"
        bad += [f"{info['CFBundleIdentifier']}: {k}" for k, v in want.items() if have.get(k) != v]
        if have.get("get-task-allow"):
            bad.append(f"{info['CFBundleIdentifier']}: get-task-allow")
        if info.get("UIDeviceFamily") != [1]: # mit iPad verlangt Apple alle Ausrichtungen
            bad.append(f"{info['CFBundleIdentifier']}: nicht nur für das iPhone gebaut")
        if info["CFBundleVersion"] != build:
            bad.append(f"{info['CFBundleIdentifier']}: Build {info['CFBundleVersion']} statt {build}")
        sig = subprocess.run(["codesign", "-dvv", path], capture_output=True, text=True).stderr
        if "Authority=Apple Distribution" not in sig and "Authority=iPhone Distribution" not in sig:
            bad.append(f"{info['CFBundleIdentifier']}: nicht für den App Store signiert")
    if bad:
        sys.exit("::error::Signatur unvollständig, nichts hochgeladen: " + "; ".join(bad))
    print("Signatur ok: App, Erweiterung und Buildnummer stimmen")


if __name__ == "__main__":
    {"prepare": prepare, "check": check}[sys.argv[1]](*sys.argv[2:])
