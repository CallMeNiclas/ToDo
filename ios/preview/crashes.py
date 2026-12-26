"""Prints the crash reports of the last hour as text: what crashed, why, and the top of the crashed thread."""
import glob, json, os, time

paths = [p for d in ("~/Library/Logs/DiagnosticReports", "/Library/Logs/DiagnosticReports") for p in glob.glob(os.path.expanduser(d) + "/**/*.ips", recursive=True)]
paths = [p for p in sorted(set(paths), key=os.path.getmtime) if time.time() - os.path.getmtime(p) < 3600]
print(f"ABSTURZ {len(paths)} Berichte")
for p in paths[:12]:
    try:
        head, body = open(p, errors="replace").read().split("\n", 1)
        r = json.loads(body)
        images = r.get("usedImages", [])
        print("ABSTURZ", os.path.basename(p), "|", r.get("procName"), "| nach Start:", r.get("procLaunch"), "| um", r.get("captureTime"))
        print("ABSTURZ   Grund:", json.dumps(r.get("exception")), json.dumps(r.get("termination"))[:400], json.dumps(r.get("asi"))[:600])
        frames = r["lastExceptionBacktrace"] if r.get("lastExceptionBacktrace") else r["threads"][r.get("faultingThread", 0)]["frames"]
        for f in frames[:22]:
            print("ABSTURZ    ", images[f["imageIndex"]].get("name"), f.get("symbol", hex(f.get("imageOffset", 0)))[:150])
    except Exception as e:
        print("ABSTURZ", os.path.basename(p), "nicht lesbar:", e)
