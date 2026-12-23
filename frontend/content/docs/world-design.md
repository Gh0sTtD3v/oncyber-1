---
title: World design
description: Six short guides from Luna Luna on sightlines, lighting, terrain, rides and interaction, with web performance checks for instancing, textures and procedural scenery.
order: 6.5
---

# World design in six short guides

Start with a walk. Pick a landmark, a place to stop and one thing to do
there. Build that route at avatar scale before filling the map. These
examples come from Luna Luna. Adapt the tests to your own setting.

## 1. Give the first fork a view

At the park entrance, a paved walk leads into the grounds. A dirt path
peels off past the carousel. The wheel rises above the smaller roofs.

Use plain shapes first. Look from the gate, the fork and the next bend at
eye height. Leave a gap between roofs for a glimpse of what comes next.
When moving a building, move its door, approach point and collision shape
together.

**Check** — Hide the labels. Can a newcomer pick a destination, reach its
door and find the way back?

## 2. Put the detail where people stop

A wide booth blocked the carousel. Two bays fit under a shallow pitched
roof. Prizes hang along the front and sides, leaving the centre open.

Model the roof edge, posts and counter lip. Use a continuous
painted face for each colour band. Thin gaps between boards can flicker
as you walk. Repeat a small motif at hand height, like the sun and moon
under the two counters.

**Check** — From across the path, read the roofline. At the counter,
read the lane number. Walk sideways to catch shimmering seams.

## 3. Draw with light

On the Painted Carousel, warm bulbs trace the rim against dark trees.
The painted figures still carry the colour.

Start with one sun direction. Put a bright, unlit mesh at each bulb
and batch repeated shapes. Give nearby surfaces a warm tint where light
would spill. Add bloom last, stopping while the bulbs still look separate.

**Check** — Turn bloom off. The silhouette should hold. Turn it back on
and pan past thin poles against the sky.

## 4. Grow grass from the ground colour

The park once showed a yellow band where detailed blades met green turf.
Use the blade root's world position to sample the same colour pattern
as the ground. Add variation after that match. Use the path mask to
shorten blades on worn edges and fade their height with distance.

**Check** — Walk from shade into sun while looking low. If a ring follows
the camera, compare the root and ground colours before adding more blades.

## 5. Carry the park into the ride

The river keeps the park's sun direction. Trees darken the water and a
break in the bank reveals the city. A simplified wheel can peek above
the trees without running a second ride.

Carry one light cue and one familiar shape across a transition. Change
one other quality deliberately, such as the pace or the width of the view.

**Check** — Compare a frame before boarding with one mid-ride. What tells
you these places belong together? Can you still spot the next turn?

## 6. Put the control beside its effect

At the Concert Stage, point at a section of musicians to change its sound.
Show one fader beside the selected group. Keep the group visible while
the level changes. Give the visitor a clear way back to the full ensemble.

For a different world, try placing the dimmer on a lamp or the route
selector on a station map. Keep a keyboard equivalent and a generous
touch target.

**Check** — Try the outermost control on a phone. Then use the keyboard
to change the same setting and leave. Watch for a camera jump on exit.

## Web performance on the same walk

### Profile the widest view

Start at the entrance, then go where the most scenery is visible. At
the top of Luna Luna's Basquiat wheel you can see the painted cabins,
the park and the distant chair swing at once. Revisit the same seat,
angle, zoom, viewport and quality tier. Let uploads finish. Measure
the camera and each shadow pass separately. Then repeat in Auto.

-   Record a complete ride and a flight across the park. Track the
    time between draws alongside GPU time, camera height and shadow
    refreshes. A ride can deliberately slow down at the crest. A steady
    frame rate can also hide a more expensive view.
-   When flying, check which surfaces can receive the close shadow.
    With sunlight from above, a low object cannot cast up onto the rider.
    Keep a margin for filtering and for motion before the next cache
    refresh. Keep tall scenery and moving wings in the close pass and
    retain the park-wide shadows on the ground.
-   Update world transforms once after animation and before drawing
    the different views of the same scene. Each camera still needs its
    own projection and visibility checks.
-   For the camera, draw only the cabin shells in view. Leave the
    passenger, paint and seat data indexed by cabin. An offscreen cabin
    can still cast a visible shadow. Keep it available to the light.
-   Bake fixed supports into the shadow map. Refresh nearby moving
    shadows every frame. A distant ride's shadow can follow the slower
    park sun update in a wide view. Refresh immediately on zoom, a
    changed projection or a turn back into view.
-   Count the pixels in each full-screen effect. Doubling pixel density
    means four times the fragments before extra passes. Set one budget
    in the host. Try this starting point for a dense desktop scene:

```js
import { pixelRatioFor } from "@oncyber/kit-look";

const ratio = pixelRatioFor({
    width,
    height,
    devicePixelRatio,
    phone,
    pixelBudget: auto && !phone ? 2560 * 1440 : undefined,
});
```

Pass the result through `graphics.pixelRatio`. Avoid multiplying it by
device density again. Keep manual High available and check small text,
railings and shadow edges while the ride moves. Keep simulation, input
and multiplayer updates independent of drawing.

In an 80-frame first-person sample at the top, the camera saw one shell
of 16. At the same High resolution, scene transform updates fell from
three to one per frame and the camera submitted 35,610 fewer triangles
per frame. Separately, on a 1440 × 900 desktop at 2× density, Auto cut
the main buffer from 5.18 to 3.69 million pixels. These are workload
counts. Measure frame times and sustained power on the target device.

### Instance the shape, keep the motion

The five swing boats share a hull design. Batch matching parts by geometry
and material with `InstancedMesh`. Give each boat its own moving pivot for
the seat and rider. For scenery, split copies into patches so a hidden
area can be skipped. Count draws across the colour and shadow passes.
If triangles rise while draws fall, check how much of each batch is visible.

### Share textures, protect the artwork

Reuse wood and metal across stalls. Vary tint and UVs per copy. Pack
masks that use the same UVs and filtering into separate channels of one
texture. Try mipmapped KTX2 for large surfaces and reuse the models kit’s
`models.ktx2` loader. Compare lettering up close and at an angle. Keep the
sharper version where it matters. Check download bytes, first-load decode
time and GPU texture memory separately.

### Generate once, move only what changes

Seed a few grass patches once and reuse them. Sample ground colour at
each blade’s root, bend tips in the shader and reserve curved blades for
the nearest layer. Only update instance buffers when patches change.
Keep collision and seats independent of visual detail.

**Check** — Replay the same walk on a phone and desktop at fixed render
scale. Time cold entry, then compare warm p95 frame time, draws and
triangles. Enter and leave twice to check that texture counts settle.
On a recorded Luna Luna lamp walk, two grass layers replaced three.
Average visible grass triangles fell from 100,840 to 36,769. That counts
geometry only. Measure frame time on each device before claiming a speedup.
