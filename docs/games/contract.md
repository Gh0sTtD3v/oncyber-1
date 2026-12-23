# The game contract

One contract for every game: the lifecycle. A game listed in the catalog
runs through it, is told how the visitor arrived and with whom in `enter()`,
talks to the page in one message prefix, and declares in `game.json` how it
takes arrivals and parties. `pnpm games:check <id>` enforces all of it.
Overview of games: [../games.md](../games.md).

Outside the repository, `pnpm games:new <id>` is `npx oncyber new <id>` and
`pnpm games:check <id>` is `npx oncyber check`, run in the game's folder.

## Required of every game, in short

| What                 | How                                                                                                                                                                                                                                                                                                                                             | Page                                |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| The lifecycle        | The game module's default export returns `prepare`, `enter`, `update`, `suspend`, `restore`, `dispose`, `inspect`. The host owns the clock: no `requestAnimationFrame` or timers for gameplay; count `update(seconds)`.                                                                                                                         | `docs/games/contract.md`            |
| One message contract | Talk to the page only through `connectPage()` (`@oncyber/game-runtime/page`). Every message is `oncyber:game:<kind>`.                                                                                                                                                                                                                           | `docs/games/contract.md`            |
| Declared input       | Every action is in `game.json` → `runtime.input` with its keyboard, touch and gamepad binding. Read `context.input`, `context.pressed`, `context.deltas`. No raw key, touch or gamepad listeners.                                                                                                                                               | `docs/games/keys-focus.md`          |
| The page's keys      | Escape releases pointer lock. Enter and NumpadEnter focus chat. The page takes M only with Cmd or Ctrl. Typing in chat must not move the player.                                                                                                                                                                                                | `docs/games/keys-focus.md`          |
| Devices              | `game.json` → `devices` lists what works: `desktop`, `phone`, `gamepad`. The site offers the game only on those. Claim a device only when it passes.                                                                                                                                                                                            | `docs/games/devices.md`             |
| Loading and pausing  | Report progress; the page shows the loading. Never make a loading screen, splash, spinner or progress bar of your own unless your human explicitly asks for one. Signal the first frame before `ready`, redraw on resize. One pause path: a solo game suspends, a match between people never does.                                              | `docs/games/loading-and-pausing.md` |
| Sound                | All sound goes through the SDK's one output (`connectGameAudio`). The page owns volume, mute and the first gesture. No private mute.                                                                                                                                                                                                            | `docs/games/sound.md`               |
| Screen space         | Keep the HUD inside the page's safe areas (`--oncyber-safe-*`).                                                                                                                                                                                                                                                                                 | `docs/games/safe-area.md`           |
| Chat and voice       | Never build your own. No `getUserMedia`, no `RTCPeerConnection`, no chat box.                                                                                                                                                                                                                                                                   | `docs/games/voice-chat.md`          |
| A party statement    | `game.json` → `party` says what a party of 1 to 8 is offered and what late, dropped and extra players get. A solo option at every size. A solo-only game states that; it still needs the statement.                                                                                                                                             | `docs/games/party.md`               |
| A bot                | `scenario.json` and `bot.json` play the game with nobody at the keyboard, reading `inspect()`.                                                                                                                                                                                                                                                  | `docs/games/good-game.md` rule 5    |
| Credits              | Every bundled file is in `game.json` → `credits`: someone else's with its author and licence, one you made yourself (drawn, recorded, generated by your own code) as `{ "origin": "own", "files": [...] }`. A model from an AI generator trained on others' work is not own-made: credit where it came from. Things drawn in code need nothing. | `docs/games/credits.md`             |

Every message kind, who sends it and the file on each side that handles it
is one list: `games/runtime/messages.json`. A game never posts a kind that
is not in it; the SDK's helpers send them for you.

### The host, in order

The host is the small file that connects the lifecycle to the page. The
order matters and the checks depend on it:

1. `createPartyLink()` first, if the game uses parties, then
   `const page = connectPage()`.
2. Everything else that talks to the page, before `hello`:
   `watchSafeArea()`, `connectVoice()`, `connectGameAudio()`,
   `connectAvatar()`, `createDeparture()`, `connectSavedData()` and any
   other `connect*` the game uses.
3. `page.hello()`, then `await page.identity()`.
4. `session.prepare()`, draw one frame, then `page.ready()`.
5. `session.enter({ ...poses, ...(await page.enterData()) })`.
6. Draw two frames of the arrival, then `page.arrivalReady()`. Hold the
   visitor still until the page reveals the game: the page's message is
   `entered`, which `connectPage()` hands you as the `revealed` event
   (`page.on("revealed", ...)`, or `page.revealed` once it has come).
7. Pass later changes on: `page.on("party", (trip) => session.party(trip))`.

A visit opened with `?check=<stage>` is the check driving the game. Play
`scenario.json` (`runCheck`) on the plain check visit only; skip it for the
`avatars`, `party`, `results`, `locomotion`, `saved` and `process` visits.
See the starter's `src/host.js` (`games/lantern-tag/src/host.js`).

### What the game may ask its host, in short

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

## Keeping gameplay portable

Keep `portable-v1` and the web entry. A future host should be able to run
the same rules with a different screen, controller and renderer.

-   Put rules in plain functions. For example, pass a ride's current angle,
    brake action and elapsed seconds into a step function. Test its return
    value without creating a canvas. Save plain data in `suspend()`.
-   In the game entry use `update(seconds)`, `context.input`, `pressed` and
    `deltas`. Use `context.graphics.width` and `height` for the viewport.
    Keep asset loading, saves and networking behind services or the party link.
-   Let `host.js` talk to the page, `ui.js` draw the HUD and `sound.js`
    use the game's audio output. The starters put renderer setup in
    `renderer.js` and painted textures in `world.js`. A new host can replace
    those pieces independently.

Run `npx oncyber check --portability` while editing. It scans the source
and replays one rule without building or opening a browser. Publishing
requires both `uiSeparation` and `gameplay` to be `passed` in the full
check. The quick command leaves the last full report unchanged.

### Which imports the check follows

The scan starts at `runtime.entries.game` (default `src/game.js`). It also
checks the `round`, `match` and `rules` modules in `src/` and files in
`src/logic/` and `src/rules/`, even if the entry doesn't import them yet.
It follows local JavaScript and TypeScript imports, re-exports, literal
dynamic imports and `require()` calls. Use literal paths such as
`"./movement.js"`. The scan resolves relative paths, `@/` and `/src/`.
A nested host can share its parent package's `../src/`. Type-only imports
and installed packages stay outside the scan.

-   **Game entry.** Connect the rules to the UI and to the adapters for
    `renderer`, `platform`, `world` and `sound` here. Each adapter can be
    a module or a directory under `src/`. The gameplay scan stops at
    those adapters. The host imports the entry and supplies its context.
    Importing `host.js` from the game fails.
-   **Gameplay helpers.** Accept plain values and return the next state.
    Helpers cannot import those adapters or the UI. Direct browser calls
    such as `document.querySelector`, `fetch`, `localStorage` and
    `requestAnimationFrame` in gameplay raise `GAME_PORTABILITY`.
-   **Interface.** Import `createUi` directly from `./ui.js` in the entry.
    Assign its result to a local variable. Call methods as statements,
    such as `ui.showScore(score)`. Reading properties, using return
    values, destructuring the handle or passing it to a helper fails.
    Send user actions back through callbacks. Keep the game entry and
    rule imports out of the UI and its helpers. The scan follows local
    UI imports to check this boundary. Put static HTML and CSS
    in [separate files](interface.md#separating-the-interface).
    `UI_SEPARATION` blocks publication, including when a dependency
    cannot be checked.

### Moving an existing game

1. Keep the host's page setup and services. Move the HUD markup and
   styles into `src/ui.html` and `src/ui.css`. Connect controls in
   `src/ui.js`. Let the game own values it used to read from the page.
   In Luna Luna, opening and closing the photo preview sends a boolean.
   Movement checks that flag each tick without inspecting a dialog.
2. Connect renderer and platform code in the entry. Move one real
   decision, such as switching the view from a ride seat, into a function
   in `src/rules.js`. Use it for both button presses and controller input.
3. Exercise the function in `test/gameplay.mjs`. Fix the files and lines
   reported by `npx oncyber check --portability`, then run
   `npx oncyber check` to record the results for the build.

### Testing a rule

Both starters include `test/gameplay.mjs`. The rooftop example starts
the walker beside the sculpture.

```js
import { PLINTH, keepOnRoof } from "../src/rules.js";

export const action = "up";
export default function step(
    state = { x: PLINTH * 0.6, z: PLINTH * 0.8 },
    input,
    seconds
) {
    state.z -= input.up * seconds;
    return keepOnRoof(state);
}
```

Use a relative ES module import of a real rule from `src/`. A nested host
can also replay rules it imports from its parent package's `../src/`.
The game entry must reach the rule directly or through other gameplay
modules. For this replay use static, relative imports of
JavaScript or type-strippable TypeScript (`.js`, `.mjs`, `.ts`).
Only the test and the rules it imports run.
They receive standard JavaScript without browser APIs or Node services.
No test helper or extra update loop ships with the game.

Choose an `action` declared in `runtime.input`. The first call receives
`undefined` state, a map of input values and 1/60 second. Start where a
single press changes something. Return a plain JSON object or array
synchronously. Supply any random seed in that state. The check compares
the pressed action with idle input, then holds it for a second step.
That step must give the same result after restoring the JSON in a fresh
environment. A missing test, loss of state or different result raises
`GAMEPLAY_FAILED`.

This exercises one gameplay path. The source scan can miss aliases and
indirect calls. Test menus, pause and resume on each device you claim.
For `gamepad`, exercise at least one nonzero action in `scenario.json` and
route all scenario inputs through the [device layer](devices.md).

WebGPU covers drawing. A future native host still needs to run the game
code and supply equivalents for the browser pieces. Check which modules
create HTML, paint text on a canvas, load images and play audio. Keep
them separate from the rules so the host can replace them. Check memory,
frame times and recovery after suspension on each target device.

## Rendering with WebGPU

New games and experiences start with `WebGPURenderer` from `three/webgpu`.
Use the canvas from `context.graphics`, await `renderer.init()` in `prepare`
before drawing and use `await renderer.compileAsync(scene, camera)` to warm
up materials. Standard Three materials work. For custom effects, use node
materials and `three/tsl`, or WGSL for direct WebGPU. For VRM avatars pass
`mtoonMaterialType: MToonNodeMaterial` from `@pixiv/three-vrm/nodes` in the
options to `loadVRM`. Use `nameTagMode: "sprite"` in `createAvatarKit`
because the batched labels use a WebGL shader.

For an existing WebGL game, in the game's folder:

1. Run `npx oncyber webgpu --dry-run` to see the proposed files or blockers.
2. Run `npx oncyber webgpu` for a supported Three renderer. The command
   saves originals in `.oncyber/webgpu-*/`. A fresh `publish` or `push`
   tries this conversion automatically before the build. A plain `check`
   leaves the source alone.
3. For a custom renderer, port GL calls, GLSL hooks and postprocessing by
   hand or with a coding agent. Preserve the lighting, controls and camera.
   Compare the same scene before and after, including avatars and shadows.
4. Try `npx oncyber check --only renderer`, then run `npx oncyber check`.
   If the browser loses the device or falls back on a GPU-capable machine,
   try `PW_CHANNEL=chrome npx oncyber check` with Chrome installed.

The full check must observe a WebGPU draw submitted to a visible canvas
during the first visit. A game can fall back to WebGL on other devices.
A WebGL or mixed run fails with `WEBGPU_REQUIRED`, even if the game reports
WebGPU. The check observes render passes on the main thread. It cannot
verify a worker-only renderer or a canvas updated solely by texture copies.

## Rules for a coding agent

1. **Implement the lifecycle.** The game module's default export is a
   factory returning `prepare`, `enter`, `update`, `suspend`, `restore`,
   `dispose` and `inspect` (`games/runtime/src/index.ts`). Don't run your own
   `requestAnimationFrame` loop or timers for gameplay: the host owns the
   clock, so count time in `update(seconds)`. `restore(saved, how)` is told
   whose state it takes: `how.handed` is false after a pause (this
   instance saved it and still holds everything) and true when another
   version of the game saved it, as a live draft does
   ([live.md](live.md)); only then is there anything to rebuild.
2. **Read input from `context.input`, `context.pressed` and
   `context.deltas` only**, and declare every action in
   `game.json` → `runtime.input`. The host binds keys from the manifest and
   other devices with `session.action(name, value)`.
3. **Take the visit from `enter(continuity)`**, never from a message of
   your own:
    - `continuity.arrival` is `{ from: "lobby" | "direct", view }`. On
      `"lobby"`, `view` is the lobby's last third-person camera relative to
      the avatar's feet (or null): stand the visitor in that framing.
    - `continuity.trip` is null alone, else
      `{ id, room, size, members, self, arrived, roster }`. `members` are
      the others the lobby named; `arrived` are the others now in the
      party's room; `roster` is the room's own list once it has sent one
      (arrival order, the host, seats, who dropped: [party.md](party.md)).
      `tripPlayers(trip, me)` gives one list with ids every member agrees on.
      Seed anything shared with `trip.id`.
    - Implement the optional `party(trip)` to hear when someone arrives or
      leaves after `enter()`.
4. **Talk to the page through `connectPage()`**
   (`@oncyber/game-runtime/page`), which speaks `oncyber:game:<kind>`. Don't
   post `<id>:<kind>` messages or add a kind for one game. In the host, in
   this order: `createPartyLink()` (a game with parties), then
   `connectPage()`; then every other helper that talks to the page
   (`watchSafeArea()`, `connectVoice()`, `connectGameAudio()`,
   `connectAvatar()`, `createDeparture()`, `connectSavedData()`, any other
   `connect*`); then `page.hello()`, `await page.identity()`,
   `session.prepare()`, `page.ready()`,
   `session.enter({ ...poses, ...(await page.enterData()) })`, and
   `page.arrivalReady()` once the arrival frame is drawn. The page's
   `entered` then reveals the game; `connectPage()` hands it on as the
   `revealed` event. The starter's `src/host.js`
   (`games/lantern-tag/src/host.js`) is this order in full.
5. **Declare `arrival` and `party` in `game.json`:**

    ```json
    "arrival": { "walkable": true },
    "party": {
        "sizes": [1, 8],
        "formats": [
            { "id": "singles", "label": "1 v 1", "sizes": [2] },
            { "id": "solo", "label": "Solo vs CPU", "sizes": [1, 2, 3, 4, 5, 6, 7, 8] }
        ],
        "solo": "solo",
        "late": "...", "dropped": "...", "extra": "..."
    }
    ```

    `walkable: true` means a visitor from the lobby is revealed standing in
    the world and can walk before anything starts; the page waits up to 1.5 s
    for `arrivalReady()`. `false` means the game opens on its own screen and
    is revealed at once. `party.sizes` is `[min, max]` within 1 to 8, and
    every size in it needs at least one format. Offer exactly the declared
    formats for a party's size (test it, as
    `games/runtime/test/party-statement.test.mjs` does for the starter). The same
    block states the party rule's answers (`solo`, `late`, `dropped`,
    `extra`, and `play` or `shared`): [party.md](party.md).

6. **Write `scenario.json`** with at least one assertion, using declared
   actions only. Its optional `enter` stages the visit the check sends:
   `{ "arrival": "lobby" | "direct", "party": 4 }`. Without it the check
   sends a lobby arrival when `arrival.walkable`, else a direct visit, alone.
   Assert what your game did with it through `inspect()`.
7. **Put new shared types in their own file** under `games/runtime/src/`
   and re-export it from `index.ts` with one line. `contract.ts` holds the
   enter data and message prefix, `manifest.ts` holds `game.json`.

## What the game may ask its host

The game module never talks to the page itself. It asks its host through
`context.services`, and `game.json` → `runtime.capabilities` lists what it
may ask for. The runtime refuses anything not listed before the host hears
it (`CAPABILITY_NOT_GRANTED`), so the list is everything the module can
reach.

| Name      | What it allows                                                                                                            |
| --------- | ------------------------------------------------------------------------------------------------------------------------- |
| `assets`  | `services.asset(path)`, for the paths listed in `runtime.assets`. Any other path is `ASSET_NOT_DECLARED`.                 |
| `avatar`  | `services.avatar(url)`: the bytes of an avatar the host vouches for ([avatar-kit.md](avatar-kit.md)).                     |
| `audio`   | The game makes sound. The check then fails a game with no SDK sound output (`SOUND_NOT_CONNECTED`, [sound.md](sound.md)). |
| any other | A name of the game's own: `services.call(name, operation, value, signal)` reaches the `call` its host gave the session.   |

The starter's own names are `travel` (`lobby`: leave for the lobby),
`results` (`begin`, `report`, `abandon`) and `saved` (`get`, `set`), each
answered in `src/host.js` by the runtime helper for it. Nothing outside the
game reads these names: they are not permissions the page grants. To add
one, list it, answer it in the host's `call(capability, operation, value)`
and throw for anything the host does not know (`HOST_SERVICE_UNAVAILABLE`
in the starter). Values are plain JSON both ways, and an operation is a
name that starts with a letter: letters, digits, dots, dashes and
underscores, 64 characters at most.

## What the check does with it

`pnpm games:check <id>` (stage in `scripts/games/contract-check.mjs`):

| Finding                                          | Meaning                                                                     |
| ------------------------------------------------ | --------------------------------------------------------------------------- |
| `CONTRACT_NO_LIFECYCLE`                          | A listed game has no `runtime` block in `game.json`.                        |
| `CONTRACT_NO_SCENARIO`                           | A listed game has no `scenario.json`.                                       |
| `MANIFEST_INVALID`                               | `game.json` breaks a rule above (`arrival`, `party`, `runtime.input`).      |
| `SCENARIO_INVALID`, `SCENARIO_ACTION_UNDECLARED` | The scenario asserts nothing, or presses an action the game didn't declare. |
| `SCENARIO_ENTER_INVALID`                         | `scenario.enter` asks for a party the game doesn't take.                    |
| `CONTRACT_ENTER_ARRIVAL`, `CONTRACT_ENTER_PARTY` | The page sent a visit and `enter()` didn't receive it.                      |
| `CONTRACT_LEGACY_PREFIX` (warning)               | The source or the build still says `<id>:<kind>`.                           |

A game is listed when the generated catalog (`frontend/features/games/catalog.generated.ts`, from its `listing`) has its id. A
game that isn't listed still gets the boot-only check. The last two
`CONTRACT_ENTER_*` findings come from `inspect()`: the runtime adds
`hostArrival`, `hostParty` and `hostPartyArrived`, what `enter()` was handed,
so a scenario can assert on them too.

## Messages

All are `oncyber:game:<kind>`. The page answers a build that greets with
`<id>:hello` in that old form, with `arrival` and `party` as before and no
`enter`, so published builds keep working until they are rebuilt.

This table is the handshake and the room. Every kind of every area (keys,
loading, sound, saved data, results, leaving, voice, health) is in one list,
`games/runtime/messages.json`: who sends it, the file under
`games/runtime/src` that holds the game's side and the file under
`frontend/features/games` that holds the page's. Add a kind there first;
the tests on both sides fail on a kind that is used and not listed, and on a
listed kind its file no longer handles.

| From | Kind                       | Meaning                                                                                                 |
| ---- | -------------------------- | ------------------------------------------------------------------------------------------------------- |
| game | `hello`                    | `{ contract, arrival, party }` from `game.json`. Repeated until `identity` arrives.                     |
| page | `identity`                 | `{ name, pfp, avatarUrl, motion }`. The name is at most 24 characters; `motion: true` offers the clips. |
| game | `ready`                    | Prepared: the game can be entered.                                                                      |
| page | `enter`                    | `{ arrival, trip }` for `enter()`. With `identity` on a direct visit; just before the reveal on a trip. |
| game | `arrival-ready`            | The arrival frame is drawn.                                                                             |
| page | `entered`                  | The game is revealed. Hold the clock from `arrival-ready` until this on a lobby trip.                   |
| page | `party`                    | `{ party: trip }`: the trip changed (members named, someone arrived or left, the roster changed).       |
| both | `match`                    | The party room's real-time channel: `{ data, to? }` from the game, `{ from, data }` to it.              |
| page | `match-limit`              | `{ dropped }`: packets of this game's that broke the channel's limits.                                  |
| both | `table`, `table-data`      | [Matchmaking](matchmaking.md) in any game room: requests and the table's state, and its packets.        |
| page | `table-limit`              | `{ dropped }`: table packets of this game's that broke the channel's limits.                            |
| page | `self`, `peers`, `net`     | The room: the visitor's room id, everyone else, relayed packets.                                        |
| game | `movement-hint`            | Optional `{ mode, moved }` for [first-visit walking and flight keys](keys-focus.md).                    |
| game | `pose`, `net`              | The visitor's pose, a packet for the room.                                                              |
| both | `exit`, `error`, `dispose` | Back to the lobby, failed to load, the visit is over.                                                   |

### Movement timing

The pose stays `{ x, y, z, h, a }`. A peer can also carry `moveMs`, the
low 16 bits of the game server's monotonic receipt clock. Only compare
short consecutive intervals with `(next - previous) & 65535`. The stamp
can repeat and wrap. It conveys neither identity nor wall time. Older
rooms omit it. Keep it when passing peers to the [avatar kit](avatar-kit.md).
See [multiplayer.md](multiplayer.md) for room choice and testing.

### Public release assets

The optional `release-asset` request lets opaque game frames reuse the page’s
HTTP cache on refresh. Call `releaseAsset(url, signal)` from
`@oncyber/game-runtime/release-assets` and fall back to the original loader
on `null`. This works only for public immutable files up to 8 MiB under
`assets/` or `helpers/` in the current hosted release. The SDK sends the
relative path and a fresh message port. The page acknowledges with `true`
then transfers an ArrayBuffer, or sends `null` on refusal or failure.
It omits credentials, blocks redirects and never accepts arbitrary URLs.
A new release has its own cache keys. Drafts and external avatars use
their normal loaders.

### Game actions in More

Register secondary actions once per visit, after the page answers `hello`.
Keep a keyboard or touch fallback until the page confirms all actions.
Standalone and older pages leave it in place.

```ts
import { connectGameMenu } from "@oncyber/game-runtime/game-menu";

const menu = connectGameMenu({
    items: [{ id: "map", label: "Park map" }],
    onReady() {
        localMapButton.hidden = true;
    },
    onAction(id) {
        if (id === "map") openMap();
    },
});
// Call menu.dispose() on teardown.
```

-   The game sends `menu` with `{ items: [{ id, label }] }`. Each valid
    list replaces the previous list. An empty list clears it.
-   Use up to five unique IDs (a lowercase letter followed by up to 31
    lowercase letters, digits or hyphens). Labels are plain text, trimmed
    to 1–32 characters. Markup, control characters and invalid lists are
    rejected. The host decides how the actions appear.
-   The page answers `menu-ready` with `{ ids }` in registration order.
    Selecting an item dismisses More and sends `menu-action` with `{ id }`.
    The helper accepts only the registered IDs from the expected parent
    window and origin. Handlers run in the game frame.
-   To offer a picture in More, register `{ id: "photo", label: "Take a photo" }`.
    In `onAction(id, reply)`, capture one game frame with labels hidden.
    When the port is present, send only an `ImageBitmap` with
    `reply.postMessage(bitmap, [bitmap])`. The page accepts up to 8192 pixels
    per side and 33,554,432 pixels total, then encodes a PNG. The port
    expires after six seconds. `true` means the page requested a download.
    The browser decides whether to save it. Offer a manual preview if the
    port is missing, returns `false` or times out. Keep the sandbox unchanged.
-   The page owns navigation, sound, fullscreen, avatar selection and
    attribution. Keep those controls out of the game's list.

### Game settings in More

What a visitor can set in a game (graphics, look sensitivity, effects)
lives in the page's Settings: the first row of More, drawn in the site's
interface like a space's. The game names each setting and applies each
change; it draws no settings panel of its own, except as the fallback
until the page confirms.

```ts
import { connectGameSettings } from "@oncyber/game-runtime/game-settings";

const settings = connectGameSettings({
    settings: [
        { id: "edges", label: "Smooth edges", kind: "toggle", value: true },
        {
            id: "graphics",
            label: "Graphics",
            kind: "choice",
            value: "auto",
            options: [
                { id: "auto", label: "Auto" },
                { id: "high", label: "High" },
                { id: "low", label: "Low" },
            ],
        },
        {
            id: "sensitivity",
            label: "Look sensitivity",
            kind: "range",
            value: 1,
            min: 0.3,
            max: 2.5,
            step: 0.1,
        },
    ],
    onReady() {
        localSettingsButton.hidden = true;
    },
    onChange(id, value) {
        apply(id, value); // and save it, if it should last (saved-data.md)
    },
});
// settings.set("edges", false) when the game changes one itself (a key).
// settings.update(list) to relabel or replace the list.
// Call settings.dispose() on teardown.
```

-   The game sends `settings` with `{ settings: [...] }`. Each valid list
    replaces the previous one, values included: the game's list is the
    truth. An empty list removes the Settings row.
-   Up to twelve entries, each with a unique `id` (as a menu item's), a
    plain-text `label` of 1–32 characters and a `kind`: `toggle` (a
    boolean `value`), `choice` (2–6 `options` of `{ id, label }`, labels
    up to 24 characters, `value` one of their ids) or `range` (`min`,
    `max`, `step`, a `value` between them, at most 400 steps, and an
    optional `unit` of up to 6 characters shown after the number). One
    malformed entry refuses the whole list.
-   The page answers `settings-ready` with `{ ids }` in order. When the
    visitor changes one it sends `setting-change` with `{ id, value }`.
    The helper accepts it only from the expected parent window and
    origin, only for a registered id, and only when the value fits the
    setting; a range value arrives on the setting's own steps.
-   The page does not keep the values. Read them from saved data before
    you register, and write them in `onChange`
    ([saved-data.md](saved-data.md)).
-   Actions are not settings: "Take a photo" stays a menu action above.

## Versions

`hello` carries the contract a build was made for (`CONTRACT_VERSION`), and
the page acts on it:

| A build's contract                  | What the page does                                                                                                   |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| The page's own (3)                  | Runs it.                                                                                                             |
| One it still speaks (2)             | Runs it, and says it is out of date: a console warning in development, `data-contract-support="older"` on the frame. |
| Older than that, or none            | Does not load it: the visitor sees why, and the lobby's trip ends with `<id>-contract-too-old`.                      |
| Newer than the page                 | Does not load it (`<id>-contract-too-new`): the site is behind the build.                                            |
| The old `<id>:<kind>` form (Garden) | Answered in that form, as before; it has no version to read.                                                         |

Raise the version when a message or the enter data changes shape or
meaning, in both halves at once, and say what changed:

-   **2** One prefix for every game; `enter` carries the visit.
-   **3** Keys: the page's chords arrive as `key` with `mod: true`
    ([keys-focus.md](keys-focus.md)). Since 2026-12-19 M on its own is the
    page's again (sound, everywhere on Oncyber), an addition that older
    pages ignore. The `storage`
    message and the values in `identity` are gone: saved data is
    [saved-data.md](saved-data.md).

An addition both sides may ignore does not raise the version: a new kind an
older page drops, with an answer an older game drops. The avatar picker
(`avatar-picker`, `avatar`; [avatar-kit.md](avatar-kit.md)) was added to
contract 3 that way. The cost is that a game cannot tell from the version
whether the page has the picker: a page without it stays silent. The
lobby's animation clips (`motion`, asked for and answered under the one
kind) were added the same way, and there the page says so first:
`motion: true` in its `identity`, so a game never waits on a page that
would not answer.

`pnpm games:check` fails a build that greets with another version than the
runtime's (`CONTRACT_VERSION`), and `pnpm games:test` fails when a committed
build was not rebuilt after the runtime changed ([../games.md](../games.md),
"Check and publish").

## Where it lives

| File                                               | What                                                                       |
| -------------------------------------------------- | -------------------------------------------------------------------------- |
| `games/runtime/src/contract.ts`                    | Enter data (`Arrival`, `Trip`), the prefix, bounded readers, `tripPlayers` |
| `games/runtime/src/manifest.ts`                    | `game.json` types and `validateGameJson`                                   |
| `games/runtime/src/page.ts`                        | `connectPage()`, the game's side of the bridge                             |
| `frontend/features/games/contract/gameContract.ts` | The page's side: prefix, `enter` message, the trip from the party's room   |
| `games/runtime/messages.json`                      | Every message kind, who sends it, and the file on each side                |
| `games/runtime/test/parity.test.mjs`               | Both halves loaded and compared: version, prefix, limits, and every reader |
| `games/runtime/test/contract.fixtures.json`        | The cases both halves must answer the same way                             |
| `scripts/games/contract-check.mjs`                 | The check stage                                                            |
| `games/lantern-tag/`                               | The reference: `src/host.js` (host), `src/game.js` (game), `scenario.json` |

### Optional Luna Luna People actions

The park sends `park-teleport` with an `available` boolean on changes to
on-foot availability and on a page probe. The page hides the actions on
builds without this signal. For Go to them, the page sends the same kind
with `target: { x, y, z, a }` from the room and a landing `slot`. Only the
parent page can request placement. The game checks its state and finds a
nearby walkable spot, or stays put.

Bring everyone here uses the room's moderator-only `SUMMON_COMMAND`.
Each available visitor sees Go now and Stay here for five seconds. The
page checks the sender's role and position again before moving. The frame
has no API for issuing moderator commands.
