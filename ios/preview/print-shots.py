"""Writes the pictures as base64 into the log – for places that can read logs but not GitHub's artifact storage."""
import base64, io, pathlib, sys
from PIL import Image

for f in sorted(pathlib.Path(sys.argv[1]).rglob("*.png")):
    im = Image.open(f).convert("RGB")
    im = im.resize((900, round(im.height * 900 / im.width)), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=86)
    b = base64.b64encode(buf.getvalue()).decode()
    print("BILD", f.stem)
    for i in range(0, len(b), 8000):
        print("B64", b[i:i + 8000])
