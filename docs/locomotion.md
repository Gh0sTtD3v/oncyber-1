# Avatar locomotion in spaces

Native Oncyber spaces use the same default motion clips, derived starts/stops/turns,
contact calibration and locomotion clock as the lobby. Live skeletons sample
those poses directly; instanced avatars interpolate baked frames using the
existing two-pose attribute layout. Native controls accept two separate jump
presses and reset on landing; holding Space does not retrigger. Authored jump
strength, gravity, collisions, editor/quidditch flight and multiplayer packets
stay unchanged. Local animation inputs include the physical launch count,
velocity and braking intent, so a faster authored single jump does not select a
roll or falsely restart as a double jump. Space avatars are normalized to about
2.85 units, so speed is converted by the avatar's height (1.8 m lobby
reference) before it drives the gait clock; cadence matches travel instead of
sliding. Ordinary space speeds therefore run, and Shift sprints. One-frame
floor dropouts (seams, steps) keep the gait grounded for 0.18 s unless the
player launched a jump.

Space controls (`physics/groundMotion.js`) keep each space's authored top
speed but move like the lobby: about half a second from rest to full pace,
release braking at 28/s to an exact rest, Shift at 1.5x, and a grounded player
that is not rising settles vertically onto floor up to 0.35 units below, so
seams and steps no longer drop contact. Air control scales with the space's
speed (the default 100 keeps the old 20) and cannot exceed the take-off or
ground top speed. Remote avatars smooth inferred speed over about 0.1 s.

Shared clips use private `@lobby/` names and append after the existing animation
entries. Space-authored player actions (including custom WALK/IDLE objects),
emotes, sitting and travel poses retain priority. Artwork/model animation
mixers and embedded world scripts are not modified. Missing optional packs or an
expanded pack that exceeds the existing single-page atlas budget retain the
complete legacy set, with its original indexes.

Avatar materials share dedicated lighting across lobby, travel and native
spaces, accounting for the native renderer's legacy light scale. Authored unlit
surfaces remain unlit; world lighting and custom shaders stay authored. This
also removes the old camera-dependent tint from instanced avatars.

## The gaits at the controller's paces

The controller moves at 3.2 m/s, and 5.4 with Shift. The pack's run is an
athletic one made for 4.8 m/s (knees high, heels to the hips) and its
sprint a flat-out one at five steps a second, so at those paces the run
played in slow motion and the sprint hovered and flailed. Where the clips
load (`features/lobby/pacedGaits.ts`), the two are refitted and keep their
names, so contacts, strides, turns and crowd bakes are made from them:

-   `RUN` is a jog: 65% of the pack's run eased toward the walk at the same
    step. It is made for about 3.6 m/s and plays at its own cadence.
-   `SPRINT` is the pack's run with 30% of its sprint's lean: about 5 m/s,
    four steps a second.

A driven reversal is the other thing the controller shapes: it stops the
body within a few frames, spins it in a fifth of a second and takes half a
second to bring it back to pace. The gait clock does not follow that
momentary stop (`LobbyGaitFeel` in `features/lobby/locomotion.ts`): the run
keeps its pace, pose and cadence, through the turn, the leaning turns lean
that run and not a walk, and no planted cut starts once the body has
stopped. Passing through zero speed while the input drives is neither a
stop nor a fresh start, and does not show the idle.

To compare by feel, a link can change these for one visit: `?motion=classic`
for everything as it was, or single numbers (`?runPose=`, `?sprintPose=`,
`?turnSteps=`, `?holdGait=`; see `features/lobby/lobbyPreviewOptions.ts`).
Native spaces load the same clips and use the same clock.

To look at motion without a GPU, bundle `features/lobby/webgpu/avatarAdapter.ts`
into a page of its own, drive it with `multiplayer/protocol/movement` from a
scripted key sequence, and take a picture every few frames: a film strip
from the side shows a pose problem that numbers do not.
