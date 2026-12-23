# %NAME%

A game for Oncyber, created with `npx oncyber new %ID%`. As created it is
the starter game: a night-time courtyard where lanterns light up and you
walk to one to catch it before it fades, with your best round kept between
visits. It passes `npx oncyber check` as it is; make it yours from there.

```sh
npm install
npm install --save-dev playwright   # the check's browser (`npx playwright install chromium` only if none is installed)
npx oncyber dev        # the game alone: add ?arrive, ?party=3 or ?round=20 to the address
npx oncyber look src/world.js createLantern   # one thing alone: six views and its numbers, in seconds
npm test               # the rules and the party's match, without a browser
npx oncyber check      # every check a published game is held to; done is this exiting 0
npx oncyber check --portability  # scan imports and replay one rule without a browser
npx oncyber check --only party   # one stage again after a fix, in seconds
npx oncyber login      # once (add --code where no browser can reach you)
npx oncyber publish    # build, check, upload; prints the game's link
npx oncyber live --once --note "what changed"   # live drafts into your open ?live page (a development or preview site)
```

Keep `createUi` in `src/game.js`. Call methods like `ui.screen(next)` as
statements and handle button actions through callbacks. The game owns the
screen and score. `src/ui.js` imports `./ui.html?raw` and `./ui.css?inline`
so live drafts can replace both. Keep inline HTML out of JavaScript.
Clone a template in `ui.html` for each new row.

Publishing requires `uiSeparation` and `gameplay` to pass. Keep rule
modules free of UI and renderer imports. Update `test/gameplay.mjs` with
your rules. The check exercises one declared action without the browser
and compares the next step after JSON restore.
If you claim gamepad support, play the scenario through the controller.
See `npx oncyber docs contract` and `npx oncyber docs devices`.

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

Read first: `npx oncyber docs` (how a game fits Oncyber, what is required,
the helper for each thing), then `npx oncyber docs good-game` (the rules and
what each finding means), `npx oncyber docs interface` (giving the game an
interface of its own) and `npx oncyber docs shapes` (shaping the world in
code, and looking at each thing as you do). `npx oncyber docs --list` names
every page.

Read `npx oncyber docs multiplayer` for guest movement, party authority,
recovering a match and the cases that need server physics. Test a late
join and a disconnect from two independent clients.

## Where to change things

| File            | What                                                                     |
| --------------- | ------------------------------------------------------------------------ |
| `BRIEF.md`      | What the game is. Rewrite it first; the check reads it.                  |
| `game.json`     | The manifest: name, listing, devices, input, party, saved keys, credits. |
| `src/world.js`  | The world: everything a visitor sees, one function for each thing.       |
| `src/ui.html`   | The title, menus, HUD and reusable templates for options and rows.       |
| `src/ui.css`    | The colours, type and motion that give your game its own look.           |
| `src/ui.js`     | The interface's parts and motion: title, menu, HUD, round over.          |
| `src/round.js`  | The rules of a round. Pure, tested.                                      |
| `src/match.js`  | Who runs a round in a party, joining, dropping, taking it over.          |
| `src/game.js`   | The lifecycle game: screens, walking, drawing, leaving.                  |
| `src/host.js`   | The browser host: the page bridge and every runtime helper.              |
| `src/motion.js` | The avatars' idle, walk, run and jump, generated in code.                |
| `src/sound.js`  | Every sound, synthesised.                                                |
| `scenario.json` | The lifecycle scenario the check plays.                                  |
| `bot.json`      | The bot that plays a whole round through declared input.                 |

The build goes to `dist/`, the check's report to `.oncyber/check.json`, its
screenshots to `.check/` and a look's sheet to `.oncyber/look/`. Look at the
pictures: a stage can pass with something drawn wrongly.

The id the game is published under is `oncyber.id` in `package.json`, and
the site it is published to is `oncyber.site`.
