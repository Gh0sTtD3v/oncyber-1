"""Drops image references from a room GLB (materials are built from room.json).

    python strip_images.py room.glb
"""

import json
import struct
import sys
from pathlib import Path


def strip(path):
    data = Path(path).read_bytes()
    magic, version, _ = struct.unpack_from("<III", data, 0)
    off, doc, binary = 12, None, b""
    while off < len(data):
        length, kind = struct.unpack_from("<II", data, off)
        chunk = data[off + 8 : off + 8 + length]
        if kind == 0x4E4F534A:
            doc = json.loads(chunk)
        elif kind == 0x004E4942:
            binary = chunk
        off += 8 + length
    for key in ("images", "textures", "samplers"):
        doc.pop(key, None)
    for m in doc.get("materials", []):
        pbr = m.get("pbrMetallicRoughness", {})
        for key in list(pbr):
            if key.endswith("Texture"):
                pbr.pop(key)
        for key in list(m):
            if key.endswith("Texture"):
                m.pop(key)
    text = json.dumps(doc, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    binary += b"\0" * (-len(binary) % 4)
    out = struct.pack("<III", magic, version, 12 + 8 + len(text) + 8 + len(binary))
    out += struct.pack("<II", len(text), 0x4E4F534A) + text
    out += struct.pack("<II", len(binary), 0x004E4942) + binary
    Path(path).write_bytes(out)


if __name__ == "__main__":
    for p in sys.argv[1:]:
        strip(p)
