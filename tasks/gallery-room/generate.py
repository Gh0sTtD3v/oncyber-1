"""Builds an Oncyber gallery room from a room spec, bakes its light and exports it.

    python generate.py specs/sage-hall.json out/sage-hall [--size 2048] [--samples 256]

Runs with Blender as a Python module (`pip install bpy`), no window needed.
Writes:
    room.glb      geometry with two UV sets (0: detail in metres, 1: lightmap)
                  and Oncyber's node names: floor, collision, display, placeholder
    light.exr     baked diffuse light (irradiance), linear, half float
    room.json     materials (layer, colour, roughness, metal, emission), art
                  slots, spawn, probe box, exposure: what the viewer needs

Everything is built in glTF space (x right, y up, z toward the viewer);
`B()` turns a point into Blender's z-up space.
"""

import argparse
import json
import math
import time
from pathlib import Path

import bpy  # first: bmesh and mathutils come with it
import bmesh
from mathutils import Vector


# ---------------------------------------------------------------- helpers


def B(p):
    x, y, z = p
    return (x, -z, y)


def hex_linear(h):
    h = h.lstrip("#")
    c = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    return [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c]


def kelvin_rgb(k):
    """Approximate blackbody colour, linear, normalised to max 1."""
    t = k / 100
    r = 255 if t <= 66 else 329.7 * (t - 60) ** -0.1332
    g = 99.47 * math.log(t) - 161.12 if t <= 66 else 288.12 * (t - 60) ** -0.0755
    b = 255 if t >= 66 else (0 if t <= 19 else 138.52 * math.log(t - 10) - 305.04)
    c = [min(max(v, 0), 255) / 255 for v in (r, g, b)]
    c = [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c]
    m = max(c)
    return [v / m for v in c]


def v3(*a):
    return Vector(a)


# Lightmap texels per metre, relative to the floor: the lightmap spends its
# texels where a visitor looks. Anything not listed is a small prop (1.5);
# surfaces that glow need next to nothing. A material can set "lightmap".
DENSITY = {"floor": 1.0, "wall": 1.0, "curtain": 1.0, "ceiling": 0.7, "light": 0.2}
PROP_DENSITY = 1.5
SMOOTH_DENSITY = 1.45
GLOW_DENSITY = 0.2
# Texels each lightmap chart grows past its edge; charts sit twice this apart.
PAD = 3
# How far past its edge texels' centres a chart reaches, in texels.
EDGE = 0.02


class Parts:
    """Collects faces per (group, material), each on a lightmap chart, and
    turns them into objects.

    A chart is one clean rectangle of the lightmap: a flat surface, one of a
    sphere's six sides, an unrolled strip. Nothing is left to an automatic
    unwrap, which shreds round shapes into scraps with a seam at every edge.
    """

    def __init__(self, materials=None):
        self.meshes = {}  # (group, mat) -> [(points, chart, [(u, v) in metres])]
        self.smooth = set()
        self.charts = []  # [width, height, density] in metres
        self.materials = materials or {}
        self.glow = None

    def density(self, mat):
        m = self.materials.get(mat, {})
        if "lightmap" in m:
            return m["lightmap"]
        if m.get("emission"):
            return GLOW_DENSITY
        return DENSITY.get(mat, PROP_DENSITY)

    def chart(self, mat, w, h, density=None):
        if mat == "light" or self.materials.get(mat, {}).get("emission"):
            # A fitting only gives light; nothing reads the lightmap on it.
            # They all share one spare chart, so a ceiling of a thousand
            # glowing pieces costs the room no detail.
            if self.glow is None:
                self.charts.append([0.0, 0.0, 1.0])
                self.glow = len(self.charts) - 1
            return self.glow
        self.charts.append([w, h, density or self.density(mat)])
        return len(self.charts) - 1

    def add(self, group, mat, points, chart, uvs):
        self.meshes.setdefault((group, mat), []).append(([Vector(q) for q in points], chart, uvs))

    def flat(self, group, mat, polys, density=None):
        """Polygons lying in one plane, on one chart."""
        polys = [[Vector(q) for q in poly] for poly in polys]
        a, b, c = polys[0][:3]
        n = (b - a).cross(c - a).normalized()
        U = (b - a).normalized()
        V = n.cross(U)
        coords = [[(q.dot(U), q.dot(V)) for q in poly] for poly in polys]
        us = [u for poly in coords for u, _ in poly]
        vs = [v for poly in coords for _, v in poly]
        cid = self.chart(mat, max(us) - min(us), max(vs) - min(vs), density)
        for poly, uv in zip(polys, coords):
            self.add(group, mat, poly, cid, [(u - min(us), v - min(vs)) for u, v in uv])

    def poly(self, group, mat, points, density=None):
        """Any flat polygon, wound so it faces the viewer it should face."""
        self.flat(group, mat, [points], density)

    def rect(self, group, mat, centre, u, v, density=None):
        """A rectangle centre +- u +- v; it faces u x v."""
        c, u, v = Vector(centre), Vector(u), Vector(v)
        self.flat(group, mat, [[c - u - v, c + u - v, c + u + v, c - u + v]], density)

    def strip(self, group, mat, points, rise, density=None, smooth=True):
        """A line of points swept along `rise` (a curtain, a rim), unrolled
        flat on one chart. Each quad faces (next - point) x rise."""
        points, rise = [Vector(q) for q in points], Vector(rise)
        along = [0.0]
        for a, b in zip(points, points[1:]):
            along.append(along[-1] + (b - a).length)
        cid = self.chart(mat, along[-1], rise.length, density)
        for i in range(len(points) - 1):
            a, b = points[i], points[i + 1]
            uv = [(along[i], 0), (along[i + 1], 0), (along[i + 1], rise.length), (along[i], rise.length)]
            self.add(group, mat, [a, b, b + rise, a + rise], cid, uv)
        if smooth:
            self.smooth.add((group, mat))

    def sphere(self, group, mat, centre, r, cells=None, density=None):
        """A smooth sphere built as a cube blown round: six square charts,
        evenly spaced, so the light on it has no scrap seams."""
        c = Vector(centre)
        n = cells or min(max(round(r * 26), 8), 16)
        side = r * math.pi / 2
        for axis in range(3):
            for sign in (1, -1):
                cid = self.chart(mat, side, side, density or self.materials.get(mat, {}).get("lightmap", SMOOTH_DENSITY))

                def pt(i, j):
                    v = [0.0, 0.0, 0.0]
                    v[axis] = sign
                    v[(axis + 1) % 3] = math.tan((i / n - 0.5) * math.pi / 2)
                    v[(axis + 2) % 3] = math.tan((j / n - 0.5) * math.pi / 2)
                    return c + r * Vector(v).normalized()

                for i in range(n):
                    for j in range(n):
                        quad = [pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1)]
                        uv = [(a * side / n, b * side / n) for a, b in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))]
                        if (quad[1] - quad[0]).cross(quad[2] - quad[0]).dot(quad[0] - c) < 0:
                            quad.reverse()
                            uv.reverse()
                        self.add(group, mat, quad, cid, uv)
        self.smooth.add((group, mat))

    def disc(self, group, mat, centre, r, sides=20, density=None):
        """A flat disc facing down (a lamp's lens, a ceiling fitting)."""
        c = Vector(centre)
        pts = [c + r * v3(math.cos(2 * math.pi * i / sides), 0, math.sin(2 * math.pi * i / sides)) for i in range(sides)]
        self.flat(group, mat, [pts], density)

    def box(self, group, mat, centre, size, yaw=0.0, bottom=False, top=True):
        """An axis box turned by yaw about y; faces point outwards."""
        hx, hy, hz = size[0] / 2, size[1] / 2, size[2] / 2
        cs, sn = math.cos(yaw), math.sin(yaw)
        X, Y, Z = v3(cs, 0, -sn), v3(0, 1, 0), v3(sn, 0, cs)
        c = Vector(centre)
        if top:
            self.rect(group, mat, c + Y * hy, X * hx, -Z * hz)
        if bottom:
            self.rect(group, mat, c - Y * hy, X * hx, Z * hz)
        self.rect(group, mat, c + Z * hz, X * hx, Y * hy)  # +z
        self.rect(group, mat, c - Z * hz, -X * hx, Y * hy)  # -z
        self.rect(group, mat, c + X * hx, -Z * hz, Y * hy)  # +x
        self.rect(group, mat, c - X * hx, Z * hz, Y * hy)  # -x

    def build(self, materials, size):
        """Makes the objects; lightmap UVs come from packing the charts."""
        placed, density = pack_charts(self.charts, size)
        groups = {}
        edges = {}  # a smooth surface's edges, by where they are in the room
        key = lambda q: (round(q.x, 4), round(q.y, 4), round(q.z, 4))
        for (group, mat), faces in self.meshes.items():
            mesh = bpy.data.meshes.new(f"{group}_{mat}")
            bm = bmesh.new()
            bm.loops.layers.uv.new("detail")
            light = bm.loops.layers.uv.new("lightmap")
            for points, cid, uvs in faces:
                face = bm.faces.new([bm.verts.new(B(q)) for q in points])
                face.smooth = (group, mat) in self.smooth
                x, y, w, h, turned = placed[cid]
                cw, ch = self.charts[cid][0], self.charts[cid][1]
                texels = []
                for loop, (u, v) in zip(face.loops, uvs):
                    # Chart edges sit on texel centres: the edge texel is
                    # wholly this chart's, so its neighbours never bleed in.
                    # (A hair past the centre, so the bake counts it inside.)
                    fu = u / cw if cw > 1e-9 else 0.5
                    fv = v / ch if ch > 1e-9 else 0.5
                    if turned:
                        fu, fv = fv, fu
                    e = EDGE
                    loop[light].uv = ((x + 0.5 - e + fu * (w - 1 + 2 * e)) / size, (y + 0.5 - e + fv * (h - 1 + 2 * e)) / size)
                    texels.append((x + fu * (w - 1), y + fv * (h - 1)))
                if (group, mat) in self.smooth:
                    for i, a in enumerate(points):
                        b, j = points[(i + 1) % len(points)], (i + 1) % len(points)
                        ka, kb = key(a), key(b)
                        if ka == kb:
                            continue
                        edge = (cid, texels[i], texels[j]) if ka < kb else (cid, texels[j], texels[i])
                        edges.setdefault((min(ka, kb), max(ka, kb)), []).append(edge)
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
            detail_uv(bm)
            bm.to_mesh(mesh)
            bm.free()
            mesh.materials.append(materials[mat])
            obj = bpy.data.objects.new(f"{group}_{mat}", mesh)
            bpy.context.scene.collection.objects.link(obj)
            groups.setdefault(group, []).append(obj)
        # Where two charts meet on a round surface, both hold the same light.
        self.seams = [
            (a[1], a[2], b[1], b[2])
            for a, b in (pair for pair in edges.values() if len(pair) == 2)
            if (a[1], a[2]) != (b[1], b[2])
        ]
        return groups, density


def pack_charts(charts, size, pad=PAD):
    """Places every chart in a size x size lightmap at the highest density
    that fits. Returns {chart: (x, y, w, h, turned)} in texels and the floor's
    texels per metre. Charts are `2 * pad` texels apart: bicubic sampling
    reads two texels round a point, and each chart grows `pad` into the gap."""

    def attempt(k):
        rects = []
        for i, (w, h, d) in enumerate(charts):
            pw, ph = max(4, math.ceil(w * d * k)), max(4, math.ceil(h * d * k))
            turned = ph > pw
            if turned:
                pw, ph = ph, pw
            rects.append((ph + 2 * pad, pw + 2 * pad, i, turned))
        rects.sort(reverse=True)
        shelves, out, top = [], {}, 0  # shelf: [y, height, [[x, width, used height]]]
        for h, w, i, turned in rects:
            if w > size or h > size:
                return None
            spot = None
            for shelf in shelves:
                for col in shelf[2]:
                    if w <= col[1] and col[2] + h <= shelf[1]:
                        spot = (col[0], shelf[0] + col[2])
                        col[2] += h
                        break
                if spot:
                    break
                used = shelf[2][-1][0] + shelf[2][-1][1]
                if h <= shelf[1] and used + w <= size:
                    shelf[2].append([used, w, h])
                    spot = (used, shelf[0])
                    break
            if not spot:
                if top + h > size:
                    return None
                shelves.append([top, h, [[0, w, h]]])
                spot = (0, top)
                top += h
            out[i] = (spot[0] + pad, spot[1] + pad, w - 2 * pad, h - 2 * pad, turned)
        return out

    lo, hi, best = 1.0, 4000.0, None
    for _ in range(40):
        mid = (lo + hi) / 2
        got = attempt(mid)
        if got:
            lo, best = mid, got
        else:
            hi = mid
    if best is None:
        raise SystemExit("the room's surfaces do not fit the lightmap")
    return best, lo


def detail_uv(bm):
    """UV set 0: box mapping in metres, in glTF space, for the tiling layers."""
    layer = bm.loops.layers.uv["detail"]
    for face in bm.faces:
        n = face.normal  # Blender space
        gx, gy, gz = n.x, n.z, -n.y  # back to glTF axes
        ax = max((abs(gx), 0), (abs(gy), 1), (abs(gz), 2))[1]
        for loop in face.loops:
            x, y, z = loop.vert.co.x, loop.vert.co.z, -loop.vert.co.y
            if ax == 1:
                uv = (x, -z)
            elif ax == 0:
                uv = (z * (1 if gx < 0 else -1), y)
            else:
                uv = (x * (1 if gz > 0 else -1), y)
            loop[layer].uv = uv


# ---------------------------------------------------------------- room


def build(spec):
    W, D, H = spec["size"]["width"], spec["size"]["depth"], spec["size"]["height"]
    mats = spec["materials"]
    P = Parts(mats)
    # A light cove is a slot round the ceiling: the walls carry on up into it.
    cove = spec.get("ceiling", {}).get("cove")
    top = H + cove.get("rise", 0.12) if cove else H

    # Shell: floor, ceiling, four walls, all facing in.
    P.rect("floor", "floor", (0, 0, 0), (W / 2, 0, 0), (0, 0, -D / 2))
    walls = {
        "north": ((-W / 2, -D / 2), (W / 2, -D / 2), (0, 0, 1)),
        "south": ((W / 2, D / 2), (-W / 2, D / 2), (0, 0, -1)),
        "west": ((-W / 2, D / 2), (-W / 2, -D / 2), (1, 0, 0)),
        "east": ((W / 2, -D / 2), (W / 2, D / 2), (-1, 0, 0)),
    }
    wall_cfg = spec.get("walls", {})
    for name, (a, b, n) in walls.items():
        mid = ((a[0] + b[0]) / 2, top / 2, (a[1] + b[1]) / 2)
        u = ((b[0] - a[0]) / 2, 0, (b[1] - a[1]) / 2)
        P.rect("collision", "wall", mid, u, (0, top / 2, 0))
        length = math.hypot(b[0] - a[0], b[1] - a[1])
        yaw = math.atan2(n[0], n[2])
        if wall_cfg.get("kind") == "curtain":
            curtain(P, wall_cfg, a, b, n, H)
        elif spec.get("skirting", True):
            P.box("display", "trim", (mid[0] + n[0] * 0.008, 0.05, mid[2] + n[2] * 0.008), (length, 0.1, 0.016), yaw)

    ceiling = spec.get("ceiling", {"kind": "panels"})
    lights = build_ceiling(P, spec, ceiling, W, D, H)

    # Door: a closed panel in a frame, proud of the south wall.
    hang = {k: [(a, b, n, [])] for k, (a, b, n) in walls.items()}
    door = spec.get("door")
    if door:
        a, b, n = walls[door["wall"]]
        dirv = Vector((b[0] - a[0], 0, b[1] - a[1])).normalized()
        length = math.hypot(b[0] - a[0], b[1] - a[1])
        mid = Vector(((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2)) + dirv * door.get("offset", 0)
        yaw = math.atan2(n[0], n[2])
        nn = Vector(n)
        w, h = door["width"], door["height"]
        P.box("collision", "trim", mid + nn * 0.02 + v3(0, h / 2, 0), (w, h, 0.04), yaw)
        for s in (-1, 1):
            P.box("display", "trim", mid + dirv * s * (w / 2 + 0.04) + nn * 0.03 + v3(0, (h + 0.08) / 2, 0), (0.08, h + 0.08, 0.06), yaw)
        P.box("display", "trim", mid + nn * 0.03 + v3(0, h + 0.04, 0), (w + 0.16, 0.08, 0.06), yaw)
        P.box("display", "metal", mid + dirv * (w / 2 - 0.12) + nn * 0.07 + v3(0, 1.05, 0), (0.03, 0.22, 0.03), yaw)
        # art may not hang over the door
        t = (mid - Vector((a[0], 0, a[1]))).dot(dirv)
        hang[door["wall"]][0][3].append((t - w / 2 - 0.3, t + w / 2 + 0.3))

    # Freestanding partitions: more wall to hang on, both faces.
    hang_list = [x for v in hang.values() for x in v]
    for p in spec.get("partitions", []):
        L, T = p["length"], p.get("thickness", 0.24)
        ph = min(p.get("height", 3.0), H - 0.6)
        yaw = math.radians(p.get("rotation", 0))
        c = v3(p["x"], ph / 2, p["z"])
        P.box("collision", "wall", c, (L, ph, T), yaw)
        X, Z = v3(math.cos(yaw), 0, -math.sin(yaw)), v3(math.sin(yaw), 0, math.cos(yaw))
        for s in (1, -1):
            face = v3(p["x"], 0, p["z"]) + Z * s * (T / 2)
            a, b = face - X * s * L / 2, face + X * s * L / 2
            P.box("display", "trim", face + Z * s * 0.008 + v3(0, 0.06, 0), (L, 0.12, 0.016), yaw)
            hang_list.append(((a.x, a.z), (b.x, b.z), tuple(Z * s), []))

    for bench in spec.get("benches", []):
        yaw = math.radians(bench.get("rotation", 0))
        c = v3(bench["x"], 0, bench["z"])
        X = v3(math.cos(yaw), 0, -math.sin(yaw))
        if bench.get("style") == "plinth":
            # a cushion on a polished block, set back a little all round
            L, wide = bench.get("length", 2.2), bench.get("width", 0.62)
            P.box("collision", "metal", c + v3(0, 0.15, 0), (L, 0.3, wide), yaw)
            P.box("collision", "bench", c + v3(0, 0.37, 0), (L - 0.1, 0.14, wide - 0.1), yaw)
            continue
        P.box("collision", "bench", c + v3(0, 0.43, 0), (1.9, 0.06, 0.5), yaw, bottom=True)
        for s in (-1, 1):
            P.box("collision", "metal", c + X * s * 0.75 + v3(0, 0.2, 0), (0.06, 0.4, 0.44), yaw)

    for lamp in spec.get("lamps", []):
        # a floor lamp: foot, stem and a small glowing shade
        x, z, tall = lamp["x"], lamp["z"], lamp.get("height", 1.6)
        P.box("collision", lamp.get("stem", "metal"), (x, 0.012, z), (0.26, 0.024, 0.26))
        P.box("display", lamp.get("stem", "metal"), (x, tall / 2, z), (0.022, tall, 0.022), top=False)
        P.box("display", lamp.get("material", "lamp"), (x, tall + 0.09, z), (0.13, 0.18, 0.13), bottom=True)

    for cluster in spec.get("sculptures", []):
        sculpture(P, cluster)

    slots = art_slots(spec, hang_list)
    if wall_cfg.get("kind") == "curtain":
        # works hang on plaster panels standing proud of the curtain
        out = wall_cfg.get("gap", 0.1) + wall_cfg.get("depth", 0.14) + 0.04
        pad = wall_cfg.get("panel_pad", [0.3, 0.35])
        for s_ in slots:
            yaw = s_["yaw"]
            n = v3(math.sin(yaw), 0, math.cos(yaw))
            p = Vector(s_["position"]) + n * out
            w, h = s_["size"]
            ph = h + 2 * pad[1]
            P.box("collision", "panel", (p.x, p.y - h / 2 - pad[1] + ph / 2, p.z), (w + 2 * pad[0], ph, 0.06), yaw)
            q = p + n * 0.035
            s_["position"] = [q.x, q.y, q.z]
    lights += fixtures(P, spec, slots, H)
    return P, lights, slots


def curtain(P, cfg, a, b, n, H):
    """Pleated curtain hung just off a wall, floor to near the ceiling."""
    a, b, n = Vector((a[0], 0, a[1])), Vector((b[0], 0, b[1])), Vector(n)
    L = (b - a).length
    d = (b - a) / L
    pleat, depth, gap = cfg.get("pleat", 0.22), cfg.get("depth", 0.14), cfg.get("gap", 0.1)
    pelmet = cfg.get("pelmet", 0)
    top = H - (pelmet or cfg.get("top", 0.12))
    steps = max(8, int(L / pleat * cfg.get("facets", 8)))
    pts = []
    for i in range(steps + 1):
        t = L * i / steps
        o = gap + depth * (0.5 - 0.5 * math.cos(2 * math.pi * t / pleat))
        pts.append(a + d * t + n * o)
    hem = cfg.get("hem", 0)
    P.strip("display", cfg.get("material", "curtain"), [q + v3(0, hem, 0) for q in pts], (0, top - hem, 0))
    yaw = math.atan2(n.x, n.z)
    if pelmet:
        # a plaster band the curtain hangs from, down from the ceiling
        out = gap + depth + 0.05
        mid = (a + b) / 2 + n * (out / 2)
        P.box("display", cfg.get("pelmet_material", "wall"), (mid.x, H - pelmet / 2, mid.z), (L, pelmet, out), yaw, bottom=True, top=False)
        return
    # track along the top
    mid = (a + b) / 2 + n * (gap + depth / 2)
    P.box("display", cfg.get("track", "trim"), (mid.x, top + 0.03, mid.z), (L, 0.06, depth + 0.06), yaw)


def sculpture(P, c):
    """A cluster of soft spheres, seeded: the large ones stand on the floor
    and just touch, the small ones perch on them like bubbles."""
    import random

    rnd = random.Random(c.get("seed", 1))
    mats = c.get("materials", ["sphere"])
    lo, hi = c.get("size", [0.15, 0.8])
    sizes = sorted((lo + (hi - lo) * rnd.random() ** 1.8 for _ in range(c.get("count", 12))), reverse=True)
    placed = []

    def clear(centre, r, skip=None):
        return all(o is skip or (centre - o[0]).length >= (r + o[1]) * 0.98 for o in placed)

    for i, r in enumerate(sizes):
        centre = None
        bases = [o for o in placed if o[1] >= r * 1.6]
        if bases and rnd.random() < c.get("stack", 0.3):
            for _ in range(40):
                base = rnd.choice(bases)
                ang, tilt = rnd.random() * 2 * math.pi, 0.25 + 0.9 * rnd.random()
                dirv = v3(math.cos(ang) * math.sin(tilt), math.cos(tilt), math.sin(ang) * math.sin(tilt))
                at = base[0] + dirv * (base[1] + r) * 0.94
                if at.y >= r and clear(at, r, skip=base):
                    centre = at
                    break
        reach = c.get("radius", 1.5)
        while centre is None:
            for _ in range(60):
                ang, dist = rnd.random() * 2 * math.pi, reach * math.sqrt(rnd.random())
                at = v3(c["x"] + math.cos(ang) * dist, r * 0.97, c["z"] + math.sin(ang) * dist)
                if clear(at, r):
                    centre = at
                    break
            reach *= 1.15
        placed.append((centre, r))
        P.sphere("collision", mats[i % len(mats)], centre, r)


def fixtures(P, spec, slots, H):
    """Light fittings. Each is geometry that glows: the bake takes its light
    from these surfaces alone, so the light falls the way the fitting throws it."""
    lights = []
    ceiling = spec.get("ceiling", {})
    W, D = spec["size"]["width"], spec["size"]["depth"]
    cove = ceiling.get("cove")
    if cove:
        # A strip facing down, hidden up in the slot between ceiling and wall.
        s, y, mat = cove.get("slot", 0.16), H + cove.get("rise", 0.12), cove.get("material", "cove")
        P.rect("display", mat, (0, y, -D / 2 + s / 2), (W / 2, 0, 0), (0, 0, s / 2))
        P.rect("display", mat, (0, y, D / 2 - s / 2), (W / 2, 0, 0), (0, 0, s / 2))
        P.rect("display", mat, (-W / 2 + s / 2, y, 0), (s / 2, 0, 0), (0, 0, D / 2 - s))
        P.rect("display", mat, (W / 2 - s / 2, y, 0), (s / 2, 0, 0), (0, 0, D / 2 - s))
    dl = ceiling.get("downlights")
    if dl:
        sp = dl.get("spacing", 2.4)
        nx, nz = max(1, int(W / sp)), max(1, int(D / sp))
        r, rim = dl.get("size", 0.045), dl.get("rim", 0.025)
        for i in range(nx):
            for j in range(nz):
                x = -W / 2 + W * (i + 0.5) / nx
                z = -D / 2 + D * (j + 0.5) / nz
                # a shallow can proud of the ceiling, its lens a touch lower
                ring = [v3(x + (r + rim) * math.cos(2 * math.pi * k / 20), H, z + (r + rim) * math.sin(2 * math.pi * k / 20)) for k in range(21)]
                P.strip("display", dl.get("housing", "trim"), ring, (0, -0.01, 0))
                P.disc("display", dl.get("housing", "trim"), (x, H - 0.01, z), r + rim)
                P.disc("display", dl.get("material", "downlight"), (x, H - 0.012, z), r)
                if dl.get("power"):
                    lights.append(("spot", (x, H - 0.03, z), (x, 0, z), dl))
    sp = spec.get("spots", {})
    if sp.get("kind") == "washer":
        # Wall washers between the works: a bar that glows upwards and spills
        # a little downwards, so the wall itself carries the light.
        length, depth, tall = sp.get("bar", 1.3), sp.get("out", 0.088), sp.get("tall", 0.1)
        y = sp.get("height", 1.9)
        walls = {}
        for s_ in slots:
            n = v3(math.sin(s_["yaw"]), 0, math.cos(s_["yaw"]))
            p = Vector(s_["position"])
            walls.setdefault((round(s_["yaw"], 3), round(p.dot(n), 2)), []).append(s_)
        for (yaw, _), row in walls.items():
            n = v3(math.sin(yaw), 0, math.cos(yaw))
            d = v3(math.cos(yaw), 0, -math.sin(yaw))
            row.sort(key=lambda s_: Vector(s_["position"]).dot(d))
            for a, b in zip(row, row[1:]):
                pa, pb = Vector(a["position"]), Vector(b["position"])
                free = (pb - pa).length - (a["size"][0] + b["size"][0]) / 2
                bar = min(length, free - 0.25)
                if bar < 0.3:
                    continue
                c = (pa + pb) / 2 + n * (depth / 2 - 0.02)
                c.y = y
                P.box("display", sp.get("housing", "trim"), c, (bar, tall, depth), yaw, bottom=True)
                ux, uz = d * (bar / 2 - 0.01), n * (depth / 2 - 0.012)
                P.rect("display", sp.get("material", "washer"), c + v3(0, tall / 2 + 0.002, 0), ux, -uz)
                P.rect("display", sp.get("spill", "washer_spill"), c - v3(0, tall / 2 + 0.002, 0), ux, uz)
    return lights


def build_ceiling(P, spec, cfg, W, D, H):
    kind = cfg.get("kind", "panels")
    lights = []
    if kind == "panels":
        rows, cols = cfg.get("rows", 4), cfg.get("columns", 2)
        pw, pd = cfg.get("panel", [2.0, 1.6])
        P.rect("collision", "ceiling", (0, H, 0), (W / 2, 0, 0), (0, 0, D / 2))
        for r in range(rows):
            for c in range(cols):
                x = -W / 2 + W * (c + 0.5) / cols
                z = -D / 2 + D * (r + 0.5) / rows
                P.rect("collision", "light", (x, H - 0.035, z), (pw / 2, 0, 0), (0, 0, pd / 2))
                # a thin metal frame round each panel
                for s in (-1, 1):
                    P.box("display", "metal", (x + s * (pw / 2 + 0.02), H - 0.02, z), (0.04, 0.04, pd + 0.08))
                    P.box("display", "metal", (x, H - 0.02, z + s * (pd / 2 + 0.02)), (pw, 0.04, 0.04))
    elif kind == "flat":
        cove = cfg.get("cove")
        s = cove.get("slot", 0.16) if cove else 0
        P.rect("collision", "ceiling", (0, H, 0), (W / 2 - s, 0, 0), (0, 0, D / 2 - s))
        if cove:
            # the ceiling's edge turns up into the slot
            r = cove.get("rise", 0.12) / 2
            P.rect("collision", "ceiling", (0, H + r, -D / 2 + s), (-(W / 2 - s), 0, 0), (0, r, 0))
            P.rect("collision", "ceiling", (0, H + r, D / 2 - s), (W / 2 - s, 0, 0), (0, r, 0))
            P.rect("collision", "ceiling", (-W / 2 + s, H + r, 0), (0, 0, D / 2 - s), (0, r, 0))
            P.rect("collision", "ceiling", (W / 2 - s, H + r, 0), (0, 0, -(D / 2 - s)), (0, r, 0))
    elif kind == "lightbox":
        # one luminous ceiling behind a grid of thin mullions
        cell, m = cfg.get("cell", 1.2), cfg.get("mullion", 0.05)
        up, deep = cfg.get("recess", 0.12), cfg.get("deep", 0.16)
        nx, nz = max(1, round(W / cell)), max(1, round(D / cell))
        rings = cfg.get("rings", [])
        if rings:
            # A backlit panel is dimmer towards its frame: each cell is a
            # bright middle inside bands that fade out, [width, material]
            # from the edge in.
            for i in range(nx):
                for j in range(nz):
                    x0, x1 = -W / 2 + W * i / nx, -W / 2 + W * (i + 1) / nx
                    z0, z1 = -D / 2 + D * j / nz, -D / 2 + D * (j + 1) / nz
                    for width, mat in rings:
                        a0, a1, b0, b1 = x0 + width, x1 - width, z0 + width, z1 - width
                        for cx, cz, hx, hz in (
                            ((x0 + x1) / 2, (z0 + b0) / 2, (x1 - x0) / 2, width / 2),
                            ((x0 + x1) / 2, (z1 + b1) / 2, (x1 - x0) / 2, width / 2),
                            ((x0 + a0) / 2, (b0 + b1) / 2, width / 2, (b1 - b0) / 2),
                            ((x1 + a1) / 2, (b0 + b1) / 2, width / 2, (b1 - b0) / 2),
                        ):
                            P.rect("collision", mat, (cx, H + up, cz), (hx, 0, 0), (0, 0, hz))
                        x0, x1, z0, z1 = a0, a1, b0, b1
                    P.rect("collision", "light", ((x0 + x1) / 2, H + up, (z0 + z1) / 2), ((x1 - x0) / 2, 0, 0), (0, 0, (z1 - z0) / 2))
        else:
            P.rect("collision", "light", (0, H + up, 0), (W / 2, 0, 0), (0, 0, D / 2))
        for i in range(nx + 1):
            x = -W / 2 + W * i / nx
            P.box("collision", cfg.get("frame", "mullion"), (x, H + up - deep / 2, 0), (m, deep, D), bottom=True, top=False)
        for j in range(nz + 1):
            z = -D / 2 + D * j / nz
            P.box("collision", cfg.get("frame", "mullion"), (0, H + up - deep / 2, z), (W, deep, m), bottom=True, top=False)
        # the walls carry on up to the luminous plane
        for (cx, cz, ux, uz) in [(0, -D / 2, W / 2, 0), (0, D / 2, -W / 2, 0), (-W / 2, 0, 0, -D / 2), (W / 2, 0, 0, D / 2)]:
            P.rect("collision", "ceiling", (cx, H + up / 2, cz), (ux, 0, uz), (0, up / 2, 0))
    elif kind == "skylight":
        sw, sd = cfg.get("opening", [W * 0.5, D * 0.6])
        well = cfg.get("well", 0.8)
        # ceiling with a hole: four strips round the opening
        P.rect("collision", "ceiling", (0, H, -(D / 2 + sd / 2) / 2), (W / 2, 0, 0), (0, 0, (D - sd) / 4))
        P.rect("collision", "ceiling", (0, H, (D / 2 + sd / 2) / 2), (W / 2, 0, 0), (0, 0, (D - sd) / 4))
        P.rect("collision", "ceiling", (-(W / 2 + sw / 2) / 2, H, 0), ((W - sw) / 4, 0, 0), (0, 0, sd / 2))
        P.rect("collision", "ceiling", ((W / 2 + sw / 2) / 2, H, 0), ((W - sw) / 4, 0, 0), (0, 0, sd / 2))
        y = H + well / 2
        P.rect("collision", "ceiling", (0, y, -sd / 2), (sw / 2, 0, 0), (0, well / 2, 0))
        P.rect("collision", "ceiling", (0, y, sd / 2), (-sw / 2, 0, 0), (0, well / 2, 0))
        P.rect("collision", "ceiling", (-sw / 2, y, 0), (0, 0, -sd / 2), (0, well / 2, 0))
        P.rect("collision", "ceiling", (sw / 2, y, 0), (0, 0, sd / 2), (0, well / 2, 0))
        P.rect("collision", "light", (0, H + well, 0), (sw / 2, 0, 0), (0, 0, sd / 2))
    return lights


def art_slots(spec, surfaces):
    art = spec.get("art", {})
    w, h = art.get("width", 1.2), art.get("height", 1.2)
    gap, margin, centre = art.get("gap", 1.0), art.get("margin", 0.8), art.get("centre", 1.55)
    slots = []
    for a, b, n, blocked in surfaces:
        a, b = Vector((a[0], 0, a[1])), Vector((b[0], 0, b[1]))
        L = (b - a).length
        d = (b - a) / L
        # free spans between blocked intervals
        spans, start = [], margin
        for lo, hi in sorted(blocked):
            spans.append((start, lo))
            start = hi
        spans.append((start, L - margin))
        for lo, hi in spans:
            usable = hi - lo
            count = int((usable + gap) // (w + gap))
            if count < 1:
                continue
            total = count * w + (count - 1) * gap
            first = lo + (usable - total) / 2 + w / 2
            for i in range(count):
                t = first + i * (w + gap)
                p = a + d * t + Vector(n) * 0.03
                slots.append({"position": [p.x, centre, p.z], "yaw": math.atan2(n[0], n[2]), "size": [w, h]})
    return slots


# ---------------------------------------------------------------- blender


def albedo(m, library):
    """The colour light bounces off: `bounce` if the room sets one (a dark
    carpet may throw light back as if it were pale, so the ceiling above it
    is not left in the dark), else the tint, else the texture's mean."""
    if m.get("bounce"):
        return hex_linear(m["bounce"])
    if m.get("color"):
        return hex_linear(m["color"])
    return library.get(m.get("layer"), {}).get("mean", [0.5, 0.5, 0.5])


def ceiling_light(cfg):
    """The colour of the ceiling's own light: `color`, else `warmth` in kelvin."""
    return hex_linear(cfg["color"]) if cfg.get("color") else kelvin_rgb(cfg.get("warmth", 4500))


def make_materials(spec, library):
    out = {}
    for name, m in spec["materials"].items():
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes["Principled BSDF"]
        bsdf.inputs["Base Color"].default_value = (*albedo(m, library), 1)
        bsdf.inputs["Roughness"].default_value = m.get("roughness", 0.7)
        em = m.get("emission")
        if isinstance(em, dict):
            col = hex_linear(em["color"]) if em.get("color") else kelvin_rgb(em.get("warmth", 4000))
            bsdf.inputs["Emission Color"].default_value = (*col, 1)
            bsdf.inputs["Emission Strength"].default_value = em.get("strength", 10)
        # metals bake as their colour: light that bounces off them still counts
        out[name] = mat
    c = spec.get("ceiling", {})
    mat = bpy.data.materials.new("light")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    col = ceiling_light(c)
    bsdf.inputs["Base Color"].default_value = (*col, 1)
    bsdf.inputs["Emission Color"].default_value = (*col, 1)
    bsdf.inputs["Emission Strength"].default_value = c.get("strength", 8)
    out["light"] = mat
    return out


def add_spots(spec, slots, H):
    """Gallery track light: one soft spot per artwork, washing the wall."""
    cfg = spec.get("spots")
    if not cfg:
        return
    col = kelvin_rgb(cfg.get("warmth", 3200))
    for s in slots:
        x, y, z = s["position"]
        n = (math.sin(s["yaw"]), 0, math.cos(s["yaw"]))
        src = (x + n[0] * cfg.get("reach", 1.4), H - 0.15, z + n[2] * cfg.get("reach", 1.4))
        light = bpy.data.lights.new("spot", "SPOT")
        light.energy = cfg.get("power", 120)
        light.color = col
        light.spot_size = math.radians(cfg.get("angle", 38))
        light.spot_blend = 0.6
        light.shadow_soft_size = 0.08
        obj = bpy.data.objects.new("spot", light)
        bpy.context.scene.collection.objects.link(obj)
        obj.location = B(src)
        direction = Vector(B((x, y, z))) - Vector(B(src))
        obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def add_fixture_lights(lights):
    """Real lights behind the glowing fittings, so the bake gets clean, shaped light."""
    for kind, src, target, cfg in lights:
        col = kelvin_rgb(cfg.get("warmth", 3000)) if not cfg.get("color") else hex_linear(cfg["color"])
        if kind == "spot":
            light = bpy.data.lights.new("downlight", "SPOT")
            light.spot_size = math.radians(cfg.get("angle", 100))
            light.spot_blend = 0.8
            light.shadow_soft_size = cfg.get("soft", 0.06)
        else:
            light = bpy.data.lights.new("washer", "AREA")
            light.shape = "RECTANGLE"
            light.size = cfg.get("width", 1.0)
            light.size_y = 0.04
            light.spread = math.radians(cfg.get("spread", 120))
        light.energy = cfg.get("power", 40)
        light.color = col
        obj = bpy.data.objects.new(light.name, light)
        bpy.context.scene.collection.objects.link(obj)
        obj.location = B(src)
        direction = Vector(B(target)) - Vector(B(src))
        obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def placeholders(slots):
    objs = []
    for i, s in enumerate(slots):
        mesh = bpy.data.meshes.new(f"slot_{i}")
        # a unit quad in glTF x/y facing glTF +z
        mesh.from_pydata([B((-0.5, -0.5, 0)), B((0.5, -0.5, 0)), B((0.5, 0.5, 0)), B((-0.5, 0.5, 0))], [], [(0, 1, 2, 3)])
        obj = bpy.data.objects.new(f"slot_{i}", mesh)
        bpy.context.scene.collection.objects.link(obj)
        obj.location = B(s["position"])
        obj.rotation_euler = (0, 0, s["yaw"])
        obj.scale = (s["size"][0], 1, s["size"][1])
        obj.hide_render = True
        objs.append(obj)
    return objs


def bake(objs, size, samples, path, seams=()):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    # Saturated rooms get their colour from many soft bounces.
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 8
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_denoising = False
    image = bpy.data.images.new("lightmap", size, size, float_buffer=True, alpha=True)
    for o in objs:
        o.data.uv_layers.active = o.data.uv_layers["lightmap"]
        for mat in o.data.materials:
            nodes = mat.node_tree.nodes
            node = nodes.get("lightmap") or nodes.new("ShaderNodeTexImage")
            node.name = "lightmap"
            node.image = image
            nodes.active = node
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    # No margin from the bake: it lets one object's margin overwrite its
    # neighbours' texels. Charts are grown here instead, each into its own
    # half of the gap.
    scene.render.bake.margin = 0
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, use_clear=True, margin=0)
    covered = grow(image, None)
    denoise(image)
    stitch(image, seams)
    grow(image, covered)
    image.filepath_raw = str(path)
    image.file_format = "OPEN_EXR"
    scene.render.image_settings.exr_codec = "ZIP"
    image.save(filepath=str(path))
    for o in objs:
        o.data.uv_layers.active = o.data.uv_layers["detail"]
        for mat in o.data.materials:
            node = mat.node_tree.nodes.get("lightmap")
            if node:
                mat.node_tree.nodes.remove(node)


def grow(image, covered, steps=PAD):
    """Spreads every chart `steps` texels outwards into the empty texels
    round it, so filtering at a chart's edge reads its own light. `covered`
    is the mask of baked texels (None: read it from the bake's alpha)."""
    import numpy as np

    w, h = image.size
    px = np.empty(w * h * 4, dtype=np.float32)
    image.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    if covered is None:
        covered = px[..., 3] > 0.5
    rgb, have = px[..., :3].copy(), covered.copy()
    rgb[~have] = 0
    for _ in range(steps):
        total = np.zeros_like(rgb)
        count = np.zeros((h, w), dtype=np.float32)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dx or dy:
                    ys = slice(max(dy, 0), h + min(dy, 0))
                    yd = slice(max(-dy, 0), h + min(-dy, 0))
                    xs = slice(max(dx, 0), w + min(dx, 0))
                    xd = slice(max(-dx, 0), w + min(-dx, 0))
                    total[yd, xd] += rgb[ys, xs] * have[ys, xs, None]
                    count[yd, xd] += have[ys, xs]
        fill = ~have & (count > 0)
        rgb[fill] = total[fill] / count[fill][:, None]
        have = have | fill
    px[..., :3] = rgb
    px[..., 3] = 1
    image.pixels.foreach_set(px.reshape(-1))
    return covered


def stitch(image, seams):
    """A round surface cut into charts: along each cut the two charts' edge
    texels show the same points, so both take their average and no line
    shows where they meet."""
    import numpy as np

    if not seams:
        return
    w, h = image.size
    px = np.empty(w * h * 4, dtype=np.float32)
    image.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    for _ in range(2):
        for a0, a1, b0, b1 in seams:
            n = int(max(abs(a1[0] - a0[0]), abs(a1[1] - a0[1]), abs(b1[0] - b0[0]), abs(b1[1] - b0[1]))) + 1
            for k in range(n + 1):
                t = k / n
                ax, ay = round(a0[0] + (a1[0] - a0[0]) * t), round(a0[1] + (a1[1] - a0[1]) * t)
                bx, by = round(b0[0] + (b1[0] - b0[0]) * t), round(b0[1] + (b1[1] - b0[1]) * t)
                mean = (px[ay, ax, :3] + px[by, bx, :3]) / 2
                px[ay, ax, :3] = mean
                px[by, bx, :3] = mean
    image.pixels.foreach_set(px.reshape(-1))


def denoise(image):
    """Open Image Denoise's lightmap filter: a few hundred samples look like thousands."""
    try:
        import numpy as np
        import pyoidn
    except ImportError:
        print("pyoidn missing: lightmap left noisy (pip install pyoidn)")
        return
    w, h = image.size
    px = np.empty(w * h * 4, dtype=np.float32)
    image.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    clean = pyoidn.denoise(np.ascontiguousarray(px[..., :3]), hdr=True, filter_type=pyoidn.OIDN_FILTER_TYPE_RT_LIGHTMAP)
    px[..., :3] = np.maximum(clean, 0)
    image.pixels.foreach_set(px.reshape(-1))


def write_rgbm(exr_image_path, png_path, rng=16.0):
    """The web copy: RGBM in 8 bits (value = rgb * a * range)."""
    import numpy as np
    from PIL import Image

    img = bpy.data.images.load(str(exr_image_path))
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    rgb = px.reshape(h, w, 4)[::-1, :, :3] / rng
    m = np.clip(np.max(rgb, -1, keepdims=True), 1 / 255, 1)
    m = np.ceil(m * 255) / 255
    out = np.concatenate([np.clip(rgb / m, 0, 1), m], -1)
    Image.fromarray((out * 255 + 0.5).astype(np.uint8), "RGBA").save(png_path)


def probe_eye(spec):
    """Where the reflection probe looks from: eye height, as near the middle
    of the room as it can stand clear of sculptures and partitions."""
    if spec.get("probe", {}).get("eye"):
        return spec["probe"]["eye"]
    W, D = spec["size"]["width"], spec["size"]["depth"]
    blocks = [(c["x"], c["z"], c.get("radius", 1.5) + c.get("size", [0.15, 0.8])[1]) for c in spec.get("sculptures", [])]
    blocks += [(p["x"], p["z"], p["length"] / 2) for p in spec.get("partitions", [])]
    blocks += [(b["x"], b["z"], 1.0) for b in spec.get("benches", [])]
    best, at = -1e9, (0.0, 0.0)
    for i in range(int(W) * 2 + 1):
        for j in range(int(D) * 2 + 1):
            x, z = -W / 2 + i * 0.5, -D / 2 + j * 0.5
            room = min(W / 2 - abs(x), D / 2 - abs(z), *[math.hypot(x - bx, z - bz) - r for bx, bz, r in blocks])
            score = min(room, 2.5) - 0.05 * math.hypot(x, z)
            if score > best:
                best, at = score, (x, z)
    return [at[0], 1.6, at[1]]


def render_probe(spec, path, eye, samples=128):
    """Reflection probe: an equirect panorama from `eye`, centred on +x."""
    scene = bpy.context.scene
    cam_data = bpy.data.cameras.new("probe")
    cam_data.type = "PANO"
    cam_data.panorama_type = "EQUIRECTANGULAR"
    cam = bpy.data.objects.new("probe", cam_data)
    scene.collection.objects.link(cam)
    cam.location = B(eye)
    cam.rotation_euler = (math.pi / 2, 0, -math.pi / 2)
    scene.camera = cam
    scene.render.resolution_x, scene.render.resolution_y = 1024, 512
    scene.render.resolution_percentage = 100
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.render.image_settings.file_format = "OPEN_EXR"
    scene.render.image_settings.color_depth = "16"
    scene.render.image_settings.exr_codec = "ZIP"
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam)


def web_materials(spec):
    """room.json's materials: emissive ones carry their colour and strength."""
    out = {}
    for name, m in spec["materials"].items():
        em = m.get("emission")
        if isinstance(em, dict):
            col = hex_linear(em["color"]) if em.get("color") else kelvin_rgb(em.get("warmth", 4000))
            out[name] = {"emission": col, "strength": em.get("strength", 10) * em.get("web", 1)}
        else:
            out[name] = m
    c = spec.get("ceiling", {})
    out["light"] = {"emission": ceiling_light(c), "strength": c.get("strength", 8) * c.get("web", 1)}
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("spec")
    ap.add_argument("out")
    ap.add_argument("--size", type=int, default=2048)
    ap.add_argument("--samples", type=int, default=256)
    ap.add_argument("--library", default=str(Path(__file__).with_name("library") / "library.json"))
    args = ap.parse_args()
    spec = json.loads(Path(args.spec).read_text())
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    world = bpy.data.worlds.new("world")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0
    bpy.context.scene.world = world

    P, lights, slots = build(spec)
    library = json.loads(Path(args.library).read_text()) if Path(args.library).exists() else {}
    mats = make_materials(spec, library)
    groups, density = P.build(mats, args.size)
    print(f"lightmap: {len(P.charts)} charts, {density:.1f} texels per metre on the floor")
    if spec.get("spots", {}).get("kind", "spot") == "spot":
        add_spots(spec, slots, spec["size"]["height"])
    add_fixture_lights(lights)
    baked = [o for objs in groups.values() for o in objs]
    bake(baked, args.size, args.samples, out / "light.exr", P.seams)
    write_rgbm(out / "light.exr", out / "light.rgbm.png")
    eye = probe_eye(spec)
    render_probe(spec, out / "probe.exr", eye)
    write_rgbm(out / "probe.exr", out / "probe.rgbm.png")

    # Oncyber's node names: one empty per group at the root.
    for name, objs in list(groups.items()) + [("placeholder", placeholders(slots))]:
        empty = bpy.data.objects.new(name, None)
        bpy.context.scene.collection.objects.link(empty)
        for o in objs:
            o.parent = empty
    for o in bpy.data.objects:
        if o.type == "LIGHT":
            bpy.data.objects.remove(o)
    bpy.ops.export_scene.gltf(filepath=str(out / "room.glb"), export_format="GLB", export_yup=True, export_texcoords=True, export_normals=True, export_materials="EXPORT", export_image_format="NONE")  # materials by name only: the web side builds them from room.json

    W, D, H = spec["size"]["width"], spec["size"]["depth"], spec["size"]["height"]
    room = {
        # Bumped on every build: the engine caches models by address.
        "version": int(time.time()),
        "name": spec["name"],
        "materials": web_materials(spec),
        "slots": slots,
        # The follow camera sits about 3 m behind the visitor (the room is
        # shown at 1.9 units a metre), and the avatar fades when it is pulled
        # much closer: leave room behind spawn, so the first view is not a
        # corner.
        "spawn": spec.get("spawn", {"x": 0, "z": max(0.0, D / 2 - 5.5), "yaw": 0}),
        "probe": {"low": [-W / 2, 0, -D / 2], "high": [W / 2, H, D / 2], "eye": eye},
        "exposure": spec.get("exposure", 1.0),
        "lightmap": {"file": "light.rgbm.png", "hdr": "light.exr", "rgbm": 16, "size": args.size, "samples": args.samples},
    }
    (out / "room.json").write_text(json.dumps(room, indent=1))
    print("slots", len(slots))


if __name__ == "__main__":
    main()
