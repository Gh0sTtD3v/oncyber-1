# %NAME%

An experience for Oncyber, created with `npx oncyber new %ID% --experience`.
As created it is the starter experience: a rooftop at sunset with a
sculpture in the middle, where friends come up together as their avatars,
walk around and watch the golden hour run down. There are no rounds, scores
or results. It passes `npx oncyber check` as it is; make it yours from there.

```sh
npm install
npm install --save-dev playwright   # the check's browser (`npx playwright install chromium` only if none is installed)
npx oncyber dev        # the place alone: add ?arrive or ?party=3 to the address
npx oncyber look src/world.js createWorld   # one thing alone: six views and its numbers, in seconds
npx oncyber check      # every check a published experience is held to; done is this exiting 0
npx oncyber check --portability  # scan imports and replay a movement rule without a browser
npx oncyber check --only party   # one stage again after a fix, in seconds
npx oncyber login      # once (add --code where no browser can reach you)
npx oncyber publish    # build, check, upload; prints the link
npx oncyber live --once --note "what changed"   # live drafts into your open ?live page (a development or preview site)
```

Keep the camera choice in `src/game.js`. The button calls the same action
as a controller. Pass values to `ui.screen(next)` and other methods as
statements. `src/ui.js` imports `./ui.html?raw` and `./ui.css?inline`
so live drafts can replace both. Keep inline HTML out of JavaScript.

Publishing requires `uiSeparation` and `gameplay` to pass. Keep
`src/rules.js` free of UI and renderer imports.
The starter's `test/gameplay.mjs` walks into the sculpture and checks
that sliding along it still works after a JSON save. Update the test
when you change the rules. If you claim gamepad support, the scenario
must play through the controller. See `npx oncyber docs contract`.

Keep the WebGPU renderer in `src/renderer.js`. Write custom effects in TSL.
When bringing in WebGL code, use `npx oncyber webgpu --dry-run` to review
the conversion and `npx oncyber check --only renderer` to test the result.
Publishing requires a full check with WebGPU drawing to the canvas.

Live drafts work on a development server or a preview site (`--site local`,
or the preview's URL), not on oncyber.io: there, change the code and run
`npx oncyber publish` again.

The commands talk to the site `package.json` names (`"oncyber": { "site":
"oncyber" }`, oncyber.io), so none of them needs `--site`. `--site <url|oncyber|local>` on a command talks
to another one, and each site keeps its own login.

Read first: `npx oncyber docs` (how an experience fits Oncyber and the
helper for each thing; its section "An experience, not a game" is this
starter), then `npx oncyber docs models` (your own .glb files),
`npx oncyber docs interface` and `npx oncyber docs good-game`.

For multiplayer changes, read `npx oncyber docs multiplayer`. Keep the
starter's pose sender. Test with two independent visits before claiming
that a shared action works. The party check simulates membership.

## Exploring

Walk with WASD or the left stick and drag or use the right stick to look.
Press Space, Jump or A twice before landing to flip. Press Q, click the
right stick or choose **Switch camera** in More for a first-person view.
Standalone builds offer a **View** button. Switch back to watch your avatar.

## How it works

-   Everyone at its link is in one place (`"format": "world"` with
    `party.shared` in `game.json`) and sees the others as their avatars,
    whether they came with a party or alone: the page carries each
    visitor's pose to the others. You write no networking for that. Only
    poses travel between visitors who are not one party; the `net` relay
    and the match channel exist only in a party's room.
-   A published experience has no card in the lobby yet. Friends reach it
    by its link (and from the homepage, if Oncyber's staff pick it), so
    send them the link.
-   What everyone should see the same, like the sun here, is worked out
    from the wall clock (`Date.now()`), so nothing is sent.
-   Models: put `.glb` files in `public/models/`, list them in `game.json`
    (`runtime.assets`, a credit), load them with `services.asset()` and the
    models kit. `oncyber build` makes their textures KTX2 and their meshes
    small.

## Where to change things

| File            | What                                                                 |
| --------------- | -------------------------------------------------------------------- |
| `BRIEF.md`      | What the place is. Rewrite it first; the check reads it.             |
| `game.json`     | The manifest: name, listing, devices, input, party, assets, credits. |
| `src/world.js`  | The place: everything a visitor sees, one function for each thing.   |
| `src/ui.html`   | The title card, HUD, camera button and sign.                         |
| `src/ui.css`    | The colours, type and motion that give your place its own look.      |
| `src/ui.js`     | The interface: the title card and the sign on the roof.              |
| `src/game.js`   | The lifecycle: arrival, walking, avatars, the sun, leaving.          |
| `src/rules.js`  | Movement and collisions on the roof, tested without a browser.       |
| `src/host.js`   | The browser host: the page bridge and every runtime helper.          |
| `src/motion.js` | Fallback clips for hosts without the lobby's animations.             |
| `src/sound.js`  | Every sound, synthesised.                                            |
| `public/models` | Your model files, made light at build.                               |
| `scenario.json` | The lifecycle scenario the check plays.                              |
| `bot.json`      | The bot that walks around through declared input.                    |

The build goes to `dist/`, the check's report to `.oncyber/check.json`, its
screenshots to `.check/` and a look's sheet to `.oncyber/look/`. Look at the
pictures: a stage can pass with something drawn wrongly.

The id it is published under is `oncyber.id` in `package.json`, and the
site it is published to is `oncyber.site`.
