---
title: Build a game
description: Start here to make a game for Oncyber - what a game must do, what is optional (lobby arrival, avatars, animations, walking, parties, voice, results, saved data), how it gets an interface of its own, and the SDK helper for each.
order: 5.5
---

# Publishing a three.js experience on OO or Oncyber

> For a coding agent asked to make a game, or any interactive 3D
> experience (a social place, a show, a toy), and publish it on OO or Oncyber.
> Both platforms use the same SDK and the same `oncyber`
> command. This file is short on purpose: the commands
> from an empty folder to a link, what Oncyber already does for you, what
> every game must do, and one line for each area with the page that has
> the rest. Open a page only when you use its area.

## Where to publish

Build and test without signing in. When the creator is ready to publish,
confirm the destination if the only clue is the stock /about prompt,
which says "on Oncyber". Honor any site the creator explicitly chose.
If the destination is unclear, ask
"Where should I publish this? OO (oo.gg) is for games. Oncyber (oncyber.com)
is for art, galleries and social hangouts." Wait for their answer.
Both use the same SDK. For updates, keep the original site. If the request
and project disagree, confirm the destination before publishing.

Replace `<site>` in the commands with the chosen URL. Use `--site https://oo.gg`
for OO or `--site https://www.oncyber.com` for Oncyber. Use the same site
for sign-in and publishing. If publishing is unavailable, explain why and
stop. Never switch sites or publish to both without permission.
Publishing creates a shareable draft. Homepage placement is separate.

Handle the commands for the creator. Only sign in on the chosen platform.
Reuse a valid login. If approval is needed, share the link from the CLI.

A page named `docs/games/<name>.md` here is `npx oncyber docs <name>` in a
terminal (`npx oncyber@latest docs <name>` works in any folder, before a
project exists; `npx oncyber docs --list` names them all), and
https://github.com/oncyberio/oncyber/blob/main/docs/games/<name>.md on the
web. In a project made with `oncyber new`, `games/lantern-tag/<file>` (the
starter) is your own `<file>`, and `games/runtime/`, `games/kits/` and
`docs/games/` are under `node_modules/oncyber/sdk/`.

## From an empty folder to a link

The `oncyber` command (npm package `oncyber`, Node 22.18 or newer) makes,
checks, publishes and live-edits an experience on your machine or in a
cloud sandbox. Publishing needs oncyber 0.3.0 or newer. Check the version
with `npx oncyber --version` in the game. If npm still has an older
version, use the [SDK archive instructions](https://github.com/oncyberio/oncyber/blob/main/games/cli/README.md#install).
Keep the game's lockfile. The portable contract introduced in 0.3.0 stays
supported. New checks should warn by default or apply to a feature the
game explicitly enables.

Run the first command in the folder the project goes in, then work in
the project's own folder.

```sh
npx oncyber@latest new <id> --name "Its Name"   # a working starter in ./<id> (add --experience for a place, not a game)
cd <id> && npm install
npm install --save-dev playwright   # the check's browser (`npx playwright install chromium` only if none is installed)
npx oncyber dev &                   # optional, to look at it yourself: it keeps running, so start it in the background
npx oncyber check                   # builds, then checks it in a real browser; done is exit 0
npx oncyber login --site <site>     # ask for approval only if needed (see 3. below)
npx oncyber publish --site <site>   # build, check, upload and print the link
npx oncyber live --once --note "what changed"   # into your open page, no reload (a development or preview site only)
```

1. **Start from the starter.** `new` writes a small, complete game that
   passes the check as written (`--experience` writes a place with no
   rounds instead). Rewrite `BRIEF.md` first, then change the code where
   the source says `STARTER:`. Keep `src/host.js`: it connects the game
   to the page. The id is 3 to 32 lowercase letters, digits or dashes,
   starting with a letter. Keep rules in plain functions you can test without
   a browser (`src/round.js`, `src/match.js` or `src/logic/`). In the game
   entry use `update(seconds)`, declared actions, `context.graphics` and
   host services. Wire the renderer, platform, world, sound and UI adapters
   in the game entry. Keep these imports out of gameplay helpers.
   **Separate the interface.** Put static HTML in `src/ui.html`, styles
   in `src/ui.css` and controls in `src/ui.js`. Both starters import
   `./ui.html?raw` and `./ui.css?inline` there. The host can also mount
   the files at startup. Keep inline HTML out of JavaScript. Import
   `createUi` directly in the game entry. Call methods as statements,
   like `ui.view(firstPerson)`, and receive actions through callbacks.
   Store the camera choice in game state so buttons and controllers
   share one rule. See `docs/games/interface.md`.
   **Test a rule.** In `test/gameplay.mjs` import a real rule used by
   the game. Export a declared `action` and a default
   `step(state, input, seconds)`. Run `npx oncyber check --portability`
   while editing. Publishing requires both the source scan
   (`uiSeparation`) and the rule replay (`gameplay`) to pass. The action
   must change state without a browser and the next step must match
   after JSON restore. See `docs/games/contract.md`. Games claiming
   gamepad support must play the scenario through the controller. Include
   a nonzero action and bind every scenario action in `runtime.input`.
   **Write WebGPU.** Keep the starter's `WebGPURenderer` from `three/webgpu`,
   await `renderer.init()` in `prepare` and use node materials or `three/tsl`
   for custom shaders. For an existing WebGL game run `npx oncyber webgpu --dry-run`,
   then `npx oncyber webgpu`. Port any remaining GL calls and effects, compare
   the views and run `npx oncyber check --only renderer`. Publishing requires
   a full check with WebGPU drawing to the visible canvas. A fallback on
   older devices is fine. If the check loses the GPU, try `PW_CHANNEL=chrome`.
2. **Check.** `npx oncyber check` takes 1 to 3 minutes (more with no
   GPU: set `GAMES_CHECK_TIMEOUT_S=600`), so give it a long timeout or
   run it in the background and read `.oncyber/check.json`. Each finding
   says what to change and names its page.
   `npx oncyber check --only <stage>` reruns one stage; done is still
   the whole check exiting 0. Look at the screenshots it leaves in
   `.check/` (`games/<id>/.check/` in the repository).
   Before publishing, also open the production build on a direct visit
   and refresh it. Time the first drawn frame and the first response to
   input separately. Delay full-size textures and the avatar. Check that
   the visitor can start playing and the final assets appear in place
   when the downloads resume. Keep the SDK's `connectPage` handshake so
   the game can still greet the page after a guest fallback.
   For public release files, `releaseAsset(url, signal)` from
   `@oncyber/game-runtime/release-assets` can reuse the page’s HTTP cache.
   Fall back to the original loader on `null` (see `docs/games/contract.md`).
3. **Publish.** `npx oncyber login --site <site>` prints one link and waits for the
   person to click Authorize. Always give them that link: it works on
   any device and for a day. In the cloud (no browser of the person's
   on your machine; a browser opened there is not signed in as them)
   it prints the link and stops: ask the person to paste back the code
   the page shows after Authorize, and run
   `npx oncyber login --site <site> --code <code>`. "Not approved yet" and exit code 3 mean
   only that the wait ran out: run the same command again, it picks up
   the same link and an approval given in between. On a machine that is
   already signed in it says so and asks nothing. Then
   `npx oncyber publish --site <site>` prints the link, `<site>/games/<id>`.
   A new experience is a **draft**: it runs at its link and shows under
   the owner's "My games"; nobody else is shown it.
4. **Change it live** on a development or preview site:
   `npx oncyber live --once --note "<what changed>"` swaps the new code
   into the open page. On a production site, publish again.
5. **After people play**, `npx oncyber health` says how it runs on
   visitors' machines. In the dev checkout, read a multiplayer export with
   `node games/cli/bin/oncyber.mjs health <id> --from report.csv --json`.
   Check the sample size and reproduce with two clients before tuning.
   See `docs/games/field-health.md`.

Every detail of these steps (the sign-in with no browser or no person,
`--site`, `look`, `games`, `link`, `unpublish`): `docs/games/start.md`,
`docs/games/publishing.md`. For private version previews and shared
source history in the dev checkout, see `docs/games/versions.md`.

## Multiplayer decisions

Read `npx oncyber docs multiplayer` (`docs/games/multiplayer.md`) before
building shared play. Keep
`createPoseSender` and `kit.setPeers` from the starter. A social world
shares nearby poses. A party adds a roster and match channel. To let
whoever is in the room start a match together (the game, or one part of
it such as a race), use `createMatchmaker` (`docs/games/matchmaking.md`):
it gathers players, counts down and gives the table its own channel. Pick one
authority for seats and scores, send complete snapshots for rejoin, and
use `followPartyPhysics` for bodies stepped by the party room. Start a
physics scene once per round. A host change continues it. Verify turns,
stops, a late join and a disconnect with two independent clients. Report
simulated party checks separately from real network tests. Check installed
exports first, since earlier SDK builds may lack these helpers.

## Walking experiences

-   For a shared world, set `"format": "world"` and describe what visitors
    share in `party.shared`. Send poses with `bridge.pose` and pass incoming
    peers to `kit.setPeers` even when visiting alone. Keep each remote
    stand-in and name tag visible until the avatar loads. Before publishing,
    test with two independent visitors and block one avatar download.
-   Start in third person. Use `playerView` and bind Q to switch the
    view. A seat may start in first person. Preserve the walking choice
    when dismounting. See `docs/games/experience.md`.
-   Request lobby motion through `services.motion` and drive the local
    and remote rigs with the avatar kit. The page supplies the complete
    default movement library, including `IDLE_CC0`, `IDLE_ONCYBER`,
    `IDLE`, `SPRINT`, `DOUBLE_JUMP`, landings and falls. Emotes load
    separately. Use `avatarMotion` with the actual jump count. A custom
    movement controller supporting a second jump declares
    `avatars.doubleJump: true`. Verify `avatarMotion` is `page`, check
    `avatarClips` and observe `avatarPlaying`. See `docs/games/avatar-kit.md`.
-   Keep the three voice bars inside the right end of the name pill.
    The avatar kit animates them. A custom tag renderer can use
    `nameTagMode: "custom"` and read `tag.wave` after the kit updates.
-   For an approved nearby character, use `createCharacterTag` from
    `@oncyber/avatar-kit` with `connectTownsfolk`. The portrait and name
    share a pill with a T icon beside it on desktop. The page handles
    clicks and taps through one target covering the pill and the T icon
    when shown. For the physical T key, bind `KeyT` to a talk action in
    your game and call `talk.open()` on press.
    See `docs/games/voice-chat.md` for the position and visibility contract.
-   Apply page avatar choices with `kit.wear(ref)`. The picker holds input
    through `bindSessionKeys` with reason `avatar`. Keep sound, the game clock
    and the current camera running. Use `onWear` for an immediate redraw
    without moving the visitor or resetting the camera. See `docs/games/avatar-kit.md`.
-   Match the lobby on desktop. Bind Left and Right arrows to `turnLeft`
    and `turnRight`. Before walking, turn the camera by
    `(input.turnLeft - input.turnRight) * CAMERA.keyTurnRate * seconds`. A and D strafe.
    Up and Down arrows share forward and back with W and S. The avatar
    kit grounds the ready and relaxed idles relative to the avatar root.
    Place the root at the walking surface.
-   For phones, declare the four `stick-*` directions and `button:Jump`,
    `button:Run` in `runtime.input`. Keep the starter's `bindDeviceControls`
    and `bridge.touchTurn` for the lobby thumbpad and camera steering.
    The runtime supplies the Run and Jump icons and accessible names.
    Reserve space for ride prompts by moving the button group as needed.
    Dragging the view takes priority. Never draw a second stick or reset
    the SDK buttons with global CSS. See `docs/games/devices.md`.
-   Use `graphics.pixelRatio` once, without another automatic scale.
    For a close player shadow, use `avatarShadowFrame` from
    `@oncyber/kit-look` to fit a separate projection to the local avatar. Keep distant objects on a shared map.
-   Profile the widest view as well as the entrance. At Luna Luna’s wheel
    we update transforms once per frame, bake fixed supports, keep moving
    cabin shadows live and draw only visible shells in the camera pass.
    Keep offscreen casters and seat IDs intact. On dense screens try
    `pixelRatioFor({ width, height, devicePixelRatio, pixelBudget: 2560 * 1440 })`
    from `@oncyber/kit-look` in the host. Compare at fixed quality first,
    then test Auto and zoom. Time a full ride and a flight. Record draw
    intervals and GPU time separately. While flying, skip low casters
    only when they cannot shadow any surface using the close map, even
    as the rider moves between updates. See `docs/games/world-design.md`.
-   Offer up to five secondary actions in More with `connectGameMenu`
    from `@oncyber/game-runtime/game-menu`. Keep a local fallback until
    `onReady`. Leave the dock controls and credits to the page.
    See `docs/games/contract.md` for a working example.
-   Put what a visitor can set (graphics, sensitivity, effects) in the
    page's Settings, the first row of More, with `connectGameSettings`
    from `@oncyber/game-runtime/game-settings`: name each one as a
    toggle, a choice or a range and apply `onChange`. The page draws the
    controls in the site's interface. Don't build a settings panel of
    your own; keep one only as the fallback until `onReady`.

## What Oncyber does, so you never build it

Your experience runs in a sandboxed frame inside Oncyber's page, the same
page every space and the lobby have. The page already gives every
experience:

-   the loading screen and cover, from the progress you report;
-   the visitor's identity, avatar and avatar picker;
-   the lobby's own walk, run, jump, wave and emotes for that avatar,
    handed to your game when it starts and shared by every game;
-   their party (1 to 8 people who travelled together) and its room;
-   the dock: voice, chat, sound, full screen, the way back to the lobby;
-   on phones, the lobby thumbpad and buttons for the actions you declare;
-   saved data per visitor, and credits.

So never build a splash or loading bar, sign-in, an avatar picker, walk
or run clips for an avatar, a chat box, a microphone or mute button,
sockets or matchmaking, or storage.
You write the world inside the frame, its WebGPU renderer, its rules and
an interface of its own.

The frame has no cookies, storage, popups or code built at runtime, and
reaches only the network hosts `game.json` declares: ship everything you
load inside the build. The build makes models light by itself (textures
to KTX2, meshes compressed, a line printed for each); loose images, video
and sound ship as they are, so keep them small (`docs/games/models.md`).

## Pick your path

-   **A new game** (rounds, a score, a winner): the steps above.
-   **A new place** (a hangout, a gallery, a show, a toy): the same with
    `npx oncyber new <id> --experience`. Page: `docs/games/experience.md`.
-   **Bring an experience you already made.** Read `docs/games/bring.md`.
    Keep its world and its look. Move direct browser calls into the
    host or presentation modules, replace control reads with actions,
    and test one shared rule. See `docs/games/contract.md` for migration
    steps. Run a full check before publishing to refresh older reports.
-   **Change a space you already have** (a gallery or world made in
    Oncyber's studio): not a game, no check, a push is live.
    `npx oncyber world spaces`, then `world pull` / `world push` for its
    content and `world script pull` / `check` / `push` for code that runs
    on it. Read `docs/games/spaces.md` first, nothing else.

## Required of every game

The starter already does each of these and the check enforces them. Keep
them true as you change it (the full table: `docs/games/contract.md`).

| What                 | In one line                                                                                                                                   | Page                                |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| The lifecycle        | The host owns the clock: no `requestAnimationFrame` or timers for gameplay, count `update(seconds)`                                           | `docs/games/contract.md`            |
| One message contract | Talk to the page only through `connectPage()` (`@oncyber/game-runtime/page`)                                                                  | `docs/games/contract.md`            |
| Declared input       | `game.json` → `runtime.input`. Use the SDK. Escape only unlocks the cursor. Enter focuses chat. Use `keys.unlockPointer()` for in-game tools. | `docs/games/keys-focus.md`          |
| Devices              | `game.json` → `devices` lists only what passes: `desktop`, `phone`, `gamepad`                                                                 | `docs/games/devices.md`             |
| Loading and pausing  | Report progress; never draw a loading screen. A solo game suspends, a match never does                                                        | `docs/games/loading-and-pausing.md` |
| Sound                | All sound through the SDK's one output; the page owns volume and mute                                                                         | `docs/games/sound.md`               |
| Screen space         | Keep the HUD inside `--oncyber-safe-*`                                                                                                        | `docs/games/safe-area.md`           |
| Chat and voice       | The host provides lobby chat (Global and direct messages) and voice. Leave Enter to the SDK.                                                  | `docs/games/voice-chat.md`          |
| A party statement    | `game.json` → `party`: what 1 to 8 people are offered, and late, dropped and extra players                                                    | `docs/games/party.md`               |
| A bot                | `scenario.json` and `bot.json` play it with nobody at the keyboard, reading `inspect()`                                                       | `docs/games/good-game.md`           |
| Credits              | Every bundled file is in `game.json` → `credits`, yours or someone else's                                                                     | `docs/games/credits.md`             |

## Areas: open the page when you use one

Each is opt-in. The starter already uses most of them: read its source
before the page.

| Area                    | What you get                                                                                                                                                              | Import                              | Page                                              |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | ------------------------------------------------- |
| Arriving and leaving    | Land standing in the world from the lobby's last view; leave through one matched exit                                                                                     | `@oncyber/game-runtime/departure`   | `docs/games/departure.md`                         |
| Avatars and animations  | Each visitor's own Oncyber avatar, name tags, idle, walk, run, jump, emotes                                                                                               | `@oncyber/avatar-kit`               | `docs/games/avatar-kit.md`                        |
| First-use keys          | `page.movementHint("walk", playerWalked)` or `"flight"` for altitude controls                                                                                             | `@oncyber/game-runtime/page`        | `docs/games/keys-focus.md`                        |
| Walking                 | The lobby's walk, run, jump and camera. Draw and aim the camera from one pose                                                                                             | `@oncyber/kit-locomotion`           | `docs/games/locomotion.md`                        |
| Parties and matches     | Who came together, a match between them, messages inside a party                                                                                                          | `@oncyber/game-runtime/partyLink`   | `docs/games/party.md`                             |
| Matchmaking             | Gather whoever is in the room for the game or one part of it, count down, start together                                                                                  | `@oncyber/game-runtime/matchmaking` | `docs/games/matchmaking.md`                       |
| Physics                 | Things that fall, roll and stack, the same in every browser; never an engine of your own                                                                                  | `@oncyber/kit-physics`              | `docs/games/physics.md`                           |
| Talking to a character  | Offer a nearby approved character to the page and animate the acting cues it sends back                                                                                   | `@oncyber/game-runtime/townsfolk`   | `docs/games/voice-chat.md`                        |
| Voice and chat          | They already work with no code; optionally place voices, mark voice areas (`setAreas`), join a group (`joinGroup`), show who talks                                        | `@oncyber/game-runtime/voice`       | `docs/games/voice-chat.md`                        |
| Chat lines over avatars | What a visitor writes stands over their avatar as in the lobby: report the name tags of whoever the page says is speaking (`connectSpeech`); the game never sees the text | `@oncyber/game-runtime/speech`      | `docs/games/voice-chat.md`                        |
| Camera and microphone   | A visitor's face, camera or microphone, asked through the page (not yet for a published game)                                                                             | `@oncyber/game-runtime/media`       | `docs/games/media.md`                             |
| Live editing            | Keep state across a live swap                                                                                                                                             | `@oncyber/game-runtime/live`        | `docs/games/live.md`                              |
| Results                 | One result per finished match; the page shows the card and passes it to the party                                                                                         | `@oncyber/game-runtime/results`     | `docs/games/results.md`                           |
| Saved data              | A few values kept per visitor                                                                                                                                             | `@oncyber/game-runtime/saved`       | `docs/games/saved-data.md`                        |
| World design            | Six Luna Luna guides plus web performance, instancing, textures and procedural scenery                                                                                    |                                     | `docs/games/world-design.md`                      |
| The toon look           | Toon materials, ink and bloom in TSL                                                                                                                                      | `@oncyber/kit-look/webgpu`          | `docs/games/look.md`                              |
| An interface of its own | Title, HUD and menus drawn from the game's world, with motion helpers and typefaces                                                                                       | `@oncyber/game-ui/juice`            | `docs/games/interface.md`, `docs/games/ui-kit.md` |
| The world in code       | One function for each thing; `npx oncyber look` draws it from six sides with its numbers                                                                                  |                                     | `docs/games/shapes.md`                            |
| Your own model files    | `.glb` files in `public/models/`, made light at build, loaded through the host                                                                                            | `@oncyber/kit-models`               | `docs/games/models.md`                            |
| How heavy it is         | Bytes and time to a first frame, with budgets                                                                                                                             |                                     | `docs/games/scene-profile.md`                     |
| A worked example        | A painterly flight through a valley, with the code of its parts                                                                                                           |                                     | `docs/games/painterly-flight.md`                  |

Every message kind between a game and the page is one list:
`games/runtime/messages.json`.

## Make it good, not only correct

The checks prove a game works. They do not look at it. Give the world a
look of its own and something to see on arrival, give the interface the
same care (a game that still looks like the starter is not finished), and
give a round a reason to be played twice. Open the check's screenshots
and fix what looks wrong. Every rule and finding code:
`docs/games/good-game.md`.

## Done

`npx oncyber check` exits 0, `npx oncyber publish --site <site>` has printed the game's
link, and you have told your person what nobody has looked at or
played yet. Working on the starter inside the Oncyber repository instead:
`docs/games.md`, "Working on the starter in this repository".
