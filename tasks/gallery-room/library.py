"""Builds the shared surface library from CC0 Poly Haven materials.

Every generated room picks from this one library, so a room's own download
is only its mesh and its baked light. The library is shared and cached.

    python library.py <polyhaven folder with credits.json> out/library [1024]

For each material writes <id>.color.jpg, <id>.normal.jpg (OpenGL), <id>.rough.jpg
and records in library.json: the tile's real size in metres, its mean colour
(linear) so a room can recolour it, and the credit (all CC0 1.0).
"""

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image


def linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def main(src, out, size=1024):
    src, out = Path(src), Path(out)
    out.mkdir(parents=True, exist_ok=True)
    credits = json.loads((src / "credits.json").read_text())
    library = {}
    for pid, info in credits.items():
        folder = src / pid
        maps = {kind: next(folder.glob(f"{pid}_{kind}_*.jpg"), None) for kind in ("diff", "nor_gl", "rough")}
        if not maps["diff"]:
            continue
        diff = Image.open(maps["diff"]).convert("RGB").resize((size, size), Image.LANCZOS)
        diff.save(out / f"{pid}.color.jpg", quality=90)
        rgb = linear(np.asarray(diff, dtype=np.float32) / 255)
        if maps["nor_gl"]:
            Image.open(maps["nor_gl"]).convert("RGB").resize((size, size), Image.LANCZOS).save(out / f"{pid}.normal.jpg", quality=92)
        rough = 0.6
        if maps["rough"]:
            r = Image.open(maps["rough"]).convert("L").resize((size, size), Image.LANCZOS)
            r.save(out / f"{pid}.rough.jpg", quality=90)
            rough = float(np.asarray(r).mean() / 255)
        w, h = info["dimensions"]
        library[pid] = {
            "name": info["name"],
            "tile": [round(w / 1000, 3), round(h / 1000, 3)],
            "mean": [round(float(v), 4) for v in rgb.reshape(-1, 3).mean(0)],
            "roughness": round(rough, 3),
            "normal": bool(maps["nor_gl"]),
            "credit": {"authors": list(info["authors"]), "license": info["license"], "source": info["source"]},
        }
        print(pid, library[pid]["tile"], library[pid]["mean"])
    (out / "library.json").write_text(json.dumps(library, indent=1))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 1024)
