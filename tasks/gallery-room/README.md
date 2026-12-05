# Gallery room generator

Builds a lit gallery room from a short room spec: walls, floor, ceiling
lights or a skylight, partitions, benches and artwork slots, with baked light
and a reflection probe. The output follows Oncyber's room format (glTF root
nodes `floor`, `collision`, `display`, `placeholder`), so each room can be a
gallery.

## Steps

```sh
python -m venv .venv && .venv/bin/pip install bpy==5.3.0 pyoidn pillow numpy

# 1. Material library: CC0 sets (Poly Haven, 1k colour, normal, roughness)
#    unpacked into cc0/<id>/, resized into library/ with library.json
.venv/bin/python library.py cc0 library

# 2. A room: model in code, light UVs, Cycles bake, denoise, probe, export
.venv/bin/python generate.py specs/sage-hall.json out/sage-hall --size 2048 --samples 256

# 3. A static test page with the viewer and the rooms
.venv/bin/python bundle.py <three package dir> library bundle out/sage-hall out/oxblood-skylight
python -m http.server -d bundle 8766    # http://localhost:8766/#sage-hall
```

A 2048 lightmap at 256 samples takes a few minutes on four CPU cores.

## Files

| File           | What it does                                                                                                |
| -------------- | ----------------------------------------------------------------------------------------------------------- |
| `specs/*.json` | Room specs: size, materials (library layer, tint, roughness, coat, metal), lights, partitions, benches, art |
| `generate.py`  | Models the room, lays out art slots, unwraps light UVs, bakes irradiance, writes `room.glb` + `room.json`   |
| `library.py`   | Turns CC0 material sets into tiling detail layers with their mean colour and tile size                      |
| `viewer/`      | three.js WebGPU viewer: albedo x baked light, detail layers, box-projected probe reflections, bloom         |
| `bundle.py`    | Copies the viewer, the layers the rooms use and the rooms into one static folder                            |

Outputs per room: `room.glb` (UV 0 detail in metres, UV 1 lightmap),
`light.exr` and `light.rgbm.png` (RGBM, range 16), `probe.exr` and
`probe.rgbm.png` (equirect from the room centre), and `room.json` (materials,
art slots, spawn, probe box, exposure).

Textures in the library are CC0; `library.json` keeps each set's source.
