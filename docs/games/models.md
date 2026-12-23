# Your own models

Most of a game's things are three.js code ([shapes.md](shapes.md)). A thing
made somewhere else, such as a scan, a generated model or a scene exported
from a modelling tool, is a model file the game carries. This page says how
to carry one, how it is loaded, and what the build does to it.

## What the build makes light, and what it does not

The Vite build used by the CLI runs texture preparation locally before
checks and upload. Visitors get the files identified by that checked
release. No server-side conversion is necessary.

## Static textures outside models

Mark a static texture with its intended use, then ask the models kit to
load the returned descriptor. Keep the original image in the project.
Use a single model loader for all these textures.

```js
import { createModelLoader } from "@oncyber/kit-models";
import wood from "./wood.png?texture=color";

const models = createModelLoader(renderer);
const map = await models.loadTexture(wood);
map.wrapS = map.wrapT = THREE.RepeatWrapping;
// When the game closes, dispose of the map and the loader.
```

Choose `color` or `art` for sRGB, and `normal` or `data` for linear
maps. The loader keeps the usual TextureLoader orientation. A build
flips only the compressed pixels. In development or with
`oncyberGame({ textures: false })`, it loads the original. A missing
worker, unsupported compressed format, timeout or invalid variant also
selects the original. New optional variants target ASTC 4×4 and BC7.
ETC-only and S3TC-only devices keep the source image. Include both
output patterns in your credits.

Ordinary URLs and imports, interface images, videos, VRMs, canvases,
render targets and existing KTX2 files stay on their existing paths.
Do not mark those with the texture query. Projects with custom streaming
or baked art can call `bakeTexture` from `oncyber/vite` in a build plugin.
It takes `{ bytes, mime, usage, flipY, root, cacheDir }` and returns
`{ encoded, width, height, metrics, cached, key }` on success or a
`reason` without variant bytes. Keep the original available in both cases.

## The short version

A thing made elsewhere (a scan, a generated model, an exported scene) is a
`.glb` in `public/` and is loaded through the host, never fetched by the
game:

1. Put it in `public/models/<name>.glb`. List `"models/<name>.glb"` in
   `game.json` → `runtime.assets` and add `"assets"` to
   `runtime.capabilities`.
2. Credit it: `{ "origin": "own", "files": ["models/<name>.glb"] }` in
   `credits` if you made it yourself, else its author and licence. A model
   from an AI generator trained on other people's work is not own-made:
   credit where it came from (`docs/games/credits.md`).
3. Load it with the models kit, once the renderer exists:

```js
import { createModelLoader } from "@oncyber/kit-models";

const models = createModelLoader(renderer); // in prepare()
const bytes = await services.asset("models/fountain.glb", signal);
const { scene: fountain } = await models.parse(bytes);
world.add(fountain);
models.dispose(); // in dispose()
```

-   Eligible models keep their original images and receive optional KTX2
    alternatives. This can increase download size even when it reduces
    GPU memory. The kit also supports meshopt compression.
-   Export `.glb`, uncompressed: a `.gltf` is kept as it is with a
    warning, and a Draco model fails the build (the frame cannot run a
    Draco decoder). Textures over 4096 on a side get a warning.
-   The starter's `src/host.js` already answers `services.asset()` from
    the build; the runtime refuses a path not in `runtime.assets`.
-   `npx oncyber look public/models/<name>.glb` shows it before you
    place it.

## Carry it

1. Put the file in the game's `public/` folder: `public/models/statue.glb`.
   Vite copies `public/` to the build's root, so its path in the build is
   `models/statue.glb`.
2. In `game.json`, list that path in `runtime.assets` and add `"assets"` to
   `runtime.capabilities`:

    ```json
    "runtime": {
        "capabilities": ["assets", "avatar", "audio"],
        "assets": ["models/statue.glb"]
    }
    ```

3. Credit it in `credits` ([credits.md](credits.md)): a file you made is
   `{ "origin": "own", "files": ["models/statue.glb"] }`; someone else's
   needs its author, source and licence.

## Load it

A game never fetches its own files: it asks its host with
`services.asset(path)`, which hands back the bytes of a listed path and
refuses any other (`ASSET_NOT_DECLARED`). The starter's `src/host.js`
answers it from the build. Turn the bytes into a model with the models kit:

```js
import { createModelLoader } from "@oncyber/kit-models";

// in prepare(), once the renderer exists
const models = createModelLoader(renderer);
const bytes = await services.asset("models/statue.glb", signal);
const gltf = await models.parse(bytes); // three.js GLTF: scene, animations
world.add(gltf.scene);

// in dispose()
models.dispose();
```

`models.ktx2` is the same KTX2 loader for the avatar kit
(`loadVRM(bytes, { ktx2: models.ktx2 })`) and for a loose `.ktx2` texture.
`models.gltf` is the GLTFLoader, for a plugin of your own.
A game with avatars and no models of its own needs only the KTX2 loader:
`createKTX2Loader(renderer)` from the same kit. Make one of either per
game, not both: each starts its own transcoder.

The kit carries three's KTX2 transcoder into the game's build: a game's
frame runs no script from anywhere else, so a transcoder on a CDN would be
refused.

## Eligibility and verification

Only embedded PNG and JPEG maps in a GLB are candidates. The build reads
material slots and keeps glTF UV orientation. Mixed or unknown uses,
unrecognized extensions, a changed image association or a failed pixel
check preserve the **whole original model**. Existing optional KTX2 pairs
pass through. Meshopt remains the normal mesh optimization for eligible
models. The plugin only rewrites separate `dist/` or `build/` outputs.
Use `models: false` for custom destinations or to disable GLB processing.
Draco still fails the build. External `.gltf` resources stay as authored.

For marked loose maps the build accepts ordinary 8-bit PNG and JPEG
images and static WebP when the project already supplies `sharp`.
It requires whole 4×4 blocks and a maximum of 4096 pixels per side.
It skips animation, unsupported metadata, formats and profiles.
No cropping, padding, resizing or approximate role detection occurs.

The build makes UASTC with full mips and no RDO. It checks the transfer
function and decodes every level to RGBA with the shipped Basis decoder.
It compares with the original and a CPU mip reference in linear light.
Alpha must match exactly at every level. Art, normal and data require exact
RGB. Color allows at most 3 out of 255 on any channel and mean absolute
error at most 1 per level. This conservative test can reject many detailed
images. A pass still needs device review on the actual GPU formats.
Always inspect lettering, cutouts, normal maps and distant surfaces.

The build logs rejected inputs. Local reports live under `.oncyber/`
in `texture-report.json` and `model-textures.json`. The private
`ktx2/` cache includes rejected candidates to save encoding work.
It keys bytes by input and settings and repeats pixel verification
on reuse. Deleting the cache is safe. Neither reports nor cached bytes
enter snapshots or releases. Generated assets and their original fallback
files do enter the release hash.

A guarded push snapshots source before the build and verifies it afterward.
For a nested game with parent inputs include `--root ..`. A previously
checked texture build gets a fresh build and check on ordinary publish.
Use a retained, previously live revision for rollback. It restores the old
files without re-encoding. Turning conversion off and rebuilding produces
a separate release.

See [scene-profile.md](scene-profile.md) for GPU memory estimates.
