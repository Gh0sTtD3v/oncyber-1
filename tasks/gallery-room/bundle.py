"""Packs generated rooms and the viewer into one static folder to share.

    python bundle.py <three package dir> <library dir> <out dir> room_dir [room_dir ...]

Copies only the library layers the rooms use, the web copies of the light
(light.rgbm.png, probe.rgbm.png) and the few three.js files the viewer loads.
"""

import json
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).parent
THREE_FILES = [
    "build/three.webgpu.js",
    "build/three.tsl.js",
    "build/three.core.js",
    "examples/jsm/loaders/GLTFLoader.js",
    "examples/jsm/utils/BufferGeometryUtils.js",
    "examples/jsm/utils/SkeletonUtils.js",
    "examples/jsm/tsl/display/BloomNode.js",
]
ROOM_FILES = ["room.json", "light.rgbm.png", "probe.rgbm.png"]


def glb_to_json(glb, out):
    """Static hosts that will not serve .glb still serve JSON: embed the buffer."""
    import base64
    import struct

    data = Path(glb).read_bytes()
    _, _, total = struct.unpack_from("<III", data, 0)
    off, doc, binary = 12, None, b""
    while off < total:
        length, kind = struct.unpack_from("<II", data, off)
        chunk = data[off + 8 : off + 8 + length]
        if kind == 0x4E4F534A:
            doc = json.loads(chunk)
        elif kind == 0x004E4942:
            binary = chunk
        off += 8 + length
    doc["buffers"][0]["uri"] = "data:application/octet-stream;base64," + base64.b64encode(binary).decode()
    Path(out).write_text(json.dumps(doc))


def main(three, library, out, rooms):
    three, library, out = Path(three), Path(library), Path(out)
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    for f in THREE_FILES:
        (out / "three" / f).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(three / f, out / "three" / f)
    shutil.copy(HERE / "viewer" / "main.js", out / "main.js")

    lib = json.loads((library / "library.json").read_text())
    used, names = set(), {}
    for r in rooms:
        r = Path(r)
        meta = json.loads((r / "room.json").read_text())
        names[r.name] = meta["name"]
        used |= {m.get("layer") for m in meta["materials"].values() if m.get("layer")}
        (out / "rooms" / r.name).mkdir(parents=True, exist_ok=True)
        for f in ROOM_FILES:
            shutil.copy(r / f, out / "rooms" / r.name / f)
        glb_to_json(r / "room.glb", out / "rooms" / r.name / "room.gltf.json")
    (out / "library").mkdir()
    for pid in sorted(used & set(lib)):
        for kind in ("color", "normal", "rough"):
            src = library / f"{pid}.{kind}.jpg"
            if src.exists():
                shutil.copy(src, out / "library" / src.name)
    (out / "library" / "library.json").write_text(json.dumps({k: lib[k] for k in sorted(used & set(lib))}, indent=1))

    html = (HERE / "viewer" / "index.html").read_text()
    html = html.replace("../three/", "./three/")
    links = " · ".join(f'<a href="#{rid}">{name}</a>' for rid, name in names.items())
    gallery = {"rooms": {rid: f"rooms/{rid}" for rid in names}, "library": "library", "model": "room.gltf.json"}
    html = html.replace(
        '<script type="module" src="./main.js"></script>',
        f'<nav id="rooms">{links}</nav>\n        <script>window.GALLERY = {json.dumps(gallery)};</script>\n        <script type="module" src="./main.js"></script>',
    )
    html = html.replace(
        "</style>",
        "#rooms{position:fixed;left:12px;top:10px;font:13px/1.4 system-ui,sans-serif;color:#fff}"
        "#rooms a{color:#fff;opacity:.8;text-decoration:none}#rooms a:hover{opacity:1;text-decoration:underline}\n        </style>",
    )
    (out / "index.html").write_text(html)
    total = sum(p.stat().st_size for p in out.rglob("*") if p.is_file())
    print(f"{out}: {total / 1e6:.1f} MB, layers {sorted(used)}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4:])
