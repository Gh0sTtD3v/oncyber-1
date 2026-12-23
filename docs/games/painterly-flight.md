# Painterly flight: a valley you fly through

How Crane Valley is built: a small plane flying through a long procedural
valley, drawn as a warm painting, at desktop frame rates. Use it as the recipe for any game where the player travels a
long scenic path: flight, a boat down a river, a train, a glider, a bird.
It complements the toon recipe (`docs/games/look.md` and the look kit):
the same rules on seeds, budgets and the Oncyber contract, a different
look.

Take the techniques, never another game's content.

## 1. The route is the level

Everything is placed relative to one spline, so a new seed or a new list of
control points is a new level.

-   **Control points with data** (`src/route.js`): each has a position, how
    high the flight sits above the ground (`clear`), the valley's half width
    (`half`), its wall height and steepness, the corridor's width (`lane`) and
    a zone name (lake, gorge, terraces, village, shrine, bamboo, pass,
    clouds). Zones drive the land, the trees and the props.
-   **Centripetal Catmull-Rom**, resampled every metre, with a frame per
    sample (forward, right, heading, curvature). `route.at(s)` interpolates
    everything, `route.zoneSpan(name)` gives a zone's extent.
-   **A distance field to the route** (`buildRouteField`, a 10 m grid out to
    900 m): `query(x, z) -> { d, s }`, the distance to the route and the
    nearest arc length. The land, the trees and the village all ask it.

## 2. Land carved round the route

`src/land.js` returns `sample(x, z)` with the height and everything the
painter needs (slope, lake, river, terrace, zone).

-   The valley's cross-section is a function of `d`: a flat floor of width
    `half`, walls rising with `steep` up to `wall`, ridged noise on top.
-   Far from the route (`d` from 380 to 880 m) every parameter blends to a
    regional constant, or neighbouring sections of the route fight and band.
-   The river is a channel at a noise-swung offset from the route; terraces
    quantise the height in 3.2 m steps inside a band on the valley's sides.
-   **Terrain mesh** (`src/terrain.js`): 160 m chunks with a cell size by
    distance from the route (4 m near, 8, 16, 32, then 80 m on far ridges),
    merged into tiles of 5 x 5 chunks (one draw each), skirts against cracks.
    Normals come from central differences on a padded height grid (one
    height per vertex, not five) and are copied onto the skirts, so chunk
    edges never show.
-   **Paint the ground per vertex**, not with textures: grass and meadow,
    dry grass on sunny slopes, the forest's canopy colour on hillsides (the
    far forest is paint; real trees stand nearer), rock only on cliffs, rice
    and stubble on terraces, sand and pebbles at the water. Everything is
    grey rock if rock follows slope alone.

## 3. Thousands of trees and a village

-   **Instanced scatter with chunked LOD** (`src/scatter.js`): items sorted
    into 100 m chunks; each chunk picks a level of detail by distance and is
    frustum-tested; instance buffers are refilled only when the camera has
    moved a few metres. Three levels per species (130 m, 380 m, 900 m), one
    `InstancedMesh` per species per level. About 20,000 trees, 3,000 to 4,500
    drawn, 60k to 180k triangles.
-   **Only the nearest level casts shadows.** Each cascade draws the casters
    again; far trees in shadow maps doubled the triangle count.
-   **Foliage normals from the crown's centre** (`Builder.add({ normalFrom })`
    in `src/geo.js`): a clump of blobs shades as one soft mass, the painterly
    read.
-   **The corridor stays clear**: no tree taller than the flight floor within
    the lane, nothing within 12 m of the route line.
-   **Kitbash buildings from primitives** with a sagging tile roof
    (`roofGeometry`), merged per kind into one geometry with vertex colours;
    one `InstancedMesh` per kind. A layout pass places streets along the
    river, farms on the terraces, the gate path to the shrine, the jetty, and
    marks the ground it takes so trees stay off it.

## 4. The painterly frame, in TSL

`src/look.js`, one `RenderPipeline`, every stage switchable from the
address (`?look=off`, `?ao=off`, `?shafts=off`, `?bloom=off`, `?paint=off`,
`?blur=off`, `?msaa=N`):

1. Scene pass with 4x MSAA and `mrt({ output, normal: normalView })`.
2. GTAO at half resolution, **tinted violet** rather than grey.
3. Sun shafts: the bright sky masked by depth, `radialBlur` from the sun's
   screen point, shown only while the sun is in view.
4. Bloom from the scene's own HDR colour.
5. The grade, by hand: exposure, a soft shoulder per channel mixed with a
   hue-keeping one, saturation up a little, **cool shadows and warm
   highlights**, gamma, a gentle S-curve. No tone mapping;
   `outputColorTransform = false` since the grade writes display colour.
6. **Paint**: an 8-sector Kuwahara over a disc of radius 3 pixels (scaled
   with the screen height), the samples shared between sectors, each
   sector's mean weighted by how flat it is. Small detail becomes flat
   strokes, edges stay.
7. **Speed blur**: a six-tap zoom from the centre, at the frame's edges
   only, stronger on boost. Don't use the velocity buffer here: a camera
   that jumps or shakes smears the whole frame.
8. A light unsharp, a vignette and a dither.

Sky and haze are nodes: `scene.backgroundNode` (gradient, sun glow,
painted clouds, the sun's disc) and `scene.fogNode` (haze coloured by the
sun's direction, thinner with height).

Light: one warm low sun from the side (long shadows down the valley) and a
cool hemisphere fill; three shadow cascades through the look kit's
`splitShadow`, `PCFShadowMap`.

## 5. Flight that feels good

`src/flight.js`. The plane moves along the route at a set speed (cruise
34 m/s, boost 54) and the player owns a lateral and vertical offset.

-   Exponential easing towards the stick, never raw positions.
-   **Soft corridor walls**: the offset is pushed back harder the further it
    goes past the lane; never a hard stop.
-   **Ground clearance** with a bump: dip too low and the plane is kicked up,
    the camera shakes, nothing ends the run.
-   **A coordinated turn**: roll from lateral speed and the route's own
    curvature, a little yaw into the turn, pitch from climb rate.
-   **Boost on a charge** that refills while cruising; the lens widens (58°
    to 70°) and the edges blur.
-   Camera: a lagged chase (position eases at 5.5/s, aim at 9/s), banked a
    third of the plane's roll, never further than 1.6 times its distance,
    never under the ground or the water; `C` cycles three distances.
-   The take-off from the water and the jetty taxi are small state machines
    in `game.js`.

## 6. Life in the vertex shader, and its trap

Wind in the trees, the cranes' wings and the pilot's scarf move in
`material.positionNode`. **On an `InstancedMesh`, three applies the
instance's matrix before `positionNode`** (`NodeMaterial.setupPosition`):
inside it `positionLocal` is already in the mesh's space. Take weights
(height above the foot, distance along a wing) from `positionGeometry`, the
raw attribute, and add the offset to `positionLocal`.

## 7. Sound, all synthesised

`src/sound.js` into the runtime's one output: a radial engine (a saw and a
square through a low-pass, amplitude pulsed at the blade rate), wind (noise
through a band-pass that opens with speed and near the ground), a bell per
catch (inharmonic partials, one scale step higher each time), and an
original generative score in the yo scale (D E G A B): plucked notes that
walk the scale over a slow two-note pad, scheduled a little ahead from each
frame.

## 8. Checking it without a GPU

A headless Chromium with SwiftShader runs the WebGL2 path. Freeze
`requestAnimationFrame` with an init script, drive the game's `update()`
by hand from `?debug` tools (`window.__cv`: `jump(s, x, y)`, `cranes()`,
`setCamera()`), then read the canvas with `toDataURL`. One frame per
second is enough to look at a place. Count draws by group (traverse the
scene, key by parent name) to find what to merge. Pick WebGL2 when the
WebGPU adapter is a software one (SwiftShader, llvmpipe): those lose the
device. Give `pnpm games:check` more time there with
`GAMES_CHECK_TIMEOUT_S=600`.

## Budgets it meets

About 610k triangles and 105 draws a frame including three shadow
cascades (the check's count), a 1 MiB download before the first frame, and
about a second and a half of generation on a laptop.
