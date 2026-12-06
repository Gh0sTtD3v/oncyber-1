---
title: Build a game
description: Start here to make a game for Oncyber - what a game must do, what is optional (lobby arrival, avatars, animations, walking, parties, voice, results, saved data), how it gets an interface of its own, and the SDK helper for each.
order: 5.5
---

# Building a game for Oncyber

> For a coding agent asked to make a game. A game is free web code (any
> renderer, plain three.js in the examples) that runs in a sandboxed frame
> inside Oncyber. This page says what a game must do, what is optional, and
> which helper does each thing, so the game fits Oncyber: visitors arrive
> from the lobby as themselves, with their friends, still talking.

Read this page, then `docs/games/good-game.md` (the rules and the checks).
Open the page for an area only when you use that area. A page named
`docs/games/<name>.md` here is `oncyber docs <name>` in a terminal, and
https://github.com/oncyberio/oncyber/blob/games-dev/docs/games/<name>.md on
the web.

Paths on this page are the repository's. In a game made with `oncyber new`
the same files are on your disk, in the package:

| A path on this page                            | In your game's folder                                 |
| ---------------------------------------------- | ----------------------------------------------------- |
| `games/lantern-tag/<file>` (the starter)       | `<file>`: your game is the starter, renamed           |
| `games/runtime/`, `games/kits/`, `docs/games/` | the same path under `node_modules/oncyber/sdk/`       |
| `games/ace/`, `games/crane-valley/`            | not on your disk: the repository's `games-dev` branch |

## How a game fits

-   **The game** draws its world, runs its rules and has an interface of
    its own: a title, menus and a HUD that look like this game and no
    other. It is a folder of its own that builds to static files.
-   **The page** around it is Oncyber's. It owns the visitor's identity and
    avatar, their party, chat, voice, sound volume, the menu, saved data and
    the way back to the lobby. A game never rebuilds any of these; it asks
    the page through the SDK. The page is plain on purpose, so the game is
    the thing with a look.
-   **The frame** is sandboxed (`allow-scripts allow-pointer-lock`, opaque
    origin): no cookies, no storage, no forms, no popups, no microphone, and
    only the network hosts the game declares in `game.json` → `network`.
-   **The SDK** is the lifecycle runtime (`@oncyber/game-runtime/<module>`,
    source in `games/runtime/src/`) plus optional kits in `games/kits/`:
    `avatar`, `locomotion`, `physics`, `ui`, `look`. The `oncyber` command
    carries all of it; a game imports it by name and bundles it.

## Start

The `oncyber` command (npm package `oncyber`, Node 22.18 or newer) makes,
checks, publishes and live-edits a game on your own machine or in a cloud
sandbox. Run it as `npx oncyber <command>` in the game's folder: every
command this page or the tool itself names runs as written.

```sh
npx oncyber@latest new <id> --name "Game Name"  # a working starter game in ./<id>
cd <id> && npm install
npm install --save-dev playwright && npx playwright install chromium   # once: the check's browser
npx oncyber docs                 # this page; `npx oncyber docs party` prints docs/games/party.md
npx oncyber dev                  # the game alone, on a local port
npx oncyber look src/world.js createLantern   # one thing you shaped, alone: six views and its numbers
npx oncyber check                # builds, then checks; done is this exiting 0
npx oncyber login                # once; --code where no browser can reach you
npx oncyber publish              # build, check, upload; prints the game's link
npx oncyber live --once --note "what changed"   # a draft into your open page
npx oncyber health               # after people have played: how it runs for them
```

Know before you start:

-   The starter is a small, complete game (Lantern Tag, renamed) that
    passes `oncyber check` as created and takes live drafts. Rewrite its
    `BRIEF.md` for your game first, then change the world (`src/world.js`),
    the rules (`src/round.js`), the party's match (`src/match.js`) and the
    interface (`src/ui.css`, `src/ui.js`), where the source says
    `STARTER:`. Its `src/host.js` connects the game to the page in the
    order below: keep it.
-   The starter's interface is Lantern Tag's own: night blue, lantern
    light, a lamp for an icon. Your game is another game, so draw its
    interface from its own world ("An interface of its own" below). The
    check warns (`UI_STARTER`) while the game still wears the starter's.
-   The world is code, and code cannot be seen.
    `npx oncyber look src/world.js createLantern` draws one thing alone
    from six sides, beside a visitor for scale, in about two seconds, and
    says its size, its triangles and what will draw wrong. Look at each
    thing as you shape it, long before the check ("The world: shape it in
    code" below).
-   The site is said once. During the games beta, games are published to
    the beta site, not oncyber.io, and a new game says so itself: its
    `package.json` has `"oncyber": { "site": "beta" }`, so every command
    run in its folder talks to that site. `--site <beta|oncyber|local|URL>`
    on one command says otherwise for that command. Each site keeps its
    own sign-in on this machine.
-   Signing in: `oncyber login` opens a browser and waits on this machine.
    An agent the person's browser cannot reach (a cloud sandbox, SSH) runs
    `npx oncyber login --code`, gives the person the link it prints, and
    runs `npx oncyber login --code <code>` with the code they bring back.
    The code is worthless on any other machine, so it can pass through a
    chat.
-   `oncyber check` builds first, so it always checks the code as it is
    (`--no-build` checks `dist/` as it is). It takes about a minute and a
    half and names each stage as it ends (`[ 14 s] boot        passed`),
    so a quiet stretch is a stage still playing, not a hang. Findings come
    last, each with what to change, then the stages that failed and the
    page with their rules. After a fix, `npx oncyber check --only party`
    (any stage names, with commas) runs those stages alone, in seconds;
    done is still the whole check exiting 0. If the game itself throws,
    the check stops there, in seconds, with the error and its file and
    line in your source (`at src/game.js:520:30`): fix that one thing and
    run it again.
-   The report is `.oncyber/check.json` and its screenshots are in
    `.check/`: look at them. A passing check also prints a scene profile;
    a number over its budget is a `warning SCENE_...` line that says what
    to change (`docs/games/scene-profile.md`). Warnings do not block a
    publish.
-   `oncyber publish` right after a passing check sends that build without
    checking the same code again; after any edit it builds and checks.
    A published game is unlisted: it runs at its link with the visitor's
    avatar, party, chat and voice, and is not shown in the lobby
    (`docs/games/publishing.md`).
-   Once published, change it live: open `<site>/games/<id>?live` signed in
    as the same account (give your person the link), then
    `npx oncyber live --once --note "<what changed, for a person>"` after
    each change. The page swaps the new code in within a second and keeps
    the visitor where they were, in the round they were playing. A chip
    beside Credits says which draft runs, and a card opens with the note
    and the files that changed. The command waits and says whether the
    page runs it; a draft that threw is rolled back, and the command
    prints its error with the file and line in your source
    (`src/round.js:41:9`). Without `--once` it sends a draft on every
    save. Drafts are yours alone until you publish (`docs/games/live.md`).
-   Publishing is not the end. `oncyber health` says how the game starts
    and runs on visitors' machines, by device, as findings like the
    check's (`docs/games/field-health.md`, "Reading it back"). It exits 1
    while the release on show has something to fix.
-   The checks run a real browser, a few stages at a time. On a machine
    with no GPU set `GAMES_CHECK_TIMEOUT_S=600`; on a small one
    `GAMES_CHECK_JOBS=1` runs the stages one by one.
-   Fuller examples than the starter live in the repository's `games/`
    folder on the `games-dev` branch: `games/ace/` (a whole tennis game),
    `games/crane-valley/` (flight, `docs/games/painterly-flight.md`).

## Required of every game

| What                 | How                                                                                                                                                                                                                                                                                                | Page                                |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| The lifecycle        | The game module's default export returns `prepare`, `enter`, `update`, `suspend`, `restore`, `dispose`, `inspect`. The host owns the clock: no `requestAnimationFrame` or timers for gameplay; count `update(seconds)`.                                                                            | `docs/games/contract.md`            |
| One message contract | Talk to the page only through `connectPage()` (`@oncyber/game-runtime/page`). Every message is `oncyber:game:<kind>`.                                                                                                                                                                              | `docs/games/contract.md`            |
| Declared input       | Every action is in `game.json` → `runtime.input` with its keyboard, touch and gamepad binding. Read `context.input`, `context.pressed`, `context.deltas`. No raw key, touch or gamepad listeners.                                                                                                  | `docs/games/keys-focus.md`          |
| The page's keys      | Escape, Enter and NumpadEnter belong to the page; M is yours (the page takes it only with Cmd or Ctrl). Typing in chat must not move the player.                                                                                                                                                   | `docs/games/keys-focus.md`          |
| Devices              | `game.json` → `devices` lists what works: `desktop`, `phone`, `gamepad`. The site offers the game only on those. Claim a device only when it passes.                                                                                                                                               | `docs/games/devices.md`             |
| Loading and pausing  | Report progress; the page shows the loading. Never make a loading screen, splash, spinner or progress bar of your own unless your human explicitly asks for one. Signal the first frame before `ready`, redraw on resize. One pause path: a solo game suspends, a match between people never does. | `docs/games/loading-and-pausing.md` |
| Sound                | All sound goes through the SDK's one output (`connectGameAudio`). The page owns volume, mute and the first gesture. No private mute.                                                                                                                                                               | `docs/games/sound.md`               |
| Screen space         | Keep the HUD inside the page's safe areas (`--oncyber-safe-*`).                                                                                                                                                                                                                                    | `docs/games/safe-area.md`           |
| Chat and voice       | Never build your own. No `getUserMedia`, no `RTCPeerConnection`, no chat box.                                                                                                                                                                                                                      | `docs/games/voice-chat.md`          |
| A party statement    | `game.json` → `party` says what a party of 1 to 8 is offered and what late, dropped and extra players get. A solo option at every size. A solo-only game states that; it still needs the statement.                                                                                                | `docs/games/party.md`               |
| A bot                | `scenario.json` and `bot.json` play the game with nobody at the keyboard, reading `inspect()`.                                                                                                                                                                                                     | `docs/games/good-game.md` rule 5    |
| Credits              | Every bundled file that is not yours has an author and a licence; original and procedural assets need nothing.                                                                                                                                                                                     | `docs/games/credits.md`             |

Every message kind, who sends it and the file on each side that handles it
is one list: `games/runtime/messages.json`. A game never posts a kind that
is not in it; the SDK's helpers send them for you.

### The host, in order

The host is the small file that connects the lifecycle to the page. The
order matters and the checks depend on it:

1. `createPartyLink()` first, if the game uses parties, then
   `const page = connectPage()`.
2. `page.hello()`, `await page.identity()`.
3. `session.prepare()`, draw one frame, then `page.ready()`.
4. `session.enter({ ...poses, ...(await page.enterData()) })`.
5. Draw two frames of the arrival, then `page.arrivalReady()`. Hold the
   visitor still until the page says `revealed`.
6. Pass later changes on: `page.on("party", (trip) => session.party(trip))`.

A visit opened with `?check=<stage>` is the check driving the game. Play
`scenario.json` (`runCheck`) on the plain check visit only; skip it for the
`avatars`, `party`, `results`, `locomotion`, `saved` and `process` visits.
See the starter's `src/host.js` (`games/lantern-tag/src/host.js`).

### What the game may ask its host

The game module (`src/game.js`) never talks to the page. It asks its host
through `context.services`, and `game.json` → `runtime.capabilities` lists
what it may ask for; the runtime refuses anything else with
`CAPABILITY_NOT_GRANTED` before the host hears it.

-   `assets`, `avatar` and `audio` are the runtime's names: files listed in
    `runtime.assets` (`services.asset(path)`), the visitor's avatar
    (`services.avatar(url)`), and "this game makes sound".
-   Every other name is the game's own. A call such as
    `services.call("travel", "lobby", null, signal)` reaches the
    `call(capability, operation, value)` in `src/host.js`, which answers it
    with the runtime helper for it. The starter has `travel`, `results` and
    `saved`.
-   To add one: list the name, answer it in the host's `call`, pass plain
    JSON both ways.

Page: `docs/games/contract.md`, "What the game may ask its host".

## Optional: fitting in with Oncyber

Each of these is opt-in or has a stated way to opt out. Use the ones the
game's idea calls for.

### Arrive from the lobby and leave back to it

A visitor from the lobby should land standing in the game's world, able to
walk, with "start" as a choice. `enter(continuity)` carries how they came:
`continuity.arrival` is `{ from: "lobby", view }` or
`{ from: "direct", view: null }`. `view` is the lobby's last camera relative
to the avatar's feet; open on the same picture.

-   Declare `"arrival": { "walkable": true }`.
-   Never hard-code the camera. The locomotion kit's
    `arrival(view, { at, facing, avatarHeight })` returns it in your space.
-   A title screen is for direct visits only.
-   Leaving is the mirror: declare `"departure": "matched"` and send every
    exit through `createDeparture(...).leave()`
    (`@oncyber/game-runtime/departure`). The last frame is the avatar alone
    on black. `games/ace/src/departure.js` shows the fade.

Pages: `docs/games/good-game.md` rules 1 and 2, `docs/games/departure.md`.
A game with no body to stand (a board seen from above) opts out with
`"avatars": { "arrival": "none", "arrivalWhy": "<one sentence>" }`.

### Avatars

Draw the visitor and other players as the avatars they arrived with.

```js
import { createAvatarKit } from "@oncyber/avatar-kit";

const kit = createAvatarKit({ services, motion, height: 1.75 });
scene.add(kit.self.root, kit.group); // the visitor, and everyone else
await kit.loadSelf();
page.on("peers", (players) => kit.setPeers(players));
kit.arrival.stage(continuity.arrival.view); // crouched, hands empty
page.on("revealed", () => kit.arrival.enter()); // stand up
kit.update(seconds, camera); // every frame
```

-   Avatars load only through `services.avatar()`, so only ones the page
    vouches for. Declare the avatar host in `network`
    (`cyber.mypinata.cloud`).
-   A visitor with no avatar still appears. The kit's stand-in body is too
    dark for the departure check; draw your own simple figure for that case.
-   Name tags and talking indicators over other players come with the kit.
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

Page: `docs/games/avatar-kit.md`.

### Animations

-   The kit plays the lobby's idle, walk, run, jump and wave, and lobby
    emotes with `kit.emote("<name>")`, from clip files under
    `games/kits/avatar/motion/`.
-   **Those clip files have no recorded licence yet**, so the package does
    not carry them: a game made with `oncyber new` generates its clips in
    code, as the starter's `src/motion.js` does
    (`games/lantern-tag/src/motion.js`). In the repository, bundling them
    needs an exception in `games/licenses.json`, which is a person's
    decision, not yours.
-   The kit cannot play a game's own clip files on its rig. For a game
    motion (a swing, a throw) pose the bones yourself with
    `kit.self.manual = true`, as Ace does.
-   Clips must write every bone every frame, or the arrival crouch leaves
    the avatar sunk in the floor.

### Walking like the lobby

If the visitor walks, use the locomotion kit so it feels like the lobby
(W A S D, Shift to run, Space to jump, drag to look). Declare
`"locomotion": "lobby"`.

```js
import { arrival, bindControls, createWalker } from "@oncyber/kit-locomotion";

const arrived = arrival(view, { at: spawn, facing: 0, avatarHeight: 1.75 });
const walker = createWalker(
    { ...spawn, rotation: arrived.avatarRotation },
    { scale: arrived.scale, constrain: keepInsideWalls }
);
const pose = walker.advance(seconds, controls.read(seconds)); // each frame
```

-   Don't write a walk controller or copy the speeds.
-   Stop the walker when input is paused (`walker.place({})`), or typing in
    chat slides the visitor.
-   A game about another way of moving (skating, driving, a fixed court)
    leaves `locomotion` out.

Page: `docs/games/locomotion.md`.

### Multiplayer and parties

People travel in groups of one to eight. The page puts a party in a room of
its own and tells the game who is there in one message, the trip:
`continuity.trip` in `enter()`, then `party(trip)` when it changes.

```js
import { createPartyLink } from "@oncyber/game-runtime/partyLink";

const link = createPartyLink();
link.on("arrived", ({ member, late }) => {});
link.on("dropped", ({ member }) => {}); // their seat is held 20 seconds
link.on("host", ({ self }) => {}); // one member simulates; it can change
```

-   `link.roster` lists members with a stable `id`; key scores and seats by
    it. Members play each other over the match channel through the link.
-   Don't open your own sockets or WebRTC. The slower `net` relay (about
    five packets a second) is for turn state only.
-   Decide and write down what a late, dropped and extra player gets.
-   A game that is one shared place for everyone declares `"shared"` with a
    sentence saying why.
-   There is no helper yet for handing a running match to a new host or for
    late joins; `games/lantern-tag/src/match.js` is a worked example.

Page: `docs/games/party.md`.

### Physics

Things that fall, roll, stack and get knocked over: use the physics kit,
never an engine of your own. It is tumble (`tumble.js`, WebAssembly,
deterministic: the same steps give the same bits in every browser and on
the server). Pin the build Oncyber pins:
`npm install --save-exact tumble.js@0.0.0-canary-20261123-89d3af2b`.

```js
import * as tumble from "tumble.js";
import wasm from "tumble.js/tumble.wasm?url";
import { createPhysicsWorld, createBodySync } from "@oncyber/kit-physics";

await tumble.init({ wasm }); // in prepare()
const physics = createPhysicsWorld(tumble);
physics.add({
    shape: "box",
    size: [40, 1, 40],
    motion: "static",
    position: [0, -0.5, 0],
});
const ball = physics.add({
    id: "ball",
    shape: "sphere",
    radius: 0.3,
    position: [0, 4, 0],
});
const sync = createBodySync(physics);
sync.link(ball, ballMesh); // or sync.instances(handles, instancedMesh)
physics.advance(seconds); // in update(seconds), then:
sync.update();
```

-   Step only in `update(seconds)` through `advance`: fixed 60 Hz steps.
-   Many bodies of one shape: one `InstancedMesh` (`sync.instances`), not a
    mesh each.
-   In a party the room can step the world on the server, the authority
    for everyone: the host sends the scene and players push
    (`connectServerPhysics` from `@oncyber/kit-physics/link`);
    `followServer` keeps the frame's copy on the room's state.
-   `physics.dispose()` in `dispose()`.

Page: `docs/games/physics.md`.

### Voice and chat

They already work: the visitor's lobby chat and microphone carry on in the
game with no code. Optionally place voices in space and show who is talking:

```js
import { connectVoice } from "@oncyber/game-runtime/voice";
import { GAME_MESSAGE_PREFIX } from "@oncyber/game-runtime/contract";

const voice = connectVoice(GAME_MESSAGE_PREFIX.slice(0, -1));
voice.setPoses(listener, players); // where voices come from
voice.onTalking((ids, self) => {}); // who is talking
```

Page: `docs/games/voice-chat.md`.

### Camera and microphone

The frame can't open either; the page owns them. Declare `page.media`
(`"face"`, `"camera"`, `"microphone"`) in `game.json`, then ask from a
button and read what the page hands over. For a face, ask for `face`: the
page tracks it and the game gets expression weights and head pose, never
the picture.

```js
import { connectMedia } from "@oncyber/game-runtime/media";

const media = connectMedia();
media.onFace((face, at) => {}); // { shapes: { jawOpen, ... }, matrix } or null
media.onCameraFrame((frame, at) => {}); // ImageBitmap, closed after the call
media.onMicrophone((samples, rate, at) => {}); // mono Float32Array
button.onclick = () => media.ask({ face: true });
```

Page: `docs/games/media.md`.

### Live editing

Run the factory through `LiveSession` (`@oncyber/game-runtime/live`) and
call `connectLive(session)` in the host, as the starter does. Once the game
is published, open `<site>/games/<id>?live` signed in as its owner and run
`npx oncyber live --note "<what changed>"`: each saved version is swapped
into that page without reloading, and the page shows the note and the
changed files to whoever is watching.

A swap makes a new instance of the game and hands it the old one's state:
`suspend()` saves it, `restore(saved, how)` takes it. `how.handed` is true
when another version saved the state (a swap, or a rollback) and false
after a pause, when everything is still in memory. On a handed state, put
the visitor back where they were, in the screen and the round they were
in: a draft must never send them to the start again. `kept(key, make)`
holds what every version reuses (the renderer, loaded models).

```js
function restore(saved, how) {
    if (!how.handed) return; // a pause: nothing was lost
    if (saved.screen === "play") startRound(saved.round); // not the title
    walker.moveTo(saved.at);
}
```

In this repository: `pnpm games:live <id> --push --site <url>`.
Page: `docs/games/live.md`.

### Results and the leaderboard

A game with matches (`"format": "match"`) reports exactly one result per
finished match and none for a match left early.

```js
import { createResults } from "@oncyber/game-runtime/results";

const results = createResults((result) => page.post("result", { result }));
results.begin(); // a match starts
results.report({ format: "solo", teams, winner: 0 }); // once, when it ends
results.abandon(); // left unfinished
```

A result needs at least two sides. A solo score game reports the visitor
against a named CPU side. Only results a whole party agrees on count for the
leaderboard. Page: `docs/games/results.md`.

### Saved data

The frame has no storage: the page keeps what a game saves. Declare each
key in `game.json` → `saved` with a scope, a `stateVersion`, a size limit
and a `sample`, then read and write it in the host with `connectSavedData`
(`@oncyber/game-runtime/saved`). The starter keeps one key, the visitor's
best round:

```json
"saved": {
    "best": { "scope": "visitor", "stateVersion": 1, "maxBytes": 64, "sample": { "caught": 12 } }
}
```

```js
// src/host.js, before page.hello()
const saved = connectSavedData({ namespace: "<id>", declared: manifest.saved });
// ...and in the host's call(), so the game can ask by name:
if (capability === "saved" && operation === "get") {
    const read = await saved.get(value?.key); // never throws
    return { value: read.value, outcome: read.outcome };
}
if (capability === "saved" && operation === "set")
    return (await saved.set(value?.key, value?.value)).ok;

// src/game.js, with "saved" in runtime.capabilities
const answer = await services.call("saved", "get", { key: "best" }, signal);
```

-   Read a key before you write it, and treat what comes back as input: a
    save can be missing, from an older version, or `unavailable`. Never
    write over a value that only failed to load.
-   A published game keeps each visitor's own values and nothing shared:
    `visitor` keys only, 8 at most, 16 KiB each. Signed in, they follow the
    account to every device; a guest's stay in that browser. The check
    fails any other key (`SAVED_NOT_KEPT`).
-   The page learns a game's keys when it is published. A new key works
    after the next `npx oncyber publish`, not in a live draft.
-   Never save sound settings or results.

Page: `docs/games/saved-data.md`.

### The toon look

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

Page: `docs/games/look.md`.

## An interface of its own

The page around the game is Oncyber's and plain on purpose. Everything
inside the frame is the game's: its title, menus, HUD and round-over screen
look and move like this game and no other. A visitor should know which game
they are in from one button.

-   **Draw it from the game's world.** A palette from the world's colours,
    one icon that is a thing in the world, one typeface with character.
    Not the starter's look, not another game's, not Oncyber's plain one.
-   **Everything answers.** A button goes down under the finger, a number
    that changes pops, something won flies to its counter, a card lands on
    a spring. Nothing just appears.
-   **Values drive the art.** The game says what is true (a count, the
    share of time left, a state); the interface draws it as a bar, a ring,
    a colour. Bind a value once and write it every frame; never build HTML
    in the game loop.
-   **Move like the world.** Two or three motions from the game's fiction,
    used everywhere: a lantern sways, a racing panel skews, a slime
    wobbles. The helpers stop for a visitor who asked for less motion.
-   **Draw every state**: pressed, in focus, chosen, running out, won.

```js
// src/host.js: one of the kit's eight open display faces. Credit it.
import "@oncyber/game-ui/type/fredoka.css";

// src/ui.js: the interface, a module of its own
import { bindNumber, burst, fly, meter } from "@oncyber/game-ui/juice";

const showCount = bindNumber(countEl, {
    onRise: () => burst(iconEl, { shape: "spark" }), // pops, then sparks
});
const setTime = meter(clockEl); // writes --value, 0 to 1, for CSS to draw

showCount(round.score); // every frame: writes only when it changes
setTime(round.left / round.total);
await fly(caughtAt, iconEl); // what was won flies to its counter
```

| To do this                              | `@oncyber/game-ui/juice`                               |
| --------------------------------------- | ------------------------------------------------------ |
| A value changed; no, or danger          | `pop(el)`, `shake(el)`                                 |
| A card or rows arrive; something leaves | `enter(el)`, `stagger(list)`, `await leave(el)`        |
| A number, a bar or ring, a named state  | `bindNumber(el)`, `meter(el)`, `setState(el, "low")`   |
| A total counts itself up                | `roll(el, total, { onStep })`                          |
| A reward here; a won thing flies there  | `burst(el)`, `await fly(from, to)`                     |
| The same springs in CSS                 | `installSprings(root)`: `--juice-pop`, `--juice-enter` |

-   Keep the interface in a module of its own that the live entry imports
    (the starter's `src/ui.js` and `src/ui.css`): `oncyber live` then
    restyles it in the open page. The game calls it with values; it never
    reaches into the game. Import the typeface from the host module.
-   Menus are driven by the actions `game.json` declares, not by key
    listeners of their own. Every piece is marked `data-hud` and stays in
    the safe areas. The loading is the page's: no splash in the game's
    look.
-   A typeface is someone's work: paste the face's
    `games/kits/ui/type/fredoka/credit.json` into `credits` and copy its
    `OFL.txt` to the game's `public/licenses/`. The check's finding for an
    uncredited face says exactly this.
-   `@oncyber/game-ui/oncyber-ui.css` is Oncyber's own plain look. It is
    for a tool or a first sketch; a game's screens built from it get
    `UI_PLAIN` (`docs/games/ui-kit.md`).

Page: `docs/games/interface.md` (the rules, every helper, the typefaces,
the two warnings).

## The world: shape it in code, and look at it

A game's things are three.js code: one function for each thing, which
builds it and returns it. That is the whole pipeline: no modelling tool,
nothing to download, and a change is one edit. What code does not give is
a view of what it made. So look, each time a shape changes:

```sh
npx oncyber look src/world.js createLantern     # the starter's lantern, alone
npx oncyber look src/world.js createLantern --args '{ "level": 1 }' --paper dark
npx oncyber look src/world.js createWorld --span 30   # the yard, not the fields round it
npx oncyber look public/models/statue.glb       # a model file, as it is
```

In about two seconds it writes `.oncyber/look/<name>.png`: one sheet of six
views (three-quarter, front, right, three-quarter from behind, back, top)
with a 1.75 m visitor beside the thing, a grid on the ground, and its
origin and its front marked. It prints what it measured:

```
  size       0.59 m wide, 2.52 m tall, 0.68 m deep
  stands     on the ground (its lowest point is at y = 0)
  origin     under its middle
  triangles  74 in 4 meshes, 1 sprite, 5 draw calls (under 0.1% of the 100,000 a phone's frame carries)
  faults     none measured
```

-   **Open the picture, every time.** The lines are what can be measured.
    Whether it looks like a lantern is only in the picture.
-   **One function for each thing.** It returns a `Group` or a `Mesh`, or
    an object that keeps it under `root`, and every argument has a
    default. Metres, y up, standing on y = 0 with its origin under its
    middle, its front to +z. It builds and nothing else: the game places
    what it returns. The starter's `createLantern` and `createBearer` in
    `games/lantern-tag/src/world.js` are two.
-   **`faults` are what will draw wrong**: the back of one-sided faces
    (the game draws nothing there, a hole: close the shape, or give that
    material `side: THREE.DoubleSide`), positions that are not numbers, a
    file it asked for that did not come (a texture's path), an error it
    logged (a shader that did not compile), more triangles than a phone's
    whole frame.
-   **`notes` are facts to weigh**, right in one thing and a mistake in
    another: a part that touches no other part, metal with no environment
    to show, forty meshes that could be one `InstancedMesh`.
-   **`heaviest`** names the geometry that costs most, with the segment
    numbers that set it: a pole needs 8 sides, not the default 32.
-   **When it cannot draw, it says why and exits 1**, with the place in
    your source: the line of a syntax error or of an import that does not
    resolve, the error your function threw, the exports a file has.
-   A model file is right for a thing made somewhere else (an avatar, a
    scan). `look` says what the file does not: its size in metres, which
    way it faces, where its origin is, its triangles, textures and bytes.

Page: `docs/games/shapes.md` (the conventions, every line and note, the
flags, and the shapes worth knowing: lathe, extrude, tube, merge,
instances).

## Make it good, not only correct

The checks prove a game works. They do not look at it. Before calling a game
done:

-   Give the world a look of its own: lighting, colour, something to see on
    arrival. Flat primitives on a plain floor pass every check and impress
    nobody. Shape each thing until its sheet (`npx oncyber look`) reads as
    what it is from every side, at the size a visitor meets it.
-   Give the interface the same care: its own colours, type, icon and
    motion. A game that still looks like the starter is not finished.
-   Give a round a reason to be played twice: rising pace, a risk, a score
    worth beating.
-   Look at the check's screenshots in `games/<id>/.check/` and fix what
    looks wrong. A stage can pass with the avatar drawn wrongly.
-   Say in your report what no person has looked at or played.

## In this repository

Contributors to Oncyber build the repository's own games in `games/<id>/`
with the same SDK, kits and checks, through `pnpm`:

```sh
pnpm games:new <id> --name "Game Name"   # creates games/<id>/ and lists it
npm --prefix games/<id> install
npm --prefix games/<id> run dev          # the game alone, on its own port
pnpm games:look <id> src/world.js createLantern   # one thing alone, as `oncyber look`
pnpm games:check <id>                    # done is this exiting 0
pnpm games:publish <id>                  # build, check, write frontend/public/game-builds/<id>/
pnpm games:live <id> --push --site <url> # live drafts, as `oncyber live`
pnpm games:score <id>                    # each stage, pass or fail
```

-   Alias the SDK and the kits in the game's `vite.config.js`, as
    `games/lantern-tag/vite.config.js` does. Bloom Garden (`games/garden/`)
    predates the contract: do not copy from it.
-   A game's address is `/games/<id>`, and also `/<slug>` once it has one
    (3 to 40 lowercase letters and digits, words joined by single dashes).
    A game here declares it as `page.slug` in `game.json` and runs
    `pnpm games:catalog`; a published one claims it with
    `oncyber link <id> <slug>`. The build is served from
    `/game-builds/<id>/`, never from under `/games/`; use relative URLs
    (`base: "./"`).
-   A build is committed, so it can fall behind its source:
    `games/<id>/build.json` records what it was built from, and
    `pnpm games:test` fails when the runtime, a kit the game uses or the
    game's own files changed after it (`scripts/games/build-record.mjs`).
    After changing any of them, run `pnpm games:publish <id>` again, and
    commit `games/<id>/` and `frontend/public/game-builds/<id>/`.

## Done

`npx oncyber check` exits 0, `npx oncyber publish` has printed the game's
link, and you have told your person what nobody has looked at or
played yet. In the repository: `pnpm games:check <id>` exits 0 and
`pnpm games:publish <id>` has written the build, both folders committed.
Where every rule and finding code is explained: `docs/games/good-game.md`.
