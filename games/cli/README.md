# oncyber

The `oncyber` command: build a game for Oncyber on your own machine, without
a checkout of the Oncyber repository, and publish it. The package carries
the game SDK (the lifecycle runtime and the avatar, locomotion, models,
physics, look and UI kits), the checks a published game is held to, the
docs, and two starters (a game, and a place with `--experience`).

The site's half of publishing is described in
[docs/games/publishing.md](../../docs/games/publishing.md); this package is
the command's half.

## Static texture variants

Marked imports such as `import rock from "./rock.png?texture=color"`
work with `await models.loadTexture(rock)` from the models kit. Builds
automatically try KTX2, compare every decoded mip with the source and
include the original as fallback. GLBs use material slots. Leave ordinary
UI and canvas imports unchanged. See [models](../../docs/games/models.md)
for roles, local reports, exceptions and rollback.

## Versioned games on a development host

This checkout has [private source and version history](../../docs/games/versions.md).
Use a matching site and the CLI from this checkout. The published npm package
may predate these commands. Use `oncyber push --dry-run` to inspect the source
selection offline. After the first snapshot use `push` for a checked preview,
`sync` to combine concurrent edits in a fresh folder and `promote` to update
the live game. Each agent should work in a separate folder.

## Install

```sh
npx oncyber@latest new my-game --name "My Game"   # or: npm install -g oncyber
```

Publishing uses the portable game contract introduced in oncyber 0.3.0.
Check `npx oncyber --version` inside the game. If npm still has an older
release, use the SDK archive from the Games checks workflow or pack a
checkout as described below. Install the archive in the game with
`npm install -D /path/to/oncyber-0.3.0.tgz` before running the checks.
For a fresh project, run `npm exec --package=/path/to/oncyber-0.3.0.tgz -- oncyber new my-game`
first, then install that same archive inside `my-game`.

A new game names this package as a dev dependency, so inside a game's
folder `npx oncyber` runs the version the game was made with. From a
checkout of the repository, `cd games/cli && npm pack` makes a tarball of
the version there.

It needs Node 22.18 or newer. `oncyber check`, `oncyber publish` and
`oncyber look` also need Playwright with a Chromium, which the package
does not install:

```sh
npm install --save-dev playwright   # `npx playwright install chromium` only if no Chromium is installed
```

(`PW_CHANNEL=chrome` checks in an installed Chrome instead.)

## Gameplay and controls

Run `npx oncyber check --portability` while editing. It scans local
imports and tests an action and JSON restore without opening a browser.
Publishing requires both `uiSeparation` and `gameplay` to pass in the full
check. Run `npx oncyber check` again if an older report lacks either.

For an existing game, keep the page setup in `src/host.js`. Put layout in
`src/ui.html`, styles in `src/ui.css` and control handlers in `src/ui.js`.
The starters import `./ui.html?raw` and `./ui.css?inline` in that module.
Keep inline HTML out of JavaScript. Import `createUi` in the game entry.
Send plain values with calls like `ui.score(points)`. Receive actions
through callbacks. Keep UI and renderer imports out of rule modules.

In `test/gameplay.mjs`, import a rule the game uses and test it with a
declared action. See `npx oncyber docs contract` for a replay example
and `npx oncyber docs interface` for wiring controls.

If you claim `gamepad`, exercise a nonzero action and bind each scenario
action to a standard controller input. Try `npx oncyber check --only devices`.
Both checks run during the full check required for publishing.

## WebGPU

Both starters use `three/webgpu`. For a WebGL game, preview the conversion
with `npx oncyber webgpu --dry-run`, then run `npx oncyber webgpu`.
`publish` and `push` also try supported conversions before building and
keep the originals in `.oncyber/webgpu-*/`. Port custom shaders and GL
calls using `npx oncyber docs contract`. Run `npx oncyber check --only renderer`
to try a fix. Publishing requires a full check that sees WebGPU drawing
to the game canvas. Use `PW_CHANNEL=chrome` if headless Chromium loses the GPU.

## Multiplayer

Run `npx oncyber docs multiplayer` in a project with this SDK. Both starters
pace avatar movement. The guide covers public rooms, party ownership,
late joins, optional server physics and a two-client test plan.

## The loop

Run it as `npx oncyber <command>` in the game's folder. Games are published
to oncyber.io, and a new game says so in its `package.json`
(`"oncyber": { "site": "oncyber" }`), so the commands below need no
`--site`.

```sh
npx oncyber@latest new my-game --name "My Game"   # a working starter game in ./my-game
cd my-game && npm install
npx oncyber docs                 # how a game fits Oncyber; `npx oncyber docs --list`
npx oncyber dev                  # the game alone, on a local port
npx oncyber look src/world.js createLantern   # one thing alone, six views and its numbers, in seconds
npx oncyber check --portability  # scan imports and replay one rule without a browser
npx oncyber check                # builds, then the repository's pnpm games:check
npx oncyber check --only party   # one stage alone, in seconds, to try a fix
npx oncyber login                # opens a link to approve; it works on any device, for a day
npx oncyber publish              # build, check, upload; prints the game's link
npx oncyber live --once --note "faster lanterns"   # drafts into your open ?live page (a development or preview site)
npx oncyber games                # what this account has published
npx oncyber health               # how it starts and runs for real visitors, by device
npx oncyber link my-game sky-run # also at /sky-run, when the name is free
npx oncyber unpublish my-game    # take it down
npx oncyber check --help         # one command's flags, and the docs page behind it
```

A mistake in a command says what is wrong in one line, then how that one
command is written, and suggests the nearest name (`publsh` → `publish`,
`--vido` → `--video`). It exits 2, so a script can tell a mistyped command
from a failed one.

| Command                                                                                                        | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `new <id> [--name "Name"] [--experience] [--site <site>]`                                                      | Writes a starter into `./<id>` that passes `check` as created: a small, complete game (walk a courtyard, catch lanterns, alone or with a party, with a best score kept between visits), or with `--experience` a place to be together (a rooftop at sunset with a model on it, no rounds, scores or results). The id is 3 to 32 lowercase letters, digits or dashes, starting with a letter (the site itself takes 3 to 41, starting with a letter or a digit). `--site` writes the site the game's commands talk to into its `package.json` (oncyber.io when left out).                                                                                                                                                                                                                                                                                                                                                                  |
| `dev [-- <vite arguments>]`                                                                                    | `npm run dev` in the game's folder.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `build`                                                                                                        | `npm run build`: the game to `./dist`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `check --portability`                                                                                          | Scans local imports and UI separation, then replays one rule and a JSON restore. Run alone. It leaves the last full check report unchanged.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `check [--only <stages>] [--no-build] [--video] [--headed]`                                                    | Builds, then runs every stage of the check on `./dist` in a real browser (`--no-build` checks `./dist` as it is). It names each stage as it ends, with the seconds so far, and runs a few stages at a time: about a minute and a half. Findings come last, then the stages that failed and the page with their rules. When the game's own code throws, the check stops there, in seconds, and prints the error with the file and line in your source; nothing after it runs, because every later stage would fail for that one reason. `--only party,keys` runs those stages alone, in seconds, to try a fix; it writes no report, and a publish still needs the whole check. Exits 0 when the game passes. The report is `.oncyber/check.json`, the screenshots are in `.check/`. Prints the scene profile too.                                                                                                                          |
| `look <file> [export] [--args <json>] [--part <name>] [--span <metres>] [--paper dark] [--own-light] [--json]` | Draws one thing the game makes, alone: a sheet of six views with a 1.75 m visitor beside it, a grid, its origin and its front, written to `.oncyber/look/<name>.png`, and the lines of what it measured (size, where it stands, triangles and draw calls against a phone's frame, textures). `faults` are what will draw wrong: the back of one-sided faces, positions that are not numbers. `notes` are facts to weigh: a part that touches nothing, metal with no environment. `<file>` is a module of the game, whose export is called and what it returns drawn, or a model file (`.glb`, `.gltf`, `.vrm`). About two seconds, by the game's own Vite and three. Exits 0 when it drew, 1 with one line when it could not. `oncyber look --help` says what each flag does.                                                                                                                                                             |
| `login [--code [code]] [--wait <s>]`, `logout [--all]`                                                         | Sign in through the site's `/cli-auth` page. `login` prints one link, opens it in a browser where it can, and waits for the person to click Authorize; the link works on any other device (their phone) and for a day. One run waits 100 seconds (300 for a person at a terminal; `--wait <seconds>` for longer, at most an hour), then exits 3: run again, it picks the same link back up. Where no browser of the person's can be opened (a cloud agent, SSH) the first run prints the link and exits, as `--code` does, and the page shows the code first: `--code <code>` finishes with it (on this machine only). A site from before sign-in by link gets the older way: the browser comes back to this terminal. The token is saved to `~/.oncyber/credentials.json` (mode 600), one per site, and is only ever sent to the site it is for. `logout` forgets the login of the site the command talks to; `--all` forgets every one. |
| `publish [--fresh] [--video] [--headed]`                                                                       | Builds, checks, and only when the check passes sends the release to the site: `begin`, each file with its SHA-256, `finish`. Right after a passing `check` with no source changed since, it sends that build without checking again (`--fresh` always rebuilds and checks). Prints the game's link. The game is a draft: at its link and under your "My games", on the homepage only if Oncyber's staff pick it. Repeats the check's warnings.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `live [--once] [--note "..."] [--wait <s>]`                                                                    | Sends the game's source to its open `<site>/games/<id>?live` page (signed in as the owner) as a draft on every save; the page swaps it in without reloading, keeps the visitor where they were, and shows the note and the changed files. Waits for the page's answer (30 seconds, or `--wait`) and prints it: running, or rolled back with the error and the file and line in your source. `--once` sends one draft and exits 0 when it runs, 1 when rolled back, 2 when no page answered. The note defaults to the last commit's subject. The game must be published once on that site. Live drafts work only on a development server or a preview site (`--site local`, or the preview's URL), never on oncyber.io: there, run `publish` again.                                                                                                                                                                                        |
| `games [--json]`                                                                                               | The account's games: id, title, status, release, date, link.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `health [id] [--json]`                                                                                         | How a published game starts and runs for real visitors, by device, with what to fix. Exits 1 while the release on show has something to fix.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `unpublish <id>`                                                                                               | Takes a game down. The id stays the owner's.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `link <id> <slug>`                                                                                             | Gives a published game the address `/<slug>` beside `/games/<id>`, when no page, space or other game has the name. `link <id> --clear` gives it up.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `docs [topic]`, `docs --list`                                                                                  | Prints the guide (`games/llms.txt`), or a page of `docs/games/` by name: `oncyber docs party`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

## A space you already have

The same command changes a space its account owns or edits, as files:
`world spaces` lists them; `world pull <space>` and `world push <space>`
move its artworks and edit its kitbash and info; `world script pull`,
`check` and `push` are its world script, code that runs on top of it for
every visitor. `<space>` is its link, its address or its id. See
`npx oncyber docs spaces`.

## Which site

Commands that talk to a site (`login`, `publish`, `live`, `games`,
`health`, `link`, `unpublish`) use the first of: `--site <beta|oncyber|local|URL>`
on the command, `ONCYBER_BASE_URL`, the game's `package.json`
(`"oncyber": { "site": "oncyber" }`), the site of the last sign-in, then
`https://oncyber.io`. Each says which site it talks to. A message that
tells you to sign in names the command with the same site, so it runs as
written. Every command takes `--site`, so one written out of habit on
`check` or `dev` is not an error; those commands talk to no site and
ignore it.

## Environment

| Variable                | Meaning                                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `ONCYBER_BASE_URL`      | The site, over the game's `package.json` and the last sign-in; `--site` on a command wins over it.                  |
| `ONCYBER_SESSION_TOKEN` | A session token, used in place of a saved login.                                                                    |
| `GAMES_CHECK_TIMEOUT_S` | How long the check waits for the game's report. Default 180; set 600 or more on a machine with no GPU.              |
| `GAMES_CHECK_JOBS`      | How many stages the check runs at once. Default: up to 3, one fewer than the machine's cores. 1 on a small machine. |
| `GAMES_CHECK_VIDEO=1`   | The same as `check --video`: record the bot's run to `.check/bot.webm`.                                             |
| `PW_CHANNEL`            | `chrome` to check in an installed Chrome.                                                                           |

## A game's folder

```
my-game/
  BRIEF.md         what the game is; the check reads it
  game.json        the manifest
  package.json     "oncyber": { "id": "my-game", "site": "oncyber" }: the id it
                   publishes under, and the site its commands talk to
  vite.config.js   export default oncyberGame()
  src/  test/  public/  scenario.json  bot.json
  dist/            the build (ignored)
  .oncyber/        check.json, and maps/: the build's source maps, which
                   are never published (ignored)
  .check/          the check's screenshots and video (ignored)
```

`vite.config.js` is a few lines: `oncyberGame()` from `oncyber/vite` maps
`@oncyber/game-runtime/*`, `@oncyber/avatar-kit`, `@oncyber/kit-locomotion`,
`@oncyber/kit-models`, `@oncyber/kit-physics`, `@oncyber/kit-look`,
`@oncyber/game-ui` and `@oncyber/figure` (the procedural figure) to the
source this package carries (`SDK_PACKAGES` in `vite.mjs`), and builds to
`./dist` with relative URLs. Pass your own Vite settings as its argument.
It also writes the build's source maps beside the build, in
`.oncyber/maps/`, not in it: that is how `check` and `live` name the file
and line in your source when the game throws, while a published game ships
none (`build: { sourcemap: true }` in your settings keeps them in `dist`).

A new game's `package.json` names this package by version
(`"oncyber": "^<version>"`); made from a checkout, it names the checkout
(`"file:..."`) instead.

## What works outside the repository, and what does not

Works: creating, running, building and checking a game; signing in;
publishing; listing and unpublishing. `oncyber publish` uploads the way the
site asks it to:

-   mode `site`: each file to the site itself, with the session token (a
    development server or a self-hosted one);
-   mode `storage`: each file straight to the site's storage bucket,
    through a short-lived address the site signed for that one file, a few
    files at a time. The address is the credential, so the session token
    is not sent there: it only ever goes to the site. The command sends
    exactly the headers the site names, refuses an address that is not
    `https` (plain `http` is taken for this machine only), and tries a file
    once more when the connection fails. The site verifies every file
    before it registers the release. Not yet run against a real bucket:
    see "Not verified" in the contract.

Different from the repository:

-   The check holds the game to the contract as a listed game is held, and
    skips three steps that only mean something in the repository: the
    generated catalog, the saved-data declarations the page reads, and
    `THIRD_PARTY_NOTICES.md`. In place of the second it fails any saved
    key a published game cannot keep (`SAVED_NOT_KEPT`).
-   Licence exceptions are a person's decision about one of Oncyber's own
    games. Every other game has none: each bundled file needs an allowed
    licence.
-   A game of Oncyber's own says so in its `package.json`
    (`"oncyber": { "id": "...", "house": true }`). Its check then lets
    `party` and `game` saved keys pass and reads the game's licence
    exceptions from a `licenses.json` beside `game.json`. The flag changes
    the check and nothing on the site, which keeps a room, shared saves and
    recorded results only for a game published from one of its admins'
    accounts (`docs/games/publishing.md`, "Games of the site's own").
-   A game carries no copy of the lobby's animations: Oncyber's page hands
    them over when the game runs (`docs/games/avatar-kit.md`, "Animations").
    The package's copy (`@oncyber/avatar-kit/motion/*`) is what the check's
    page and `npm run dev` hand over in the site's place.
-   `pnpm games:score` and the lobby recording of the departure check
    (`--lobby`) are repository tools.

Not yet:

-   Upload mode `pinata` (a site that stores releases on IPFS). The contract
    calls that mode provisional and unverified, and lets the command refuse
    it. The command does: it stops with nothing uploaded and says so.
-   For a published game: recorded results and the leaderboard, saved
    data that visitors share (`party` and `game` keys; each visitor's own
    keys are kept, `npx oncyber docs saved-data`), and a card in the lobby
    (the site's side; see the contract).

## Working on the command

```sh
pnpm games:cli:test          # from the repository root
node games/cli/bin/oncyber.mjs --help   # runs from the checkout, no pack needed
node games/cli/test/standin.mjs 4010    # a stand-in site to publish to by hand
node games/cli/test/standin.mjs 4010 storage   # the same, answering with upload mode `storage`
```

`npm pack` runs `scripts/prepack.mjs`, which copies the runtime, the kits,
the check tool (`scripts/games/`), the docs and the starter's template
(`games/lantern-tag/`) into `sdk/`, laid out as in the repository, and
removes the copy afterwards. Nothing is copied by hand, so the package is
whatever the repository is when it is packed. The check tool finds a game
outside the repository through `scripts/games/layout.mjs`.

Publishing the package to npm is a person's step: it needs the `oncyber`
name there and a decision about versions.
