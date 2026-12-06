# World mods

Custom code for individual worlds, kept out of the shared engine.

```
worldMods/
  index.ts        registry: slug -> lazily imported mod, applyWorldMod() and
                  applyWorldRoom()
  types.ts        WorldMod hooks and the context the engine passes them
  roomFiles.ts    rebuilt room files by slug, and the ?worldmod=0 switch
  paintedSky/     reusable technique: draw a sky as instanced brush strokes
  roomMaterials/  reusable technique: read roughness from the colour texture
  boat/           reusable technique: a boat visitors can drive, on a swell
  worlds/<slug>/  one folder per world: index.ts default-exports a WorldMod,
                  plus that world's own data
```

The space loaders make two calls, and nothing else in the engine knows
which worlds have mods:

-   `applyWorldMod(slug, { background, mobile })` after the sky is built
    (`kits/classic` and `kits/kitbash`) runs the mod's `onBackground`.
-   `applyWorldRoom(slug, { space, model, colliders, animations, mixer, ... })`
    once the room is in the scene and before visitors can walk
    (`kits/classic`) runs its `onRoom`. This is the place to change
    materials, colliders and animations, or add things to the world. The
    hook may return a function that undoes its work; it runs when the space
    is disposed.

A world can also have a rebuilt room file (`roomFiles.ts`, built by
`tasks/world-optimize`). `selectRoomModelSource` serves it in place of the
world's own file to browsers with KTX2 support, for as long as the world
still lists the file it was built from; the world's own files stay the
fallback. The editor and the uploader always work on the author's file.

`?worldmod=0` opens any world as its author made it: no rebuilt file, no
hooks. Use it to compare.

Rules for a mod:

-   Each world's mod is its own chunk, loaded only when that world opens.
    `roomFiles.ts` is read before any world code loads, so it holds only
    file names and sizes.
-   Hooks run after the engine's own work and must leave the world as it was
    if they fail (`applyWorldMod` and `applyWorldRoom` catch and log).
-   A room hook must not depend on the rebuilt file being the one that
    loaded: check that what it needs is there.
-   Reusable techniques go in their own folder next to `worlds/`, so other
    worlds can use them with their own data.
-   Static files go in `public/world-mods/<slug>/`.

Worlds today:

-   `thestarrynight_skydome`: the sky is repainted as brush strokes
    (`paintedSky`, stroke file built by `tasks/painted-sky`). Compare before and
    after at `/dev/painted-sky` (development only).
-   `kongtopia_final`: a rebuilt room file (14.1 MB to 6.6 MB, 726 visible
    draws to 551); roughness read from the colour textures instead of 26
    extra maps; the sky drawn in code (`neonSky.ts`); a swell on the water;
    and the boat at the dock can be driven (`boat/`). The wall that kept
    visitors off the boat is named `Boat_Gate_Col` in the rebuilt file, so
    the boat is only on offer when that file loaded.

## The boat

`setupDrivableBoat` (`boat/drivableBoat.ts`) takes the boat's node, the
collider that fenced it off and a few measurements. On foot, visitors walk a
gangway onto the moored boat. At the wheel (G, or the on-screen prompt) W and
S are the throttle, A and D the rudder and Shift a boost; leaving puts the
visitor back on the gangway and the boat back at its berth.

-   `boatPhysics.ts`, `waves.ts` and `obstacleMap.ts` are plain functions
    with tests: thrust, drag, grip, buoyancy on the swell, and a grid of
    what is solid at the waterline to bounce off.
-   `waveNodes.ts` moves the drawn water with the same waves the hull
    floats on.
-   `engineBoatHost.ts` is the only file that touches the engine: it holds
    the avatar (`deactivated`, as for a seated visitor), reads the keys and
    places the camera. A test page passes its own host.
-   The boat is driven on the visitor's own screen only; other visitors in
    the same space still see it moored.

Later, a mod could be loaded from the world's own hosted bundle instead of
this registry; the `WorldMod` shape is the contract either way.
