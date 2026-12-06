# Gallery room generator

Builds a lit gallery room from a short room spec: walls, floor, ceiling
lights or a skylight, partitions and benches, with baked light and a
reflection probe. The output follows Oncyber's room format (glTF root nodes
`floor`, `collision`, `display`), so each room can be a gallery. A room is
delivered with bare walls: nothing is hung and no frames are placed. The
spec's `art` sizes only space the wall lights, so works hung later sit
between them.

## Steps

```sh
python -m venv .venv && .venv/bin/pip install bpy==5.3.0 pyoidn pillow numpy

# 1. Material library: CC0 sets (Poly Haven, 1k colour, normal, roughness)
#    unpacked into cc0/<id>/, resized into library/ with library.json
.venv/bin/python library.py cc0 library

# 2. A room: model in code, light UVs, Cycles bake, denoise, probe, export
.venv/bin/python generate.py specs/rose-wing.json out/rose-wing --size 1600 --samples 192

# 3. A static test page with the viewer and the rooms
.venv/bin/python bundle.py <three package dir> library bundle out/sage-hall out/oxblood-skylight
python -m http.server -d bundle 8766    # http://localhost:8766/#sage-hall
```

A 1600 lightmap at 192 samples takes about twelve minutes on four CPU
cores; `--size 512 --samples 32` takes two and is enough to set light levels.

## Scale

Rooms are built in metres, at the size of a real room: a 2.1 m door, works
hung with their centre near 1.5 m, a ceiling of 2.8 m or more.

Oncyber's own spaces are larger than life: a visitor at the standard avatar
size stands about 3.4 units tall, and the follow camera, the collision
capsule and the walking pace are tuned for that. So Oncyber scales a
generated room by 1.9 as it loads (`UNITS_PER_METRE` in
`frontend/components/_3DExhibit-v2/three/utils/bakedRoom.js`), which makes
the standard avatar a person of nearly 1.8 m in it. Nothing in the room's
files changes; a spec never needs to think in units.

The follow camera sits about 3 m behind the visitor in the room's own
metres, so leave 4 m or more between the spawn point and the wall behind it.

## How the light is baked

-   **Charts are laid out in code, not unwrapped.** Every flat face is a
    rectangle, a curtain is one unrolled strip, a sphere is six square
    charts (a cube blown round). A packer places them at one density per
    kind of surface (`lightmap` on a material overrides it): floor and walls
    1, ceiling 0.7, props 1.5. Glowing fittings share one spare chart, since
    nothing reads the lightmap on them. About 45 texels a metre on the floor
    is plenty with bicubic sampling.
-   **Chart edges sit on texel centres**, charts are six texels apart, and
    each chart is grown three texels into the gap after the bake. The bake's
    own margin is off: with several objects in one image it lets one
    object's margin overwrite its neighbours.
-   **Round surfaces are stitched.** Where two charts meet on a sphere, both
    edges show the same points, so they take their average.
-   **Light comes from fittings.** A cove (`ceiling.cove`) is a glowing strip
    facing down in a slot round the ceiling; wall washers
    (`spots.kind: "washer"`) glow up the wall and spill a little down. Both
    light the bake as geometry. Downlights show a small glowing lens and
    carry a hidden lamp (`power`, `angle`) that does the lighting. A
    luminous ceiling (`ceiling.kind: "lightbox"`) can dim each panel towards
    its frame (`rings`), and may show brighter than it bakes (`web`), which
    is how a backlit panel reads white while the floor stays calm.
-   **Calibrate before the long bake.** A 512 px, 32 sample bake takes two
    to four minutes and already gives the light levels to within a few
    percent. A room under a luminous ceiling wants about 2 on the floor (the
    light a white surface would show) and 1.2 to 1.5 on white walls; a room
    lit from coves and washers about 1.2 on the floor and 0.3 to 0.8 on the
    walls. Exposure sits near 0.55 to 0.68.
-   **Materials stay plain.** A material's `color` is what you see; an
    optional `bounce` is the colour the bake reflects (a dark carpet can
    bounce as a pale one, so the ceiling above it is not left dark).
    `specular` is the mirror level (0.5 is the usual 4%; paint is about
    0.08), `sheen` adds a cloth's glancing glow, a `layer` only nudges
    brightness round the colour.

## Files

| File           | What it does                                                                                                |
| -------------- | ----------------------------------------------------------------------------------------------------------- |
| `specs/*.json` | Room specs: size, materials (library layer, tint, roughness, coat, metal), lights, partitions, benches, art |
| `generate.py`  | Models the room, lays out lightmap charts, bakes irradiance, writes `room.glb` + `room.json`                |
| `library.py`   | Turns CC0 material sets into tiling detail layers with their mean colour and tile size                      |
| `viewer/`      | three.js WebGPU viewer: albedo x baked light, detail layers, box-projected probe reflections, bloom         |
| `bundle.py`    | Copies the viewer, the layers the rooms use and the rooms into one static folder                            |

Outputs per room: `room.glb` (UV 0 detail in metres, UV 1 lightmap),
`light.exr` and `light.rgbm.png` (RGBM, range 16), `probe.exr` and
`probe.rgbm.png` (equirect from a clear spot near the room centre), and `room.json` (materials,
spawn, probe box, exposure).

Textures in the library are CC0; `library.json` keeps each set's source.
