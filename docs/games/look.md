# The toon look

Use the [WebGPU renderer](contract.md#rendering-with-webgpu) with the TSL
look kit for ink and bloom. After the renderer is initialized:

```js
import { createLook } from "@oncyber/kit-look/webgpu";

const look = createLook(renderer, scene, camera, { pixelBudget: 2560 * 1440 });
look.resize(width, height, phone); // CSS size, once per resize
look.render(); // each frame
```

The budget is optional. If the host already sets the ratio, set the
budget there and size the buffer once. See the
[wheel example](world-design.md#profile-the-widest-view).

> This page is the look kit. The `oncyber look` command, which draws one
> thing alone from six sides, is on [shapes.md](shapes.md)
> (`oncyber docs shapes`).

## Older WebGL projects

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

Alias the kit in the game's `vite.config.js`, beside the other kits
(`games/lantern-tag/vite.config.js`): `@oncyber/kit-look` to `games/kits/look/src/index.ts` and
`@oncyber/kit-look/three` to `games/kits/look/src/three.ts`.

## The short version

A toon game (stylised, flat colours, outlines) uses the look kit, so every
Oncyber toon game has the same crisp colours: the colours you pick appear
as picked, the shadow side is a cooler version of the surface instead of a
grey one, ink lines are drawn on silhouettes and creases and fade with
distance, a light bloom, SMAA, at the screen's own pixel density.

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
const { sun } = addLookLights(scene); // aim it, give it a shadow
const grass = toonMaterial(0x3fbf5a); // MeshToonMaterial on the look's ramp
look.setSize(width, height, phone); // where the game resizes
look.render(); // in place of renderer.render(scene, camera)
```

-   Pick colours as you want them seen: there is no tone mapping, so a
    colour is not dimmed or shifted on screen.
-   Light with `addLookLights` (or `applyLookLights` on your own sun and
    sky) and nothing else bright: extra light washes colours out. Aim the
    sun at about 45 degrees from the side and let toon meshes cast and
    receive shadows: big shadow shapes are much of the look.
-   The look is half the pipeline and half the art: light base colours for
    large surfaces with saturated accents, surface detail (stripes, checks,
    grain), a sky with shapes in it.
-   Don't add outline shells or an outline pass: the look draws the ink.
-   Don't turn on the renderer's antialias, set a pixel ratio or a tone
    mapping yourself: `createLook` and `look.setSize` do.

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

-   Pick colours as you want them seen. Bright saturated colours stay
    bright and saturated; there is no tone mapping to tame them.
-   Light with `addLookLights` and nothing else bright. Point and spot
    lights for effects are fine; a second sun or a strong ambient light
    washes the colours out.
-   Use `MeshToonMaterial` on `toonGradient()` (or `toonMaterial(color)`).
    Plain `MeshLambertMaterial` also fits for large ground areas.
-   Draw no outline shells and add no outline pass: the look draws the ink.
    A thin part (a racket's strings, a net) gets inked solid; draw it
    thicker or give it `strength` less ink through `setInk` if that reads
    badly.
-   Don't set antialias, a pixel ratio or tone mapping on the renderer:
    `createLook` and `look.setSize` do.
-   Hard shadows suit the look: `THREE.PCFShadowMap` with a small radius.
-   Let the sun make shapes: a sun at about 45 degrees from the side, and
    every toon mesh casting and receiving shadows. Large shadow shapes in
    the shadow hue are much of the look; a sun overhead leaves none, and a
    very low one puts the whole ground in shadow.
-   The pipeline is half of it. The other half is the art: a light base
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

## Not yet

-   An HDR output with a soft shoulder above white, for screens that show
    HDR.
-   A check that a toon game uses the look.
