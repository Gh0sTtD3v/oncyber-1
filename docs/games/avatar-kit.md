# Avatars in games

Rules for anyone, human or coding agent, building a game in `games/<id>/`.
The lifecycle and the page bridge: [../games.md](../games.md).

## The rule

1. **Other people appear as their Oncyber avatar** unless the game says why
   not in `game.json`. A player whose avatar hasn't loaded, or who has none,
   still appears: as a stand-in body with their name.
2. **The visitor arrives in the arrival pose**: when `enter()` hears a
   lobby arrival with its view (`continuity.arrival`,
   [contract.md](contract.md); the `arrival` message in a build before the
   contract), the first frame shows their avatar crouched, facing the
   camera, with empty hands. When the page sends `entered`, the avatar
   stands up. Give them a racket, a tool or a pet only after that.
3. **A game never draws its own avatar picker and never saves an avatar.**
   It has no account to read a visitor's avatars from or to save a choice
   to. To let the visitor change avatar, ask the page for its picker and
   wear what comes back ("Changing avatar" below).

`game.json` (both lines are the default; write them anyway):

```json
"avatars": { "others": "avatar", "arrival": "pose" }
```

To opt out of either, say why in a sentence. The check prints the reason
instead of testing it:

```json
"avatars": {
    "others": "other",
    "why": "Everyone is a chess piece; the board is the game.",
    "arrival": "none",
    "arrivalWhy": "The board is seen from above, with no body to stand up."
}
```

## Use the kit

`games/kits/avatar/` is an optional library for three.js games. A game
bundles it like any other source; the lifecycle runtime never imports it
(the runtime has no renderer). Alias it in `vite.config.js` as Ace does
(`games/ace/vite.config.js`), with `dedupe: ["three", "@pixiv/three-vrm"]`
so the game and the kit share one copy of each.

```js
import {
    createAvatarKit,
    arrivalFraming,
    lobbyMotionSource,
    walkerMotion,
} from "@oncyber/avatar-kit";
import locomotionUrl from "@oncyber/avatar-kit/motion/locomotion.json?url";
import lobbyCoreUrl from "@oncyber/avatar-kit/motion/lobby-core.lcp?url";
import lobbyAirUrl from "@oncyber/avatar-kit/motion/lobby-air.lcp?url";
import emotesUrl from "@oncyber/avatar-kit/motion/emotes.json?url";

const kit = createAvatarKit({
    services, // context.services: identity.avatar and avatar(ref, signal)
    // The lobby's motion: its packs over the basic clips (which carry the wave).
    motion: lobbyMotionSource({
        basic: locomotionUrl,
        packs: [lobbyCoreUrl, lobbyAirUrl],
    }),
    emotes: () => fetch(emotesUrl).then((r) => r.json()), // fetched on first use
    height: 1.75,
});
scene.add(kit.self.root, kit.group); // the visitor, and everyone else
await kit.loadSelf();

// From the host (Ace: games/ace/src/host.js hands these to the game)
page.on("peers", (players) => kit.setPeers(players)); // poses, names, avatars, talking
function enter(continuity) {
    const view = continuity.arrival.view; // null on a direct visit
    kit.arrival.stage(view); // crouched, hands empty
    const { offset, look, fov } = arrivalFraming(view, 1.75); // the lobby's camera, avatar facing +z
}
page.on("revealed", () => kit.arrival.enter()); // the page's `entered`: stand up

// Every frame, before rendering
// With the locomotion kit: the walker's pose and this frame's controls.
kit.self.motion = walkerMotion(walker.advance(seconds, input), input);
// Without it: { speed } in lobby metres a second, { air: true }, { wave: true }
kit.update(seconds, camera);

kit.emote("HIPHOP"); // a lobby emote; kit.emote("") ends it
postPose(kit.pose(position, heading)); // others see the motion and the emote
inspect: () => ({ ...kit.inspect() /* , the game's own facts */ });
```

What it does:

-   **Avatars.** The visitor's and other players' VRMs, only through
    `services.avatar()`, so only avatars the page vouches for. A game not on
    the lifecycle host yet gets the same contract from `pageAvatarService()`
    (`@oncyber/avatar-kit/page`): vouch the identity's avatar and each
    announced player's, nothing else is fetched.
-   **Lobby motion, the lobby's own code.** With the lobby's packs
    (`motion/lobby-core.lcp`, `motion/lobby-air.lcp`) the body is driven by
    the lobby's motion clock and finishing pass, imported from
    `frontend/features/lobby` rather than copied (`src/lobby.ts`): walk to
    run to sprint blends, starts and stops, moving turns, jumps, double
    jumps, falls and landings, idle variations, a lean into starts and
    turns, the torso leading a turn, planted feet and smooth clip handoffs.
    A change to the lobby's motion reaches every game that bundles the kit.
    `walkerMotion(state, input)` turns the locomotion kit's walker into the
    signals the clock reads (travel, steering, jumps, release); without them
    it reads speed, air and how the body turns. Other players get the same
    clock from their poses. Until the clock has prepared a rig (a few
    frames), and for a game that passes only `locomotion.json`, the kit
    plays its basic idle, walk, run and jump blend. The wave and emotes play
    from the kit's own clips. Files are copied by `npm run motion`; a test
    fails when they drift. Emotes are four short lobby loops by default.
-   **Name tag and talking indicator** over each other player. The page
    decides who is talking; no audio reaches the game. The kit reads
    `talking` on each entry of `peers`. Ace's host also sets it from the
    voice helper (`connectVoice().isTalking(id)`,
    [voice-chat.md](voice-chat.md)) before handing the list to the kit.
-   **Arrival pose.** `kit.arrival` holds the crouch until `entered`, then
    stands the avatar up in 0.7 s. Call `kit.arrival.fillHands()` when the
    game hands the visitor something.
-   **Arrival camera.** One helper turns the lobby's view into a camera in
    the game's space: `arrival` in the locomotion kit
    ([locomotion.md](locomotion.md)). `arrivalFraming` is that helper asked
    for an avatar at the origin facing +z, for a game that only needs the
    framing. A game whose visitor then walks calls `arrival` itself and
    keeps the follow camera it returns (Ace does); don't compute it twice.
-   **A game that poses the rig itself** (Ace's tennis swing) sets
    `kit.self.manual = true` while it does, after `kit.self.rest()`.

A game with its own avatar code (Garden's DOM-free reader) can keep it: pass
`load` to the kit, or report the same facts itself with `drawProbe()`
(`@oncyber/avatar-kit/probe`) as Garden does.

Not built: a way to play a game's own clips on the kit's rig. `addClips`
takes lobby clips only, so a game with its own motion either poses the
bones by hand (`manual`, Ace) or keeps separate bodies for play and loads
the visitor's avatar a second time from the same bytes (Padel's match
bodies, `games/padel/src/avatars.js`). The kit also has no avatar for an
NPC, and its stand-in body has near-black legs that the departure stage
cannot tell from the black frame; the check's main visit sends no avatar,
so a game that shows the stand-in there fails `DEPARTURE_MISMATCH` (Padel
gives a visitor without an avatar its house avatar instead).

## Moving through the world: feet, hands, look, traversal

The clips are the base; inverse kinematics (IK) on top puts hands and feet
where the world is. Everything here eases in and out, is undone before the
next frame's clips, and works on any avatar the page vouches for.

```js
import {
    applyTraversal,
    createTraversal,
    walkTraversal,
} from "@oncyber/avatar-kit";

// Feet on steps and slopes, hips lowered so the lower foot reaches, soles
// tilted to the surface. A physics ray answers where the ground is.
const traversal = createTraversal({ world: physics, height: 1.75 });
kit.self.setGround(traversal.ground);

// The head and eyes, the hands, the fingers.
kit.self.lookAt(ball); // a Vector3 or an Object3D; null lets go
kit.self.hold("right", racket); // in the palm, fingers closed; null lets go
kit.self.reach("left", leverHandle); // a two-bone reach, the elbow down
kit.self.reachFoot("left", rung); // the knee forward
kit.self.grip("left", 1); // a fist, holding nothing
```

-   **Held objects** sit in the palm with their own size whatever the
    avatar's scale. Model one standing up, its grip at the origin (`grip:
"handle"`, the default: a racket, a sword, a torch), or resting on the
    palm (`grip: "palm"`). A ball is `grip: "ball"` with its `radius` in
    metres: its surface rests against the palm and each finger closes
    only until it touches, so no hand is ever inside the ball, whatever
    the ball's size or the avatar's. Don't parent a ball to the wrist
    yourself. Give a handle its `radius` too (`{ radius: 0.017 }` for a
    racket) and the fingers wrap it the same way. Letting go puts it back where it came from, at the place it
    is in the world.
-   **Rackets and bats** lie diagonally across the palm: `lean: 0.9`
    with the handle's `radius`. Held straight across the fist, a racket
    stands up in front of the face whenever the forearm rises.
-   **Two hands on one handle** (a two-handed backhand, a bat, an axe):
    `support("right", 0.1)` puts the left hand on the handle the right
    holds, 10 cm up it, lined up with the right hand's grip, wherever the
    clip takes the right hand. `support("right", null)` lets go. A
    two-handed stroke played with one hand on the racket reads as a
    broken one-hander.
-   **Nothing through the body.** `clearance(a, b, radius, bodyCapsules(bone))`
    measures how near a held thing's length (`heldSegment(racket)`) comes
    to the head, neck, trunk and legs, in metres, negative when inside.
    A side view hides a racket through the head; this number doesn't.
    The racket atelier reports it for every shot.
-   **A stroke bent to the ball.** Play the real swing and steer it with
    `planStrike({ natural, ball, contact, aim })`: `natural` is where the
    swing as played meets the ball (its racket head at contact, from the
    feet, x left, y up, z ahead), `ball` where this ball is met, `contact`
    the clip's contact moment as paced. Each frame, with `f =
plan.at(clipTime)`: `nudge("right", offset in the world, f.weight)`
    carries the hand to the ball, `kneel = f.crouch` takes a low ball
    with the knees (the hips go down; each foot stays where the clip puts
    it, so a stroke's own step or hop doesn't slide), `turnBody(f.turn)`
    turns the trunk toward the aim. Pass `pivot`, the spine at the
    stroke's own contact (same frame as `natural`): the trunk turns about
    the spine, so the contact goes round it, and an aimed shot still
    meets the ball.
    The correction is nothing at the swing's start, whole at contact and
    gone after the follow-through. How hard is `paceMove`; send the ball
    off turned by the aim, at about 1.2 times the racket head's speed.
    A softer shot is also a shorter swing: pass `compact` (0 to 0.6) and
    the swing's own racket-head path by phase (`swing`, recorded from one
    unbent play) and the backswing and follow-through draw in toward
    contact; nudge by `f.hand`, which carries every correction already
    weighted.
-   **Time the strike by the clip, not your own clock.** Ask `plan.at`
    for the clip time of the pose this frame draws, and judge contact by
    the clip time of the pose you can see. A game clock that started a
    frame apart from the clip is off by that frame's length, and uneven
    frames turn that into 10 cm misses.
-   **Meet the ball at the contact moment, not the frame after.** At full
    swing a racket head moves 30 cm a frame. Keep last frame's head and
    clock; on the frame that passes contact, `momentWithin(before, now,
contact)` says how far into it contact fell, and the ball leaves from
    `lerpVectors(headBefore, headNow, f)`.
-   **Start without a snap.** The correction eases in over the clip's
    first 0.3 s, and a nudge set while a reach is still letting go grows
    as the reach fades. Let go of the ready-position reach and start the
    stroke in the same frame; the hand never jumps to the swing.
-   **Let go without a snap.** Pass `ends` (when the game lets go of the
    clip) to `planStrike` and keep calling `plan.at(t)` past it until
    `plan.done(t)`: the reach, the knees and the turn ease out together
    while the body stands. The knees come up slower than they went down.
    A two-handed stroke keeps both hands through the finish; let go with
    `support("right", null, { ease: 0.3 })`. An emote handed back eases
    out on its own (`easeToward`): its playback slows to a hold and its
    weight starts gently, so nothing jolts a few frames after contact.
-   **What the arm can't reach, the wrist takes.** A nudge past the arm's
    reach tips a held racket's head toward where it was sent (up to half
    a radian), so a low or wide ball is still met.
-   **Footwork before the swing.** An arm straight at contact can't reach
    further, and a ball too close jams the racket into the trunk. Plan
    once when the ball is known: `stance` is the step (body frame) that
    puts the ball within `comfort` (15 cm) of the swing's own contact.
    Walk there, stop within a few centimetres, and plan again from where
    the feet are; the arm only finishes.
-   **A held handle keeps out of the body** by itself: when a clip swings
    a racket through the face (a finish, a trophy pose), the wrist turns
    it away by as much as it would be in; when a shorter swing or a
    finish draws it into the trunk, the neck or the other arm, the hand
    moves straight out from that part by as much, so the racket goes by
    in front. Mid-swing the push is whole at once, so a whipping
    finish never goes in; while an emote hands the body back to standing
    the avatar eases it (3 m/s, `easeKeepOff`), so a racket swept through
    the trunk by that blend is eased out, never snapped.
-   **Carrying.** A walk swings the arms, and what the hand holds swings
    with them. To carry something on the way, reach the holding hand to a
    point that moves with the body (an `Object3D` under `avatar.root`,
    in front of the hip) and say which way the palm faces:
    `reach("right", carryPoint, { palm: "up" })` for a ball riding on the
    hand. Let go of the reach when the throw begins.
-   **Ground.** `setGround((x, z, top) => y | null)`; `traversal.ground` or
    `groundFromPhysics(physics, { skip })` from a physics world.
    Without it the feet stand on a flat floor at the avatar's root, as in
    the lobby. The rig behind it is the lobby's own
    (`frontend/features/lobby/proceduralRig.ts`), so a fix reaches the
    lobby, spaces and games.

### Traversal

`createTraversal` is a pure state machine over rays (`src/traversal.ts`,
listed in [docs/state-machines.md](../state-machines.md)). The walker keeps
walking as the lobby does; traversal says where the ground is, stops the
walker at walls with a slide, lands it on what it jumps onto, and when the
visitor heads into something they can get over, takes the body through it.

| Mode     | When                                                                        |
| -------- | --------------------------------------------------------------------------- |
| `walk`   | On the ground. Steps up to 0.42 m are walked up                             |
| `air`    | Jumping or falling. Lands on whatever comes up under the feet               |
| `vault`  | Running at a low, thin obstacle (a fence) and jumping, or flying into it    |
| `mantle` | A low, deep one (a crate, a ledge): jump at it, or push against it          |
| `leap`   | Jumping at a ledge too high to step on, or catching one in the air          |
| `hang`   | Hanging: sideways shimmies while the ledge goes on, jump climbs, back drops |
| `climb`  | From hanging, up onto the top                                               |
| `jump`   | `traversal.jumpTo(point, from)`: an arc to a spot the game chose            |

A few rules keep stairs and edges from surprising the visitor:

-   Only a jump reaches for ledges by itself. Stepping off the side of a
    stair and turning back toward it falls to the ground; it never grabs.
-   A jump lands on steps it could walk up (up to 0.42 m) instead of
    climbing onto them.
-   The body hangs only where its feet clear the ground under the ledge.
    A ledge lower than that is climbed onto.
-   Pushing climbs onto something only when the visitor heads straight at
    it, not when brushing past its side.
-   On stairs the body follows the ground averaged a little behind and
    ahead, so the hips rise steadily, also when stopping and starting.
-   Walking, each foot is steered onto one tread as it comes down
    (footstep planning), so steps land on stairs instead of across a riser.
-   Standing still, the foot that was ahead when the walk stopped stays
    ahead: the idle stands with either leg forward. On stairs that puts
    the lead foot on the next step (up or down) and the other on the step
    behind. Each foot stands where its heel is. This lives in the lobby's
    foot rig, so the lobby and spaces stand the same way.
-   Getting over things takes the time a person takes. A mantle lasts
    0.5 s plus 0.75 s for each metre of rise and a climb from hanging
    1.6 s; a vault goes over on the hands with the legs first, and the
    feet go round an edge, never through the box.
-   A fall runs at the walker's own gravity for its whole length, also
    when the ground under it changes on the way down.
-   A long fall bends the knees a little, and a landing gives at the
    knees by how fast the body came down. A plain jump keeps its own
    landing clip. A body the traversal sets down on its feet (after a
    mantle or a climb) stands with no landing clip: pass `setDown` in the
    motion if you place a body yourself.
-   Judge motion only once the lobby's walk is in: wait for
    `avatar.lobbyMotion` before looking or measuring. Until then the
    kit's stand-in idle and walk play, and they hide what the real walk
    does.

```js
const walker = createWalker(start, {
    scale: 1.75 / 1.8,
    constrain: (state) => traversal.constrain(state), // walls
});
const move = walkTraversal(walker, traversal);

// Every frame:
const out = move(seconds, controls.read(seconds));
applyTraversal(kit.self, out, seconds); // root, hands, feet, look, tuck
if (!out.driving) kit.self.motion = walkerMotion(walker.state, input);
```

`out` says where the body is (`position`, `heading`), where hands and feet
go, how tucked it is and which clips go under it; a game that draws its own
body reads that instead of calling `applyTraversal`.

### Other players

Bones never travel. The room's pose carries position, heading and the
clip; the rest is intent, a few numbers in the game's own `net` packets:

```js
const packet = kit.intent(); // null when nothing changed
if (packet) room.send(packet);
room.on((from, data) =>
    kit.applyIntent(from, data, (id, player) => racketOf(player))
);
```

Their avatars then look, reach, hold, climb and tuck the same, with the IK
run on this device. Name a held object with `object.userData.netId`.

### Style

A game's look on every avatar, the visitor's and everyone else's, now and
as they arrive, without touching the avatar files:

```js
kit.style({
    toon: 3, // cel shading in three bands, keeping colours and textures
    outline: { color: 0x15171c, width: 0.01 }, // an ink line, metres
    tint: { color: 0x5a6cff, amount: 0.6 },
    glow: 0.25, // lit from within, for dark worlds
    scale: 0.6, // drawn size against the game's avatar height
});
kit.style(null); // as they were
```

### Try it

`npm run lab` in `games/kits/avatar` opens the IK lab at
`http://127.0.0.1:14800`: stairs, a slope, a fence, a crate, a high wall,
stepping stones, a racket, a ball and a lever, all physics bodies
(`games/kits/avatar/lab/`). `?vrm=<file in frontend/public/models>`,
`?style=toon|night|small`, `?slow=0.2` and `?at=x,z` help look closely.

## Generated motion

A move the lobby's clips don't have (a bowling release, a vault, a serve) can
be generated. `kimodoClip(readNpz(bytes), { name })` turns a motion from
Kimodo (NVIDIA's open motion model; its `.npz` output) into a clip for
`addClips`, on the same bones and scale as the lobby's packs, with the
model's own foot contacts. Play it with `motion.emote = name`; look, reach,
hold and the feet's ground probe work on top as they do on any clip.

-   Clips play in place: the game or the traversal moves the body. Pass
    `keepTravel: true` only for a move whose path is part of it.
-   `fkError` is how far the clip, rebuilt from its tracks, is from the
    source joints. Over 5 mm means the source skeleton changed: don't ship it.
-   `checkKimodo(npz, { pins })` says whether a motion is fit to play:
    planted feet that slide, joints under the floor, snaps, and hands or
    feet that miss where the game pinned them. A motion that fails is
    generated again, not shipped.
-   `compareMoves(trackFromKimodo(made), trackFromKimodo(library))`
    holds a made move up to the library's version of it: placed, sized
    and timed alike, tried mirrored, it scores how close the pose comes
    (0 to 1) and says how it differs ("the left knee bends 40° less", "it
    takes 1.6× as long"). Generation is tuned this way: make the same
    move several ways, rank them with `npm run rank -- library.npz
made/*.npz` in `games/kits/avatar`, keep the settings that come
    closest.
-   A game asks for moves in words and plays what the library has:

    ```js
    const moves = createMoves({
        catalogue, // the library's list of moves
        load: (file) => fetch(base + file).then((r) => r.arrayBuffer()),
        generate, // optional: the page's service for a move nobody has made
        onMove: (move) => kit.self.addClips({ [move.name]: move.clip }),
    });
    await moves.need([
        { name: "BOWL", prompt: "bowl underhand, ball in the right hand" },
    ]);
    kit.self.motion = { emote: "BOWL" };
    ```

    `need` resolves as soon as each move has the library's closest clip; a
    clip made for the request arrives later through `onMove`, under the
    same name. Write the prompt as a mocap label would: who moves what,
    in which order. Give `pins` where a hand or foot must be.

-   Words alone are often not followed (asked to "bowl", the model
    walks). Say what makes it the move with `beats`, in order:
    `{ joint: "rightHand", behind: 0.2, label: "backswing" }`, then
    `{ joint: "rightHand", ahead: 0.2, below: 0.5, label: "release" }`. A
    made move that misses a beat is refused, and the report names it.
-   A fast move is one motion. Pin a whole-body pose only where the body
    is nearly still (the top of a backswing, the end of a follow-through);
    a pose pinned at the release makes the swing stop there. Say so with
    `swings: [{ joint: "rightHand", from: 0, to: 1 }]` (beat to beat): a
    made move whose hand falls under 55% of its speed on the way is
    refused.
-   Sync things to the move's own moments, never to a guessed time:
    `moments: [{ name: "release", joint: "rightHand", pick: "fastest" }]`
    comes back on the move as `move.moments.release` with its `time`, where
    the hand is and its `velocity`. Let go of the ball at that time, with
    that velocity (turned to the avatar's heading, scaled to its height).

-   A made motion can shake: hands or the whole body jumping back and
    forth between frames, most often when it was generated under strong
    constraints. `checkKimodo` measures it (`shake`, refused over 3 mm)
    and `smoothKimodo(npz)` takes it out while keeping a swing's speed.
    The same goes for a wrist or elbow that twists for one frame and
    back (`flip`, refused over 30 degrees): the hand hardly moves but the
    arm shakes. When writing poses for a move, turn each limb
    continuously from frame to frame.
    Never ship a clip that shakes; smooth it or make it again.
-   A move is one action from a standing start: the throw, not the walk
    to the line. The avatar's own walking gets it there and the move
    blends in, so the same throw fits any lane. A made move whose first
    beat comes after `leadIn` seconds (default 1) or whose body travels
    more than `travel` metres (default 1.5) is refused; raise `travel`
    only for a move meant to cover ground (a vault, a running leap).
-   A made vault, leap or climb is made over nothing, so fit it to the
    obstacle the avatar meets: `fitMove(npz, { name, duration })` keeps
    only the time off the ground, measures the hips from the feet (the
    world gives the rise, not the move) and makes it last as long as the
    action does. Give them to the traversal and the kit does the rest,
    hands on the real ledge included:

    ```js
    const moves = {
        vault: (seconds) =>
            fitMove(vaultNpz, { name: "vault", duration: seconds }).clip,
    };
    applyTraversal(avatar, out, seconds, { moves });
    ```

    Never play a made traversal move as it comes: it floats over a fence
    that is not there.

-   Play a move at the strength the game needs with `paceMove`, never by
    making it again: each stretch, up to a moment or a time, gets its own
    speed, and the speed eases between them.

    ```js
    // power 0 soft .. 1 as hard as it goes
    const bowl = paceMove(move, [
        { to: "top", speed: 1 - 0.25 * power }, // a longer wind-up
        { to: "release", speed: 0.8 + 1.2 * power }, // a faster swing
        { speed: 1 },
    ]);
    kit.self.addClips({ BOWL: bowl.clip });
    ```

    The moments come back at their new times, their velocities scaled, so
    the ball let go at `bowl.moments.release` leaves faster on a harder
    bowl. A tennis shot is the same: slow the take-back, speed the stretch
    up to "impact".

-   Try one in the lab: `?clip=run-leap` (the fixtures in
    `games/kits/avatar/test/fixtures/kimodo/`), or `?clip=<url of an .npz>`.

## Changing avatar

The picker is the page's: the lobby's, with the visitor's own avatars, for
every game and every world the site frames. The page saves the choice to
the visitor's account and keeps it for the visit; the game asks, and wears.

| From | Kind            | Meaning                                                                                                           |
| ---- | --------------- | ----------------------------------------------------------------------------------------------------------------- |
| game | `avatar-picker` | Show the picker. No payload. Ignored until the game has its `identity`.                                           |
| page | `avatar`        | `{ avatarUrl, avatarId, avatarName, avatarScale? }`: what the visitor chose. Not sent when they close the picker. |

```js
import { connectAvatar } from "@oncyber/game-runtime/avatar";

const avatars = connectAvatar();
// Somewhere there is already a place for it: a menu, the arrival row.
button.hidden = !avatars.available; // no page (a dev server): no picker
button.onclick = () => avatars.ask();
avatars.on((avatar) => {
    vouch(avatar.url); // the host's services.avatar() serves it from now on
    kit.wear(avatar.url); // swaps the visitor's avatar in place
});
```

`kit.wear(url)` keeps the body where it stands, doing what it was doing,
with the clips it had; the avatar worn until then stays on until the new
one has loaded, and stays for good if it cannot be. Of two choices in a
row the last one wins. Everyone else in the room hears the new avatar in
`peers` (the page tells the room), and the kit redraws a player whose
`vrm` changed, so `kit.setPeers(players)` is all another visitor's game
needs.

The message is read on arrival the same way the page reads its own
(`readAvatarMessage`: a web address or a path of the site, never anything
else), and both sides answer the same cases
(`games/runtime/test/contract.fixtures.json`).

It is an addition to contract 3, not a new version: a page from before it
ignores the request, and a game from before it ignores the answer
([contract.md](contract.md), "Versions"). A game that offers the button
says so, and the check holds it to wearing what it is handed:

```json
"avatars": { "others": "avatar", "arrival": "pose", "change": true }
```

Lantern Tag does this (the Avatar button beside Lobby in the courtyard:
`games/lantern-tag/src/host.js`, `src/game.js`), and so does every game
started from it.

Not built: the party's roster keeps the avatar a member joined with, and
the page answers `hello` once per visit, so a frame that reloads is not
told who is visiting again.

## The check

`pnpm games:check <id>` runs an avatar stage
(`scripts/games/avatar-check.mjs`). It opens the build with
`?check=avatars&party=2`, plays the page's part for a party of two with a
test avatar (answering in the form the game greeted in: a contract game
gets the lobby's view and the party in `enter`), and asks the game for
`inspect()`:

| When                 | Must be true                                                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| after the arrival    | `avatarSelf` is `vrm` or `stand-in`, `avatarSelfInFrame`, `avatarArrival: "crouched"`, `avatarFacingCamera`, `avatarHandsEmpty` |
| after `entered`      | `avatarArrival: "standing"`                                                                                                     |
| with a second player | `avatarOthersDrawn >= 1` and `avatarOthersVrm >= 1`                                                                             |
| after `avatar`       | with `"change": true`: `avatarSelfChanges` went up and `avatarSelf` is `vrm` (`AVATAR_CHANGE`)                                  |

"Drawn" means the renderer submitted the body's meshes in the last frame,
not that an object exists. To answer the question, call
`answerInspect(inspect)` from `@oncyber/avatar-kit/page` once (it only
answers when the page was opened with `?check`). Findings are `AVATAR_*`
in `check.json`; the frames are saved as
`games/<id>/.check/avatar-arrival.png`, `avatar-party.png` and
`avatar-changed.png`. The check's page also answers a game's
`avatar-picker` with a test avatar, as a visitor who chooses at once.

If the headless browser loses its graphics device the stage fails with
`AVATAR_GPU_LOST`: run with `PW_CHANNEL=chrome`, or
`GAMES_CHECK_QUERY="&webgl"` for a game with a WebGL fallback (Garden).

Tests: `npm --prefix games/kits/avatar test`.
