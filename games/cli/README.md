# oncyber

The `oncyber` command: build a game for Oncyber on your own machine, without
a checkout of the Oncyber repository, and publish it. The package carries
the game SDK (the lifecycle runtime and the avatar, locomotion and UI kits),
the checks a published game is held to, the docs, and a starter game.

The site's half of publishing is described in
[docs/games/publishing.md](../../docs/games/publishing.md); this package is
the command's half.

## Install

```sh
npx oncyber@latest new my-game --name "My Game"   # or: npm install -g oncyber
```

A new game names this package as a dev dependency, so inside a game's
folder `npx oncyber` runs the version the game was made with. From a
checkout of the repository, `cd games/cli && npm pack` makes a tarball of
the version there.

It needs Node 22.18 or newer. `oncyber check`, `oncyber publish` and
`oncyber look` also need Playwright with a Chromium, which the package
does not install:

```sh
npm install --save-dev playwright && npx playwright install chromium
```

(`PW_CHANNEL=chrome` checks in an installed Chrome instead.)

## The loop

Run it as `npx oncyber <command>` in the game's folder. During the games
beta, games are published to the beta site, and a new game says so in its
`package.json` (`"oncyber": { "site": "beta" }`), so the commands below
need no `--site`.

```sh
npx oncyber@latest new my-game --name "My Game"   # a working starter game in ./my-game
cd my-game && npm install
npx oncyber docs                 # how a game fits Oncyber; `npx oncyber docs --list`
npx oncyber dev                  # the game alone, on a local port
npx oncyber look src/world.js createLantern   # one thing alone, six views and its numbers, in seconds
npx oncyber check                # builds, then the repository's pnpm games:check
npx oncyber check --only party   # one stage alone, in seconds, to try a fix
npx oncyber login                # opens the browser; --code where none can reach you
npx oncyber publish              # build, check, upload; prints the game's link
npx oncyber live --note "faster lanterns"   # drafts into your open ?live page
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

| Command                                                     | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `new <id> [--name "Name"] [--site <site>]`                  | Writes the starter into `./<id>`: a small, complete game (walk a courtyard, catch lanterns, alone or with a party, with a best score kept between visits) that passes `check` as created. The id is 3 to 32 lowercase letters, digits or dashes. `--site` writes the site the game publishes to into its `package.json` (the beta site when left out).                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `dev [-- <vite arguments>]`                                 | `npm run dev` in the game's folder.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `build`                                                     | `npm run build`: the game to `./dist`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `check [--only <stages>] [--no-build] [--video] [--headed]` | Builds, then runs every stage of the check on `./dist` in a real browser (`--no-build` checks `./dist` as it is). It names each stage as it ends, with the seconds so far, and runs a few stages at a time: about a minute and a half. Findings come last, then the stages that failed and the page with their rules. When the game's own code throws, the check stops there, in seconds, and prints the error with the file and line in your source; nothing after it runs, because every later stage would fail for that one reason. `--only party,keys` runs those stages alone, in seconds, to try a fix; it writes no report, and a publish still needs the whole check. Exits 0 when the game passes. The report is `.oncyber/check.json`, the screenshots are in `.check/`. Prints the scene profile too. |
| `look <file> [export] [--part <name>] [--paper dark]`       | Draws one thing the game makes, alone: a sheet of six views with a 1.75 m visitor beside it, a grid, its origin and its front, written to `.oncyber/look/<name>.png`, and the lines of what it measured (size, where it stands, triangles and draw calls against a phone's frame, textures). `faults` are what will draw wrong: the back of one-sided faces, positions that are not numbers. `notes` are facts to weigh: a part that touches nothing, metal with no environment. `<file>` is a module of the game, whose export is called and what it returns drawn, or a model file (`.glb`, `.gltf`, `.vrm`). About two seconds, by the game's own Vite and three. Exits 0 when it drew, 1 with one line when it could not. `--args`, `--span`, `--own-light`, `--json`: `oncyber look --help`.                |
| `login [--code [code]]`, `logout [--all]`                   | Sign in through the site's `/cli-auth` page. Without a flag it opens a browser and waits on this machine. `--code` prints a link for a person to open anywhere and exits; `--code <code>` finishes with the code they bring back (good for a day, on this machine only). The token is saved to `~/.oncyber/credentials.json` (mode 600), one per site, and is only ever sent to the site it is for. `logout` forgets the login of the site the command talks to; `--all` forgets every one.                                                                                                                                                                                                                                                                                                                      |
| `publish [--fresh] [--video]`                               | Builds, checks, and only when the check passes sends the release to the site: `begin`, each file with its SHA-256, `finish`. Right after a passing `check` with no source changed since, it sends that build without checking again (`--fresh` always rebuilds and checks). Prints the game's link. The game is unlisted. Repeats the check's warnings.                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `live [--once] [--note "..."] [--wait <s>]`                 | Sends the game's source to its open `<site>/games/<id>?live` page (signed in as the owner) as a draft on every save; the page swaps it in without reloading, keeps the visitor where they were, and shows the note and the changed files. Waits for the page's answer (30 seconds, or `--wait`) and prints it: running, or rolled back with the error and the file and line in your source. `--once` sends one draft and exits 0 when it runs, 1 when rolled back, 2 when no page answered. The note defaults to the last commit's subject. The game must be published once.                                                                                                                                                                                                                                     |
| `games [--json]`                                            | The account's games: id, title, status, release, date, link.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `unpublish <id>`                                            | Takes a game down. The id stays the owner's.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `link <id> <slug>`                                          | Gives a published game the address `/<slug>` beside `/games/<id>`, when no page, space or other game has the name. `link <id> --clear` gives it up.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `docs [topic]`, `docs --list`                               | Prints the guide (`games/llms.txt`), or a page of `docs/games/` by name: `oncyber docs party`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

## Which site

Commands that talk to a site (`login`, `publish`, `live`, `games`,
`health`, `link`, `unpublish`) use the first of: `--site <beta|oncyber|local|URL>`
on the command, `ONCYBER_BASE_URL`, the game's `package.json`
(`"oncyber": { "site": "beta" }`), the site of the last sign-in, then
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
  package.json     "oncyber": { "id": "my-game", "site": "beta" }: the id it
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
`@oncyber/game-ui` and `@oncyber/figure` (the procedural figure) to the source this package carries, and builds to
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
-   Licence exceptions (`games/licenses.json` in the repository) are a
    person's decision about one of the repository's games. Outside it there
    are none: every bundled file needs an allowed licence.
-   The avatar kit's lobby motion clips (`@oncyber/avatar-kit/motion/*`) are
    not in the package: they have no recorded licence. Generate clips in
    code, as the starter's `src/motion.js` does.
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
