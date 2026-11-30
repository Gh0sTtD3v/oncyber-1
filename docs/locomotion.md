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

The controller moves at 4 m/s, and 5.4 with Shift (`RUN_SPEED` and
`SPRINT_SPEED` in `multiplayer/protocol/movement.js`, the rules the lobby
server shares: a change there ships with the server, or a visitor's own
prediction and the server disagree). The ordinary pace was 3.2 m/s until
the recorded jog showed what it wants: at 3.2 its stride had to be
shortened and it read as slow. The pack's run is an
athletic one made for 4.8 m/s (knees high, heels to the hips) and its
sprint a flat-out one at five steps a second, so at those paces the run
played in slow motion and the sprint hovered and flailed. Where the clips
load (`features/lobby/pacedGaits.ts`), the gaits are fitted to the paces
and keep their names, so contacts, strides, turns and crowd bakes are made
from them:

-   **Every gait begins on the walk's footfall** (`syncGait`). The pack's
    run and sprint start on the other foot from its walk, and gaits are
    mixed and crossfaded at the same point of the cycle: mixed half a
    cycle apart, a walk and a run make a shuffle that lifts one foot and
    not the other, which is what the ordinary pace's jog was. Measure it
    with `leftLanding` before mixing any two loops.
-   `RUN` is a recorded jog: Oncyber's own run (a 0.7 s cycle, packed on
    its own as `jog.*.lcp` from `native-avatar-motion.json`), whole: it
    was recorded for about 4.1 m/s, the pace the controller now moves at
    (`?jogPose=` eases it toward the walk).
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
for everything as it was, `?jog=0` for the walk and run mixed in place of
the recorded jog, `?sync=0` for gaits left on the feet they start on, or
single numbers (`?jogPose=`, `?runPose=`, `?sprintPose=`, `?turnSteps=`,
`?holdGait=`, `?startRate=`; see
`features/lobby/lobbyPreviewOptions.ts`).
Native spaces load the same clips and use the same clock.

## Gaits made in code

`features/lobby/proceduralGait.ts` makes the walk, jog and run without the
pack: a step clock sets each foot down, rolls it from heel to toe and
swings it through; the hips ride as high as the legs under them reach,
their corners eased; each leg is solved from its hip to its ankle; the
spine, head and arms move against the legs. Two things it has from
measuring the recorded gaits frame by frame, which is how a recorded run
and a made one were told apart:

-   **The foot's path through the air.** A running foot goes on back and
    up after it leaves, travels forward under the hips, reaches out past
    where it will land, and is swept back to meet the ground at the
    ground's speed (`follow`, `kick`, `lift`, `over`). Lifted straight up
    and set straight down, the legs pedal. While it is in the air the foot
    hangs square to the shin (`ankle` points it a little): held level with
    the ground on a shin swung up behind, the ankle looks broken, and the
    toes never come up ahead of a walking heel.
-   **The arms.** Each is at its furthest forward as its own foot pushes
    off, a little before the foot across from it lands (`armLate`); the
    elbow goes out from the side as it goes back (`armFlare`); the forearm
    comes in across the chest and up as it comes forward (`armIn`), a
    sprinter's hand from the hip to the chest; fingers curl with the pace
    (`fist`). Swung like a walk's, held closer, they vanish against the
    body from behind, where the lobby's camera is.
-   **The walk's torso.** The recorded walk carries the head over the
    planted foot (about ten centimetres side to side), turns the shoulders
    well against the hips and bounces; a trunk held still over walking legs
    glides (`sway`, `counter`).

A gait is a table of numbers
(`GaitShape`: pace, cycle, share of it on the ground, lean, arm swing and
so on), so a pace that needs another gait, or a character that should move
its own way, is another table and not another recording.

What comes out is a clip in the pack's form, so contacts, starts, stops,
turns and crowd bakes are made from it as from a recorded one, and drawing
it costs the same. It replaces only WALK, RUN and SPRINT; idles, jumps and
emotes stay recordings, and the thumbs keep the pack's pose.

It is behind a link for now (`?gait=procedural`), to be judged against the
recorded gaits by eye and in the hand before it becomes the default.

The keyboard has no walk: a walk is a stick held halfway. `?pace=walk`
makes the keys walk for one visit, with Shift the ordinary jog, so the walk
can be seen from a desk.

A clip may say the pace it is made for (`userData.pace`, metres a second
on the reference rig). Calibration believes it, scaled by the figure's
legs, where it used to measure every gait from its feet: that misread fast
gaits, whose heels are off the ground for most of a short stance (a 5.4 m/s
run read as 3.1, the pack's sprint as 7.7 on the figure). The gaits made in
code say theirs exactly; the blended ones say the mix of their sources'.

To look at motion without a GPU, bundle `features/lobby/webgpu/avatarAdapter.ts`
into a page of its own, drive it with `multiplayer/protocol/movement` from a
scripted key sequence, and take a picture every few frames: a film strip
from the side shows a pose problem that numbers do not. `tasks/avatar-figure`
has it as `npm run motion` (see `motion.ts`): strips from the side, from
behind or from where the lobby's camera sits, a film at full frame rate
(`--video`), and where any bone is at each picture (`--trace`), which is
what the foot paths and arm timing above were read from.
