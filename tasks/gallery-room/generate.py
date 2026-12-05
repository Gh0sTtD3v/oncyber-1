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


class Parts:
    """Collects quads per (group, material) and turns them into objects."""

    def __init__(self):
        self.meshes = {}

    def rect(self, group, mat, centre, u, v):
        """A rectangle centre +- u +- v; it faces u x v."""
        c, u, v = Vector(centre), Vector(u), Vector(v)
        quad = [c - u - v, c + u - v, c + u + v, c - u + v]
        self.meshes.setdefault((group, mat), []).append(quad)

    def box(self, group, mat, centre, size, yaw=0.0, bottom=False):
        """An axis box turned by yaw about y; faces point outwards."""
        hx, hy, hz = size[0] / 2, size[1] / 2, size[2] / 2
        cs, sn = math.cos(yaw), math.sin(yaw)
        X, Y, Z = v3(cs, 0, -sn), v3(0, 1, 0), v3(sn, 0, cs)
        c = Vector(centre)
        self.rect(group, mat, c + Y * hy, X * hx, -Z * hz)  # top
        if bottom:
            self.rect(group, mat, c - Y * hy, X * hx, Z * hz)
        self.rect(group, mat, c + Z * hz, X * hx, Y * hy)  # +z
        self.rect(group, mat, c - Z * hz, -X * hx, Y * hy)  # -z
        self.rect(group, mat, c + X * hx, -Z * hz, Y * hy)  # +x
        self.rect(group, mat, c - X * hx, Z * hz, Y * hy)  # -x

    def build(self, materials):
        groups = {}
        for (group, mat), quads in self.meshes.items():
            mesh = bpy.data.meshes.new(f"{group}_{mat}")
            bm = bmesh.new()
            for quad in quads:
                verts = [bm.verts.new(B(p)) for p in quad]
                bm.faces.new(verts)
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
            detail_uv(bm)
            bm.to_mesh(mesh)
            bm.free()
            mesh.uv_layers.new(name="lightmap")
            mesh.materials.append(materials[mat])
            obj = bpy.data.objects.new(f"{group}_{mat}", mesh)
            bpy.context.scene.collection.objects.link(obj)
            groups.setdefault(group, []).append(obj)
        return groups


def detail_uv(bm):
    """UV set 0: box mapping in metres, in glTF space, for the tiling layers."""
    layer = bm.loops.layers.uv.new("detail")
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
    P = Parts()

    # Shell: floor, ceiling, four walls, all facing in.
    P.rect("floor", "floor", (0, 0, 0), (W / 2, 0, 0), (0, 0, -D / 2))
    walls = {
        "north": ((-W / 2, -D / 2), (W / 2, -D / 2), (0, 0, 1)),
        "south": ((W / 2, D / 2), (-W / 2, D / 2), (0, 0, -1)),
        "west": ((-W / 2, D / 2), (-W / 2, -D / 2), (1, 0, 0)),
        "east": ((W / 2, -D / 2), (W / 2, D / 2), (-1, 0, 0)),
    }
    for name, (a, b, n) in walls.items():
        mid = ((a[0] + b[0]) / 2, H / 2, (a[1] + b[1]) / 2)
        u = ((b[0] - a[0]) / 2, 0, (b[1] - a[1]) / 2)
        P.rect("collision", "wall", mid, u, (0, H / 2, 0))
        # skirting
        length = math.hypot(b[0] - a[0], b[1] - a[1])
        yaw = math.atan2(n[0], n[2])
        P.box("display", "trim", (mid[0] + n[0] * 0.008, 0.06, mid[2] + n[2] * 0.008), (length, 0.12, 0.016), yaw)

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
        P.box("collision", "bench", c + v3(0, 0.43, 0), (1.9, 0.06, 0.5), yaw, bottom=True)
        for s in (-1, 1):
            P.box("collision", "metal", c + X * s * 0.75 + v3(0, 0.2, 0), (0.06, 0.4, 0.44), yaw)

    slots = art_slots(spec, hang_list)
    return P, lights, slots


def build_ceiling(P, spec, cfg, W, D, H):
    kind = cfg.get("kind", "panels")
    lights = []
    if kind == "panels":
        rows, cols = cfg.get("rows", 4), cfg.get("columns", 2)
        pw, pd = cfg.get("panel", [2.0, 1.6])
        P.rect("display", "ceiling", (0, H, 0), (W / 2, 0, 0), (0, 0, D / 2))
        for r in range(rows):
            for c in range(cols):
                x = -W / 2 + W * (c + 0.5) / cols
                z = -D / 2 + D * (r + 0.5) / rows
                P.rect("display", "light", (x, H - 0.035, z), (pw / 2, 0, 0), (0, 0, pd / 2))
                # a thin metal frame round each panel
                for s in (-1, 1):
                    P.box("display", "metal", (x + s * (pw / 2 + 0.02), H - 0.02, z), (0.04, 0.04, pd + 0.08))
                    P.box("display", "metal", (x, H - 0.02, z + s * (pd / 2 + 0.02)), (pw, 0.04, 0.04))
    elif kind == "skylight":
        sw, sd = cfg.get("opening", [W * 0.5, D * 0.6])
        well = cfg.get("well", 0.8)
        # ceiling with a hole: four strips round the opening
        P.rect("display", "ceiling", (0, H, -(D / 2 + sd / 2) / 2), (W / 2, 0, 0), (0, 0, (D - sd) / 4))
        P.rect("display", "ceiling", (0, H, (D / 2 + sd / 2) / 2), (W / 2, 0, 0), (0, 0, (D - sd) / 4))
        P.rect("display", "ceiling", (-(W / 2 + sw / 2) / 2, H, 0), ((W - sw) / 4, 0, 0), (0, 0, sd / 2))
        P.rect("display", "ceiling", ((W / 2 + sw / 2) / 2, H, 0), ((W - sw) / 4, 0, 0), (0, 0, sd / 2))
        y = H + well / 2
        P.rect("display", "ceiling", (0, y, -sd / 2), (sw / 2, 0, 0), (0, well / 2, 0))
        P.rect("display", "ceiling", (0, y, sd / 2), (-sw / 2, 0, 0), (0, well / 2, 0))
        P.rect("display", "ceiling", (-sw / 2, y, 0), (0, 0, -sd / 2), (0, well / 2, 0))
        P.rect("display", "ceiling", (sw / 2, y, 0), (0, 0, sd / 2), (0, well / 2, 0))
        P.rect("display", "light", (0, H + well, 0), (sw / 2, 0, 0), (0, 0, sd / 2))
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
    """The colour light bounces off: the tint if the room sets one, else the texture's mean."""
    if m.get("color"):
        return hex_linear(m["color"])
    return library.get(m.get("layer"), {}).get("mean", [0.5, 0.5, 0.5])


def make_materials(spec, library):
    out = {}
    for name, m in spec["materials"].items():
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes["Principled BSDF"]
        bsdf.inputs["Base Color"].default_value = (*albedo(m, library), 1)
        bsdf.inputs["Roughness"].default_value = m.get("roughness", 0.7)
        # metals bake as their colour: light that bounces off them still counts
        out[name] = mat
    c = spec.get("ceiling", {})
    mat = bpy.data.materials.new("light")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    col = kelvin_rgb(c.get("warmth", 4500))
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


def lightmap_uvs(objs, size):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.data.uv_layers.active = o.data.uv_layers["lightmap"]
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    # Islands sit 8 texels apart: bicubic sampling reads 2 texels round each
    # point, and the bake's margin fills the gaps with the edge colour.
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(margin_method="FRACTION", margin=8 / size, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")
    for o in objs:
        o.data.uv_layers.active = o.data.uv_layers["detail"]
        o.data.uv_layers["detail"].active_render = True


def bake(objs, size, samples, path):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 5
    scene.cycles.use_denoising = False
    image = bpy.data.images.new("lightmap", size, size, float_buffer=True, alpha=False)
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
    scene.render.bake.margin = 16
    scene.render.bake.margin_type = "EXTEND"
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, use_clear=True, margin=16)
    denoise(image)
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


def render_probe(spec, path, samples=128):
    """Reflection probe: an equirect panorama from the middle of the room, centred on +x."""
    scene = bpy.context.scene
    cam_data = bpy.data.cameras.new("probe")
    cam_data.type = "PANO"
    cam_data.panorama_type = "EQUIRECTANGULAR"
    cam = bpy.data.objects.new("probe", cam_data)
    scene.collection.objects.link(cam)
    cam.location = B((0, 1.6, 0))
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

    P, _, slots = build(spec)
    library = json.loads(Path(args.library).read_text()) if Path(args.library).exists() else {}
    mats = make_materials(spec, library)
    groups = P.build(mats)
    add_spots(spec, slots, spec["size"]["height"])
    baked = [o for objs in groups.values() for o in objs]
    lightmap_uvs(baked, args.size)
    bake(baked, args.size, args.samples, out / "light.exr")
    write_rgbm(out / "light.exr", out / "light.rgbm.png")
    render_probe(spec, out / "probe.exr")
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
        "name": spec["name"],
        "materials": spec["materials"] | {"light": {"emission": kelvin_rgb(spec.get("ceiling", {}).get("warmth", 4500)), "strength": spec.get("ceiling", {}).get("strength", 8)}},
        "slots": slots,
        "spawn": spec.get("spawn", {"x": 0, "z": D / 2 - 1.5, "yaw": 0}),
        "probe": {"low": [-W / 2, 0, -D / 2], "high": [W / 2, H, D / 2], "eye": [0, 1.6, 0]},
        "exposure": spec.get("exposure", 1.0),
        "lightmap": {"file": "light.rgbm.png", "hdr": "light.exr", "rgbm": 16, "size": args.size, "samples": args.samples},
    }
    (out / "room.json").write_text(json.dumps(room, indent=1))
    print("slots", len(slots))


if __name__ == "__main__":
    main()
