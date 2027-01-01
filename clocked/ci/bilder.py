"""Schreibt die Bilder aus dem Simulator (nur erfundene Beispieldaten) als Text ins Protokoll, weil Cloud-Sitzungen den
Artefakt-Speicher von GitHub nicht erreichen. Zurück zu Bildern: clocked/ci/bilder.py lesen <protokoll> <ordner>"""
import base64, io, pathlib, re, sys

if sys.argv[1] == "lesen":
    out, name, parts = pathlib.Path(sys.argv[3]), None, {}
    for line in open(sys.argv[2], encoding="utf-8", errors="replace"):
        if m := re.search(r"Z BILD (\S+)$", line.rstrip()):
            name = m[1]
        elif (m := re.search(r"Z B64 (\S+)$", line.rstrip())) and name:
            parts.setdefault(name, []).append(m[1])
    out.mkdir(parents=True, exist_ok=True)
    for n, p in parts.items():
        (out / (re.sub(r"[^\w-]", "_", n) + ".jpg")).write_bytes(base64.b64decode("".join(p)))
    print(len(parts), "Bilder")
else:
    from PIL import Image
    for f in sorted(pathlib.Path(sys.argv[1]).glob("*.png")):
        im = Image.open(f).convert("RGB")
        im = im.resize((880, round(im.height * 880 / im.width)), Image.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, "JPEG", quality=84)
        b = base64.b64encode(buf.getvalue()).decode()
        print("BILD", f.stem)
        for i in range(0, len(b), 8000):
            print("B64", b[i:i + 8000])
