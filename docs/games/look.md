# The toon look

Oncyber's toon games share one look: colours as picked, a cool shadow side,
ink lines, a light bloom and sharp edges. The look kit
(`games/kits/look/`, imported as `@oncyber/kit-look`) gives it to any
three.js game that draws with `WebGLRenderer`. Ace is drawn with it;
`?look=off` on Ace shows its earlier look, to compare.

```js
import * as THREE from "three";
import {
    LOOK_RENDERER_OPTIONS,
    addLookLights,
    createLook,
    toonMaterial,
} from "@oncyber/kit-look/three";

const renderer = new THREE.WebGLRenderer({ canvas, ...LOOK_RENDERER_OPTIONS });
const look = createLook({ renderer, scene, camera });
const { sun } = addLookLights(scene);
look.setSize(width, height, phone);
look.render(); // each frame, in place of renderer.render(scene, camera)
```

Alias the kit in the game's `vite.config.js`, as `games/ace/vite.config.js`
does: `@oncyber/kit-look` to `games/kits/look/src/index.ts` and
`@oncyber/kit-look/three` to `games/kits/look/src/three.ts`.

## What makes it crisp

| Part            | What it does                                                                                                                                                                                  | Why                                                                                                                     |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| No tone mapping | Colours go to the screen as they were picked, clamped at white                                                                                                                                | Filmic tone mapping dims and desaturates every colour; a toon palette is already in range                               |
| Light levels    | `addLookLights`, or `applyLookLights` on your own sun and sky: per colour channel, sun and sky sum to exactly 1 where the sun hits; the shadow side gets half the light, in a blue-violet hue | A lit surface shows its own colour, and shadows are a darker blue-violet version of it, not grey, on any surface colour |
| Two-step ramp   | `toonGradient()` / `toonMaterial()`: lit or not, with a hard edge                                                                                                                             | Flat areas of colour, the toon read                                                                                     |
| Ink             | One full-screen pass finds silhouettes (depth that bends) and creases (facing that turns), with a slightly uneven width, and fades lines out between 35 m and 120 m                           | Outlines on everything with no shells and no second scene pass; far detail doesn't turn to noise                        |
| Bloom           | A light glow over bright parts (strength 0.16)                                                                                                                                                | Highlights glow a little without washing the scene                                                                      |
| SMAA            | Antialiasing on the final image, instead of MSAA                                                                                                                                              | Smooths the ink lines as well as the geometry                                                                           |
| Haze            | `HAZE`: fog into the horizon's colour from 25 m to 260 m                                                                                                                                      | Depth: far things recede instead of competing with the action                                                           |
| Pixel ratio     | The screen's own, up to 2 (1.75 on a phone), lowered only past a 4K screen's pixels                                                                                                           | Sharpness comes from drawing at the screen's density                                                                    |

Every number is in `games/kits/look/src/index.ts`. `createLook` takes
`options` to change them (`{ ink: { width: 1.4 }, bloom: false }`), and
`look.setInk(...)` changes the ink while running.

## Rules

- Pick colours as you want them seen. Bright saturated colours stay
  bright and saturated; there is no tone mapping to tame them.
- Light with `addLookLights` and nothing else bright. Point and spot
  lights for effects are fine; a second sun or a strong ambient light
  washes the colours out.
- Use `MeshToonMaterial` on `toonGradient()` (or `toonMaterial(color)`).
  Plain `MeshLambertMaterial` also fits for large ground areas.
- Draw no outline shells and add no outline pass: the look draws the ink.
  A thin part (a racket's strings, a net) gets inked solid; draw it
  thicker or give it `strength` less ink through `setInk` if that reads
  badly.
- Don't set antialias, a pixel ratio or tone mapping on the renderer:
  `createLook` and `look.setSize` do.
- Hard shadows suit the look: `THREE.PCFShadowMap` with a small radius.
- Let the sun make shapes: a sun at about 45 degrees from the side, and
  every toon mesh casting and receiving shadows. Large shadow shapes in
  the shadow hue are much of the look; a sun overhead leaves none, and a
  very low one puts the whole ground in shadow.
- The pipeline is half of it. The other half is the art: a light base
  colour for large surfaces (cream, off-white) with saturated accents,
  surface detail (stripes, checks, grain) instead of plain fills, and a
  sky with shapes in it. A plain primitive in a single flat colour stays
  plain in any look.

## What it costs

One scene pass, as before. Then four full-screen passes: ink, bloom, the
colour conversion and SMAA (three short passes), and the scene pass uses 4x MSAA. The ink reads 17 depth
samples a pixel. On a recent laptop this is well under a millisecond at
full resolution; on a phone it is the main cost the look adds, which is why
the phone's ratio stops at 1.75.

## On WebGPU

`@oncyber/kit-look/webgpu` (`src/webgpu.ts`) is the same look for
`WebGPURenderer` (and its WebGL2 fallback), in TSL, with the same numbers:

- `surface({ color, pattern, patternColor, scale, grain, glow, map })`: one
  material for every prop. Patterns (stripes, ribs, dots, checks, planks,
  a grid) and paint grain are drawn by the shader along the surface, so a
  scene needs almost no textures. Its ramp is the look's two steps with a
  soft edge.
- `createLook(renderer, scene, camera)`: ink from object IDs. Every object
  writes its ID beside its colour, and a line is drawn where the ID
  changes, plus creases and overlaps inside one object. `inkGroup(...)`
  gives several objects one ID (a figure's body and face, a chair's
  parts). Then bloom; MSAA under the ink; no tone mapping.
- `addLookLights`, and shadows behind `LookShadow`: `followShadow` is one
  map that follows the player, snapped to shadow pixels. The near/far pair
  replaces it behind the same interface.

The van in the avatar kit's lab (`npm run lab`, then `/van.html`) is its
test scene.

## Not yet

- An HDR output with a soft shoulder above white, for screens that show
  HDR.
- A check that a toon game uses the look.
