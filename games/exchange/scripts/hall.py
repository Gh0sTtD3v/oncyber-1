# Builds the hall in Blender from src/layout.js, bakes its light with Cycles
# (a path tracer: soft bounce light, shadows from every panel) and writes
#
#   src/assets/hall.glb       the hall's still parts, one mesh, lightmap uvs
#   src/assets/lightmap.jpg   the light falling on them, over SCALE
#
# Run with Blender's Python (the `bpy` package from PyPI, or Blender itself):
#
#   node scripts/layout-json.mjs > /tmp/layout.json
#   python scripts/hall.py /tmp/layout.json [--samples 256] [--size 2048] [--gpu]
#
# Coordinates: the game's (x, y up, z) is Blender's (x, -z, y); the glTF
# exporter turns it back.
import json
import math
import os
import sys

import bpy  # first: it brings bmesh
import bmesh
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, "..", "src", "assets")

args = sys.argv[1:]
layout = json.load(open(args[0]))
SAMPLES = int(args[args.index("--samples") + 1]) if "--samples" in args else 256
SIZE = int(args[args.index("--size") + 1]) if "--size" in args else 2048
GPU = "--gpu" in args
# The lightmap stores light / SCALE (the game multiplies it back).
SCALE = 2.0

HALL = layout["HALL"]
X, Z, H = HALL["x"], HALL["z"], HALL["height"]

# ------------------------------------------------------------------ scene
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = False
scene.cycles.max_bounces = 6
scene.cycles.diffuse_bounces = 4
scene.cycles.glossy_bounces = 1
if GPU:
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA", "METAL", "HIP"):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
            if any(d.type == kind for d in prefs.devices):
                for d in prefs.devices:
                    d.use = True
                scene.cycles.device = "GPU"
                print("bake on", kind)
                break
        except TypeError:
            continue
world = bpy.data.worlds.new("dark")
world.color = (0, 0, 0)
scene.world = world


def paint(name, color, rough=0.6, emit=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = rough
    if emit:
        bsdf.inputs["Emission Color"].default_value = (*color, 1)
        bsdf.inputs["Emission Strength"].default_value = emit
    return m


# Linear colours. The game draws each with the same albedo (hall.js).
PAINTS = {
    "floor": paint("floor", (0.17, 0.17, 0.175), 0.3),
    "wall": paint("wall", (0.80, 0.80, 0.81)),
    "ceiling": paint("ceiling", (0.82, 0.82, 0.83)),
    "white": paint("white", (0.86, 0.86, 0.86), 0.4),
    "graphite": paint("graphite", (0.045, 0.045, 0.05), 0.35),
    "panel": paint("panel", (1.0, 1.0, 0.98), 0.5, emit=3.0),
}
SCREEN_GLOW = paint("screen", (0.85, 0.87, 0.9), 0.5, emit=1.2)

pieces = []  # (bmesh, material name)


def b(x, y, z):
    """The game's point in Blender's axes."""
    return (x, -z, y)


def box(lo, hi, mat, bevel=0.012, drop=("bottom",)):
    """An axis-aligned box from the game's lo to hi corners."""
    bm = bmesh.new()
    x0, y0, z0 = lo
    x1, y1, z1 = hi
    corners = [b(x, y, z) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]
    bmesh.ops.create_cube(bm, size=1)
    # Scale the unit cube to the box.
    cx = sum(c[0] for c in corners) / 8
    cy = sum(c[1] for c in corners) / 8
    cz = sum(c[2] for c in corners) / 8
    sx = abs(x1 - x0)
    sy = abs(z1 - z0)
    sz = abs(y1 - y0)
    for v in bm.verts:
        v.co = (cx + v.co.x * sx, cy + v.co.y * sy, cz + v.co.z * sz)
    if bevel and min(sx, sy, sz) > bevel * 3:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=bevel,
            segments=2,
            affect="EDGES",
            profile=0.5,
        )
    # Faces nobody sees: under the box on the floor, against a wall.
    gone = []
    for f in bm.faces:
        n = f.normal
        c = f.calc_center_median()
        if "bottom" in drop and n.z < -0.9 and c.z < 0.01:
            gone.append(f)
        if "wall" in drop and abs(n.x) + abs(n.y) > 0.9:
            # The face flush with a wall of the hall.
            if (abs(abs(c.x) - X) < 0.02 and abs(n.x) > 0.9) or (
                abs(abs(c.y) - Z) < 0.02 and abs(n.y) > 0.9
            ):
                gone.append(f)
    bmesh.ops.delete(bm, geom=list(set(gone)), context="FACES")
    pieces.append((bm, mat))


def plane(o, u, v, mat):
    """A quad from the game's corner o along u and v (normal u x v)."""
    bm = bmesh.new()
    ps = [
        o,
        [o[i] + u[i] for i in range(3)],
        [o[i] + u[i] + v[i] for i in range(3)],
        [o[i] + v[i] for i in range(3)],
    ]
    vs = [bm.verts.new(b(*p)) for p in ps]
    bm.faces.new(vs)
    # Some cuts, so the bake's uv islands are not one long sliver.
    bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=3, use_grid_fill=True)
    pieces.append((bm, mat))


# The room: floor, ceiling, walls facing in.
plane([-X, 0, Z], [2 * X, 0, 0], [0, 0, -2 * Z], "floor")
plane([-X, H, -Z], [2 * X, 0, 0], [0, 0, 2 * Z], "ceiling")
plane([-X, 0, -Z], [2 * X, 0, 0], [0, H, 0], "wall")
plane([X, 0, Z], [-2 * X, 0, 0], [0, H, 0], "wall")
plane([-X, 0, Z], [0, 0, -2 * Z], [0, H, 0], "wall")
plane([X, 0, -Z], [0, 0, 2 * Z], [0, H, 0], "wall")

# A dark shadow line where the walls meet the floor.
g, t = 0.035, 0.008
box([-X, 0, -Z], [X, g, -Z + t], "graphite", 0, ("bottom", "wall"))
box([-X, 0, Z - t], [X, g, Z], "graphite", 0, ("bottom", "wall"))
box([-X, 0, -Z + t], [-X + t, g, Z - t], "graphite", 0, ("bottom", "wall"))
box([X - t, 0, -Z + t], [X, g, Z - t], "graphite", 0, ("bottom", "wall"))

# The ticker's band round the walls.
T = layout["TICKER"]
y0, y1, d = T["y"] - T["h"] / 2 - 0.06, T["y"] + T["h"] / 2 + 0.06, 0.1
box([-X, y0, -Z], [X, y1, -Z + d], "graphite", 0.01, ("wall",))
box([-X, y0, Z - d], [X, y1, Z], "graphite", 0.01, ("wall",))
box([-X, y0, -Z + d], [-X + d, y1, Z - d], "graphite", 0.01, ("wall",))
box([X - d, y0, -Z + d], [X, y1, Z - d], "graphite", 0.01, ("wall",))

# The ceiling's light boxes: a glowing panel in a white rim.
for p in layout["PANELS"]:
    x0, x1 = p["x"] - p["w"] / 2, p["x"] + p["w"] / 2
    z0, z1 = p["z"] - p["d"] / 2, p["z"] + p["d"] / 2
    plane([x0, H - 0.07, z1], [x1 - x0, 0, 0], [0, 0, z0 - z1], "panel")
    r = 0.09
    box([x0 - r, H - 0.08, z0 - r], [x1 + r, H, z0], "white", 0.01, ())
    box([x0 - r, H - 0.08, z1], [x1 + r, H, z1 + r], "white", 0.01, ())
    box([x0 - r, H - 0.08, z0], [x0, H, z1], "white", 0.01, ())
    box([x1, H - 0.08, z0], [x1 + r, H, z1], "white", 0.01, ())

# Screens: a slim graphite case behind each wall screen; every screen
# glows a little in the bake (the game draws its picture on top).
screens = []
for name, s in layout["SCREENS"].items():
    yaw = s["yaw"]
    right = (math.cos(yaw), 0, -math.sin(yaw))
    fwd = (math.sin(yaw), 0, math.cos(yaw))
    if not s.get("post") and not s.get("desk"):
        m = 0.05
        corners = []
        for a in (-1, 1):
            for c in (-1, 1):
                for depth in (-0.12, -0.02):
                    corners.append(
                        (
                            s["x"] + right[0] * a * (s["w"] / 2 + m) + fwd[0] * depth,
                            s["y"] + c * (s["h"] / 2 + m),
                            s["z"] + right[2] * a * (s["w"] / 2 + m) + fwd[2] * depth,
                        )
                    )
        lo = [min(c[i] for c in corners) for i in range(3)]
        hi = [max(c[i] for c in corners) for i in range(3)]
        box(lo, hi, "graphite", 0.012, ("wall",))
    o = [
        s["x"] - right[0] * s["w"] / 2 + fwd[0] * 0.004,
        s["y"] - s["h"] / 2,
        s["z"] - right[2] * s["w"] / 2 + fwd[2] * 0.004,
    ]
    screens.append((o, [right[0] * s["w"], 0, right[2] * s["w"]], [0, s["h"], 0]))

# The trading post: a white counter, a graphite housing for its screens.
P = layout["POST"]
box(
    [P["x"] - P["half"], 0, P["z"] - P["half"]],
    [P["x"] + P["half"], P["counter"], P["z"] + P["half"]],
    "white",
    0.03,
)
box(
    [P["x"] - P["housing"], P["counter"], P["z"] - P["housing"]],
    [P["x"] + P["housing"], P["housingTop"], P["z"] + P["housing"]],
    "graphite",
    0.03,
)

# Trading desks and their monitors' backs.
D = layout["DESK"]
for dk in layout["DESKS"]:
    box(
        [dk["x"] - D["depth"] / 2, 0, dk["z"] - D["length"] / 2],
        [dk["x"] + D["depth"] / 2, D["height"], dk["z"] + D["length"] / 2],
        "white",
        0.025,
    )
    box(
        [dk["x"] - 0.05 + dk["out"] * 0.06, D["height"], dk["z"] - 0.6],
        [dk["x"] + 0.05 + dk["out"] * 0.06, 1.56, dk["z"] + 0.6],
        "graphite",
        0.015,
    )

# Pilasters up to the ticker.
top = T["y"] - T["h"] / 2 - 0.08
half, deep = 0.35, 0.3
PL = layout["PILASTERS"]
for x in PL["x"]:
    for z in (-Z, Z):
        box(
            [x - half, 0, min(z, z - math.copysign(deep, z))],
            [x + half, top, max(z, z - math.copysign(deep, z))],
            "wall",
            0.02,
            ("bottom", "wall"),
        )
for z in PL["z"]:
    for x in (-X, X):
        box(
            [min(x, x - math.copysign(deep, x)), 0, z - half],
            [max(x, x - math.copysign(deep, x)), top, z + half],
            "wall",
            0.02,
            ("bottom", "wall"),
        )

# Plinths.
for key in ("CREDIT_PLINTH", "BALANCE_PLINTH"):
    p = layout[key]
    box(
        [p["x"] - p["half"], 0, p["z"] - p["half"]],
        [p["x"] + p["half"], p["height"], p["z"] + p["half"]],
        "white",
        0.03,
    )

# ------------------------------------------------------------- one mesh
order = list(PAINTS)
mesh = bpy.data.meshes.new("hall")
whole = bmesh.new()
for bm, mat in pieces:
    index = order.index(mat)
    for f in bm.faces:
        f.material_index = index
    tmp = bpy.data.meshes.new("tmp")
    bm.to_mesh(tmp)
    whole.from_mesh(tmp)
    bpy.data.meshes.remove(tmp)
    bm.free()
whole.to_mesh(mesh)
whole.free()
hall = bpy.data.objects.new("hall", mesh)
scene.collection.objects.link(hall)
for name in order:
    mesh.materials.append(PAINTS[name])

# The screens' glow, for the bake only.
glow = bpy.data.meshes.new("screens")
gb = bmesh.new()
for o, u, v in screens:
    vs = [
        gb.verts.new(b(*p))
        for p in (
            o,
            [o[i] + u[i] for i in range(3)],
            [o[i] + u[i] + v[i] for i in range(3)],
            [o[i] + v[i] for i in range(3)],
        )
    ]
    gb.faces.new(vs)
gb.to_mesh(glow)
gb.free()
glow_obj = bpy.data.objects.new("screens", glow)
glow.materials.append(SCREEN_GLOW)
scene.collection.objects.link(glow_obj)

# ------------------------------------------------------------- lightmap uvs
bpy.context.view_layer.objects.active = hall
hall.select_set(True)
mesh.uv_layers.new(name="lightmap")
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(
    angle_limit=math.radians(60), island_margin=0.003, area_weight=0.0
)
bpy.ops.object.mode_set(mode="OBJECT")
print("faces", len(mesh.polygons))

# ------------------------------------------------------------------ bake
image = bpy.data.images.new("lightmap", SIZE, SIZE, float_buffer=True)
for m in list(PAINTS.values()):
    node = m.node_tree.nodes.new("ShaderNodeTexImage")
    node.image = image
    m.node_tree.nodes.active = node
scene.render.bake.margin = 6
scene.render.bake.use_pass_direct = True
scene.render.bake.use_pass_indirect = True
scene.render.bake.use_pass_color = False
import time

started = time.time()
bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, margin=6)
print(f"bake {time.time() - started:.0f} s at {SAMPLES} samples, {SIZE}px")

px = np.array(image.pixels[:], dtype=np.float32).reshape(SIZE, SIZE, 4)[::-1, :, :3]
lum = px.mean(axis=2)
print("light p50 %.3f p99 %.3f max %.3f" % tuple(np.percentile(lum[lum > 0], [50, 99, 100])))

# Denoise with Open Image Denoise (it ships inside Blender), in HDR.
def denoise(a):
    import ctypes
    import glob

    # The bpy package keeps its libraries in bpy/lib; Blender, beside it.
    roots = [os.path.dirname(bpy.__file__)]
    roots += [os.path.join(*roots[0].split(os.sep)[: i + 1]) or os.sep for i in range(len(roots[0].split(os.sep)))]
    found = []
    for root in roots:
        found += glob.glob(os.path.join(os.sep, root, "lib", "libOpenImageDenoise.so*"))
        found += glob.glob(os.path.join(os.sep, root, "lib", "libOpenImageDenoise*.dylib"))
    if not found:
        print("no denoiser found; the lightmap keeps its noise")
        return a
    lib = ctypes.CDLL(sorted(found, key=len)[0])
    lib.oidnNewDevice.restype = ctypes.c_void_p
    lib.oidnNewDevice.argtypes = [ctypes.c_int]
    lib.oidnCommitDevice.argtypes = [ctypes.c_void_p]
    lib.oidnNewFilter.restype = ctypes.c_void_p
    lib.oidnNewFilter.argtypes = [ctypes.c_void_p, ctypes.c_char_p]
    lib.oidnSetSharedFilterImage.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_void_p, ctypes.c_int] + [ctypes.c_size_t] * 5
    lib.oidnSetFilterBool.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_bool]
    lib.oidnCommitFilter.argtypes = [ctypes.c_void_p]
    lib.oidnExecuteFilter.argtypes = [ctypes.c_void_p]
    device = lib.oidnNewDevice(0)
    lib.oidnCommitDevice(device)
    source = np.ascontiguousarray(a, dtype=np.float32)
    out = np.zeros_like(source)
    f = lib.oidnNewFilter(device, b"RT")
    h, w = source.shape[:2]
    lib.oidnSetSharedFilterImage(f, b"color", source.ctypes.data, 3, w, h, 0, 0, 0)
    lib.oidnSetSharedFilterImage(f, b"output", out.ctypes.data, 3, w, h, 0, 0, 0)
    lib.oidnSetFilterBool(f, b"hdr", True)
    lib.oidnCommitFilter(f)
    lib.oidnExecuteFilter(f)
    print("denoised")
    return out


# Leave the empty texels (outside every island) black for the denoiser.
px = denoise(px)
v = np.clip(px / SCALE, 0, 1)
srgb = np.where(v <= 0.0031308, v * 12.92, 1.055 * np.power(v, 1 / 2.4) - 0.055)
Image.fromarray((srgb * 255 + 0.5).astype(np.uint8)).save(
    os.path.join(ASSETS, "lightmap.jpg"), quality=92, subsampling=0
)

# ---------------------------------------------------------------- export
bpy.ops.object.select_all(action="DESELECT")
hall.select_set(True)
for m in PAINTS.values():
    # The glb carries geometry and paint names; the game makes materials.
    m.node_tree.nodes.remove(m.node_tree.nodes.active)
bpy.ops.export_scene.gltf(
    filepath=os.path.join(ASSETS, "hall.glb"),
    use_selection=True,
    export_format="GLB",
    export_texcoords=True,
    export_normals=True,
    export_materials="EXPORT",
    export_yup=True,
)
print("wrote hall.glb and lightmap.jpg")
