# Avatars in games

Rules for anyone, human or coding agent, building a game in `games/<id>/`.
The lifecycle and the page bridge: [../games.md](../games.md).

## The short version

Draw the visitor and other players as the avatars they arrived with.
On hosts using the Regulars guest default, a new guest may arrive as
Summer (`regulars-summer`). Use the supplied avatar reference, including
any existing account, travel or picker choice. Keep a stand-in while it loads.

```js
import { createAvatarKit, loadVRM } from "@oncyber/avatar-kit";
import { MToonNodeMaterial } from "@pixiv/three-vrm/nodes";
import { createKTX2Loader } from "@oncyber/kit-models";

const ktx2 = createKTX2Loader(renderer); // avatars may carry KTX2 textures
const kit = createAvatarKit({
    services, // with services.motion: the lobby's own clips, from the page
    nameTagMode: "sprite",
    load: (bytes) =>
        loadVRM(bytes, { ktx2, mtoonMaterialType: MToonNodeMaterial }),
    height: 1.75,
    // Draw with the current camera. Keep music and simulation running.
    onWear: () => renderer.render(scene, camera),
});
scene.add(kit.self.root, kit.group); // the visitor, and everyone else
await kit.loadSelf();
page.on("peers", (players) => kit.setPeers(players));
kit.arrival.stage(continuity.arrival.view); // crouched, hands empty
page.on("revealed", () => kit.arrival.enter()); // the page's `entered`: stand up
kit.update(seconds, camera); // every frame
```

-   Both starters use `createPoseSender`. Call it each frame. It sends changed
    poses up to 20 times per second, action changes immediately and a quiet
    refresh once a second. The page coalesces repeats and resends on rejoin.
    Most rooms send up to 30 patches a second through twenty visitors,
    then taper (18 at 33, 10 at 60) to 5 in a crowd of 120. Luna Luna’s
    public room keeps 30 through 100 visitors, then tapers. For each viewer,
    ordinary strides outside the nearest 32 are coalesced to about 5 Hz.
    Table partners keep priority and a backed-up socket slows its own
    walking updates. Action changes still use the common stream. The kit
    buffers strides for about one update interval, from 60 ms in a fast
    room to 145 ms in a slow one, uses
    optional room timestamps and coasts up to 45 cm on a confirmed walk or
    run. Jumps, seats and emotes use reported positions.
    Use `peerFacing: "pose"` when walking sideways or backwards is intentional.
    See [multiplayer.md](multiplayer.md) for heading and timing examples.
-   `oncyber dev` and the check have no account, so they draw stand-ins,
    not real avatars. Real ones show on the published game's page
    (`<site>/games/<id>`, or a live draft there).
-   Avatars load only through `services.avatar()`, so only ones the page
    vouches for. Declare the avatar host in `network`
    (`cyber.mypinata.cloud`).
-   A visitor with no avatar still appears. The kit's stand-in body is too
    dark for the departure check; draw your own simple figure for that case.
-   Name tags and talking indicators over other players come with the kit.
    They hide behind walls and scenery. A tag of your own keeps the depth
    test on (a DOM label tests line of sight first): a name seen through a
    wall gives away who is in the next room (`TAGS_THROUGH_WALLS`). A DOM
    label also hides when its player is off screen or behind the camera;
    if its CSS sets `display`, add `[hidden] { display: none }` or the
    `hidden` attribute does nothing and the label sticks to the screen edge.
-   To opt out: `"avatars": { "others": "other", "why": "<one sentence>" }`.

Changing avatar: never draw your own picker and never save an avatar. Ask
the page for its picker and wear what the visitor chose.

```js
import { connectAvatar } from "@oncyber/game-runtime/avatar";

const avatars = connectAvatar();
button.hidden = !avatars.available; // no page, no picker
button.onclick = () => avatars.ask(); // the page shows its picker
avatars.on((avatar) => kit.wear(avatar.url)); // swapped in place
```

-   Let `services.avatar()` serve `avatar.url` before you wear it (the host
    vouches for it, as for the visitor's first avatar).
-   Say so in `game.json`: `"avatars": { "change": true }`. The check then
    hands the game another avatar and fails if it is not worn
    (`AVATAR_CHANGE`).
-   Worked example: the Avatar button in `games/lantern-tag/src/host.js`.

### Animations

-   The kit plays idle, walk, run, jump, the double jump, the fall and
    wave on any Oncyber avatar. Import `avatarMotion` from
    `@oncyber/kit-locomotion` and assign
    `kit.self.motion = avatarMotion(walker.shown, walker.speed())` before
    `kit.update` and `kit.pose`. With custom physics supply
    `{ speed, air, jumps, vy }`, counting launches since the last landing.
    A single airborne flag cannot identify a second launch.
    Sits and emotes blend in and out of the pose. Keep the mixer running
    (`stopAllAction` drops the body to its T-pose for a frame).
-   The full set starts in the lobby's ready idle, `IDLE_CC0`. After 4–6
    seconds of grounded rest the avatar eases into `IDLE` or
    `IDLE_ONCYBER` over 0.85 seconds. A walk, jump, crouch or emote
    resets the wait. Each avatar has its own phase. Rigs with finger bones
    also play the hand poses. Pass speed in lobby metres per second for
    blended `WALK`, `RUN` and `SPRINT` and the corresponding launch and
    landing clips. The kit plays a roll on a moving double-jump landing
    with a measured descent faster than 7 m/s. Older sets retain their
    original idle, walk, run and jump.
-   `kit.inspect().avatarClips` lists available locomotion clips and
    `avatarPlaying` reports the dominant clip. Check these on the worn VRM.
    `avatarMotion: "page"` identifies the source alone. Refresh the SDK
    and check the host's set if a variant is missing.
-   The host maps the lobby's `JUMP_DOUBLE` to `DOUBLE_JUMP`. On the
    second launch the kit plays it once, then falls if still airborne.
    The room pose uses `a: 3` for jump, `a: 5` for double jump and `a: 6`
    for fall. Send `kit.pose` at each change, including while the local
    body is hidden in first person. Use `kit.setPeers` for other players.
    A stand-in or older rig missing the clip gets a procedural turn.
    For your own stand-in create `const turn = createJumpTurn(height)`
    once per body and call `turn(model, kit.self.motion, seconds)` each
    frame on a feet-anchored model inside the player's heading group.
-   **The clips are the lobby's own, and the page hands them over.** They
    are Oncyber's files, made by Oncyber, and a game made with these kits
    may play them. A game carries no copy: it asks its page (`motion`), and
    the page answers with the very files the lobby plays, already in the
    visitor's cache and shared by every game, so every game moves as the
    lobby does the day the lobby's motion changes. In the host:

    ```js
    import { connectMotion } from "@oncyber/game-runtime/motion";

    const lobbyMotion = connectMotion({
        offered: () => page.identity().then((who) => who.motion),
    });
    // services: { identity, asset, call, avatar, motion: lobbyMotion.clips }
    ```

    The kit asks `services.motion` first. The starter's host
    (`games/lantern-tag/src/host.js`) is wired this way, so a game made
    with `oncyber new` has nothing to add. Don't write walk or run clips of
    your own for an Oncyber avatar: the check fails an avatar that moves on
    a game's clips (`AVATAR_MOTION`), unless `game.json` says why
    (`"avatars": { "motion": "own", "motionWhy": "<a sentence>" }`).

-   The kit's `motion` option is only a stand-in for a page that hands
    nothing over (the starter's `src/motion.js` makes a plain set in code).
    The check's page and `npm run dev` hand over the package's copy of the
    lobby's clips, so you see the real motion while you work.
-   What others see is the motion your pose carries, not your bones. The
    pose sends one code: idle, walk, run, in the air, wave, or one of the
    lobby's emote names (`EMOTE_ORDER` in
    `games/kits/avatar/src/motion.ts`: `HIPHOP`, `MOONWALK`, `SITTING`,
    ...). `kit.self.motion = { wave: true }` waves, and everyone sees it.
-   `kit.emote("<name>")` plays a lobby emote, and sends it. The clips
    come from the page too, the first time one plays: on the site every
    emote in `EMOTE_ORDER`, on the check's page and `npm run dev` four
    short loops (`HIPHOP`, `MOONWALK`, `PRAYING`, `SITTING`).
-   The kit cannot play a game's own clip files on its rig. For a game
    motion (a swing, a throw) pose the bones yourself with
    `kit.self.manual = true`. Bones posed by hand are seen by nobody else:
    others still see the motion code your pose sends.
-   Clips must write every bone every frame, or the arrival crouch leaves
    the avatar sunk in the floor.

## The rule

1. **Other people appear as their Oncyber avatar** unless the game says why
   not in `game.json`. A player whose avatar hasn't loaded, or who has none,
   still appears: as a stand-in body with their name.
2. **The visitor arrives in the arrival pose**: when `enter()` hears a
   lobby arrival with its view (`continuity.arrival`,
   [contract.md](contract.md); the `arrival` message in a build before the
   contract), the first frame shows their avatar crouched, facing the
   camera, with empty hands. When the page sends `entered` (the `revealed`
   event of `connectPage()`), the avatar stands up. Give them a racket, a tool or a pet only after that.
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
(the runtime has no renderer). In this repository, alias it in
`vite.config.js` as the starter does (`games/lantern-tag/vite.config.js`),
with `dedupe: ["three", "@pixiv/three-vrm"]` so the game and the kit share
one copy of each (a game made with `oncyber new`: nothing to alias).

```js
import {
    createAvatarKit,
    createPoseSender,
    arrivalFraming,
    loadVRM,
} from "@oncyber/avatar-kit";
import { MToonNodeMaterial } from "@pixiv/three-vrm/nodes";
import { createKTX2Loader } from "@oncyber/kit-models";

const ktx2 = createKTX2Loader(renderer); // avatars may carry KTX2 textures
const kit = createAvatarKit({
    // context.services: identity.avatar, avatar(ref, signal), and
    // motion(set): the lobby's own clips, which the page hands over
    services,
    motion: async () => createMotion(), // stand-ins where a page hands none
    nameTagMode: "sprite",
    load: (bytes) =>
        loadVRM(bytes, { ktx2, mtoonMaterialType: MToonNodeMaterial }),
    height: 1.75,
});
scene.add(kit.self.root, kit.group); // the visitor, and everyone else
await kit.loadSelf();

// From the host (the starter: games/lantern-tag/src/host.js hands these to the game)
page.on("peers", (players) => kit.setPeers(players)); // poses, names, avatars, talking
function enter(continuity) {
    const view = continuity.arrival.view; // null on a direct visit
    kit.arrival.stage(view); // crouched, hands empty
    const { offset, look, fov } = arrivalFraming(view, 1.75); // the lobby's camera, avatar facing +z
}
page.on("revealed", () => kit.arrival.enter()); // the page's `entered`: stand up

const sendPose = createPoseSender((pose) => page.pose(pose));

// Every frame after movement, before rendering
function updateAvatar(seconds, position, heading, motion) {
    if (motion.emote) kit.emote(motion.emote);
    else kit.self.motion = motion; // e.g. { speed }, { air: true } or { wave: true }
    sendPose(kit.pose(position, heading));
    kit.update(seconds, camera);
}
inspect: () => ({ ...kit.inspect() /* , the game's own facts */ });
```

What it does:

-   **Avatars.** The visitor's and other players' VRMs, only through
    `services.avatar()`, so only avatars the page vouches for. A game not on
    the lifecycle host yet gets the same contract from `pageAvatarService()`
    (`@oncyber/avatar-kit/page`): vouch the identity's avatar and each
    announced player's, nothing else is fetched.
-   **Lobby motion.** Idle, walk, run, jump, the double jump, the fall and
    wave from the lobby's own clip files, which the page hands over
    (`services.motion`; the site's side is
    `frontend/features/games/motion`). The kit's `motion/` folder holds a
    copy for the check's page and `npm run dev` (copied by `npm run motion`;
    a test fails when it drifts from the lobby's).
-   **What others see.** A pose carries one motion code: idle, walk, run,
    in the air, wave, or a lobby emote named in `EMOTE_ORDER`
    (`games/kits/avatar/src/motion.ts`). `kit.self.motion = { wave: true }`
    waves for everyone. `kit.emote(name)` plays and sends an emote only
    when the kit has clips for that name from its `emotes` option. Bones a
    game poses by hand (`manual`) are seen by nobody else.
-   **Name tag and talking indicator** over each other player. The page
    decides who is talking; no audio reaches the game. The kit reads
    `talking` on each entry of `peers`. The starter's host
    (`games/lantern-tag/src/host.js`) also sets it from the
    voice helper (`connectVoice().isTalking(id)`,
    [voice-chat.md](voice-chat.md)) before handing the list to the kit.
    The name pill widens and fades in three rounded bars on its right.
    The animation follows speech activity and holds across short pauses.
    For a local tag, call `tag.setTalking(voice.selfTalking)` and then
    `tag.update(seconds)` once per frame. The kit updates peer tags.
-   **Shared 3D labels.** Keep `nameTagMode: "sprite"` on WebGPU.
    In older games, the Three.js WebGL renderer
    draws visible player and character tags together in one instanced draw
    per scene. Attach each `tag.object` to its rig and call `tag.dispose()`
    on removal. The kit shares the text and portrait textures. Motion and
    speech change the instance data. A standalone `createNameTag(name, { portrait })`
    accepts a decoded square image. The kit never fetches portraits from peers.
    Set `nameTagMode: "sprite"` for independent sprites, for example with a
    non-WebGL renderer. A supplied canvas factory selects sprites unless
    you explicitly request `"batch"` in the browser. Set up scene render
    callbacks before attaching tags so the kit can chain them.
    To draw your own pills, pass `nameTagMode: "custom"` to both
    `createAvatarKit` and `createNameTag`. The anchor remains and the kit
    skips its sprite. After each update, add `tag.wave.width` ems to the
    centred pill, shift its contents left by half that amount and draw
    `tag.wave.bars` using `tag.wave.opacity`. Each bar is inset from the
    new right edge, with a stroke from `-half` to `+half` and round caps
    of radius `tag.wave.radius`, all in ems.
-   **Character labels.** Use `createCharacterTag(name, { portrait })` with
    [townsfolk](voice-chat.md#talking-with-a-character). The optional
    portrait is a decoded square image. The tag shows a T key on desktop
    and just the name and portrait on touch. For a crowded scene use
    `compact: true`. For a renderer that batches portraits, pass
    `nameTagMode: "custom"` and supply your own portrait texture. Use
    `tag.size(pixelsPerMetre)` for the font size in CSS pixels and
    `tag.alpha` for opacity. Leave the pill at its normal width. On desktop
    `tag.controls.icons[0]` describes a separate T circle. Its `diameter` is
    in ems and its `gapPx` is in CSS pixels. Centre the pair on the anchor,
    with the T to the right of the pill. Touch controls have no icon.
    Call `tag.setPillWidth(widthInEms)` with the pill alone. The kit includes
    the shortcut and gap in the returned chat target. Refresh the layout
    when `tag.controls` changes.
-   **Post-processing.** For a separate display pass, import
    `createNameTagBatch` from `@oncyber/avatar-kit/labels`. Use custom
    anchors and keep one entry per tag with `{ tag, name, photo }` and
    `worker: true` for characters. Set `photo` to `null` to omit the image,
    or set `updated: true` when its pixels change. Call
    `batch.project(scene, camera, entries, cssWidth, cssHeight)` before
    rendering and `batch.draw(renderer, sceneTarget, exposure)` after the
    colour pass. The original target needs a depth texture. A game can
    provide a `workerPlate` callback to draw individual physical signs
    with the same atlases. Call `batch.dispose()` on teardown.
-   **Arrival pose.** `kit.arrival` holds the crouch until `entered`, then
    stands the avatar up in 0.7 s. Call `kit.arrival.fillHands()` when the
    game hands the visitor something.
-   **Arrival camera.** One helper turns the lobby's view into a camera in
    the game's space: `arrival` in the locomotion kit
    ([locomotion.md](locomotion.md)). `arrivalFraming` is that helper asked
    for an avatar at the origin facing +z, for a game that only needs the
    framing. A game whose visitor then walks calls `arrival` itself and
    keeps the follow camera it returns (the starter's `src/game.js` does);
    don't compute it twice.
-   **A game that poses the rig itself** (a tennis swing, a throw) sets
    `kit.self.manual = true` while it does, after `kit.self.rest()`.

A game with its own avatar code (its own VRM reader) can keep it: pass
`load` to the kit, or report the same facts itself with `drawProbe()`
(`@oncyber/avatar-kit/probe`).

Not built: a way to play a game's own clips on the kit's rig. `addClips`
takes lobby clips only, so a game with its own motion either poses the
bones by hand (`manual`) or keeps separate bodies for play and loads the
visitor's avatar a second time from the same bytes. The kit also has no
avatar for an NPC, and its stand-in body has near-black legs that the
departure stage cannot tell from the black frame; the check's main visit
sends no avatar, so a game that shows the stand-in there fails
`DEPARTURE_MISMATCH`. Give a visitor without an avatar a figure of your
own instead, as the starter does (`standIn: false` and its cloaked
bearer).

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

The picker sends each choice while it is open. It holds input with reason
`avatar`. The SDK's `bindSessionKeys` releases held actions and keeps the
clock and audio running. Keep the camera on its current path. Use
`createAvatarKit`'s `onWear()` to hide any custom stand-in and draw the
newly fitted body without resetting the visitor, camera or animation.
If another menu has suspended the game, redraw once without advancing
time. Initial loading, repeat choices, failed requests and superseded
selections skip the callback.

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

| When                 | Must be true                                                                                                                         |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| after the arrival    | `avatarSelf` is `vrm` or `stand-in`, `avatarSelfInFrame`, `avatarArrival: "crouched"`, `avatarFacingCamera`, `avatarHandsEmpty`      |
| after `entered`      | `avatarArrival: "standing"`                                                                                                          |
| with a second player | `avatarOthersDrawn >= 1` and `avatarOthersVrm >= 1`                                                                                  |
| once it has loaded   | a visitor drawn as their avatar (`avatarSelf: "vrm"`) has `avatarMotion: "page"`: the lobby's clips, from the page (`AVATAR_MOTION`) |
| after `avatar`       | with `"change": true`: `avatarSelfChanges` went up and `avatarSelf` is `vrm` (`AVATAR_CHANGE`)                                       |

"Drawn" means the renderer submitted the body's meshes in the last frame,
not that an object exists. To answer the question, call
`answerInspect(inspect)` from `@oncyber/avatar-kit/page` once (it only
answers when the page was opened with `?check`). Findings are `AVATAR_*`
in `check.json`; the frames are saved in `.check/` in the game's folder
(`games/<id>/.check/` in this repository): `avatar-arrival.png`,
`avatar-party.png` and `avatar-changed.png`. The check's page also answers a game's
`avatar-picker` with a test avatar, as a visitor who chooses at once.

If the headless browser loses its graphics device the stage fails with
`AVATAR_GPU_LOST`: run with `PW_CHANNEL=chrome`, or
`GAMES_CHECK_QUERY="&webgl"` for a game with a WebGL fallback.

Tests: `npm --prefix games/kits/avatar test`.
