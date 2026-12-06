# world-optimize

Rebuilds a destination's room file for its world mod
(`frontend/features/worldMods`): the same world in a smaller download with
fewer textures and draws.

```sh
cd tasks/world-optimize
npm ci
npm run build -- kongtopia_final
```

The build downloads the room file the destination serves (once, into
`cache/`), runs the passes in `lib/rebuild.ts` with the world's recipe
(`worlds/<slug>.ts`) and writes:

-   `frontend/public/world-mods/<slug>/room.<hash>.glb`
-   `frontend/features/worldMods/worlds/<slug>/roomFile.ts`, which names the
    file and the content id of the file it replaces
-   `reports/<slug>.json`, what changed and by how much

It fails if the room's placeholders, portals, animations, triangle count or
colliders changed.

## What the passes do

-   Merge still meshes that share a material, in cells so culling still works.
    Anything animated, named in the recipe's `keep`, or read by the engine by
    name (placeholders, portals) is left alone.
-   Drop roughness maps that are a copy of the colour texture's red channel;
    the world's code reads roughness from the colour instead
    (`roomMaterials/roughnessFromColor.ts`).
-   Turn one-colour textures into a plain colour, and drop UV sets no texture
    reads.
-   Re-encode large colour textures as KTX2 (ETC1S), which also stay
    compressed in video memory.
-   Quantize positions and compress geometry with Draco.
-   A recipe's `prepare(document, report)` can edit the file first.
    Kongtopia's gives the wall in front of the boat its own name so the
    world's code can open it.

## Kongtopia, before and after

|               | Before   | After   |
| ------------- | -------- | ------- |
| Room file     | 14.13 MB | 6.63 MB |
| Nodes         | 978      | 531     |
| Visible draws | 726      | 551     |
| Textures      | 143      | 111     |
| Triangles     | 951,802  | 951,802 |

## Pictures

`npm run shots` draws a room file in a headless browser from fixed views and
prints what the draw costs, so two files can be compared picture by picture
(`shots/compare.ts`):

```sh
npm run shots -- --model cache/kongtopia_final.glb --sky <sky image> --out /tmp/before
npm run shots -- --model ../../frontend/public/world-mods/kongtopia_final/room.<hash>.glb \
    --sky <sky image> --out /tmp/after --mod shots/kongtopia_final.mod.ts
node shots/compare.ts /tmp/before /tmp/after
```

`--mod` runs a world's code on the loaded room with a stand-in for the
engine. `shots/views.kongtopia_boat.json` stages the boat: a view can hold
keys at the wheel for some seconds before its picture is taken. The browser
renders in software, so the pictures and counts are exact and the timings
are not those of a visitor's GPU.
