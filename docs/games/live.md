# Live editing

Change a game's code and see it in the open game page within a second or
two: no rebuild of the site, no deploy, no reload. The game keeps its
state, the visitor keeps their place, and bad code never stays on the
page. It works on two kinds of site, and not on
oncyber.io: the production site never takes drafts
(`liveEditingAllowed` in `frontend/features/games/live/gameLive.ts` is
on only for a development server or a preview deployment). On oncyber.io,
change the code and run `npx oncyber publish` again.

-   **A preview site** (`--site <the preview's URL>`): you push
    drafts with your `oncyber` login; your own open `/games/<id>` page
    swaps each one in through the lifecycle.
-   **Your machine** (`--site local`, a development server): drafts work
    there too, and `/games/<id>?dev=<port>` frames the game's own Vite
    dev server, so Vite's hot reload runs inside the real page.

## The short version

Run the factory through `LiveSession` (`@oncyber/game-runtime/live`) and
call `connectLive(session)` in the host, as the starter does. Live drafts
work on a development server or a preview site (`--site local`, or the
preview's URL), never on oncyber.io: there, publish again. On such a site,
once the game is published there, open `<site>/games/<id>` signed in
as its owner and run `npx oncyber live --once --note "<what changed>"`: each
saved version is swapped into that page without reloading, and the page
shows the note and the changed files to whoever is watching.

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

## On a deployed site: drafts

```sh
npx oncyber publish                 # once: drafts are of a published game
npx oncyber live --once --note "what changed"
```

Then open `https://<the site>/games/<id>`, signed in as the same
account (an agent gives its person this link). Each time you save, the
game's live entry is bundled and sent as your draft with a note and the
list of source files that changed since the last one; the page fetches it
within a second, and the game swaps to it.

The page says what arrived and how it went in two parts, both the
developer's own and seen by nobody else:

-   **A chip** at the bottom right (on a phone,
    under the header at the left) always says which draft runs: "Live:
    waiting for a draft", "Draft 4 arriving", "Draft 4 is live (86 ms)" or
    "Draft 4 was rolled back: the last good one runs".
-   **A card** opens from the chip when a draft lands, with the note,
    "Changed: src/world.js, src/round.js", and the error of a draft that
    did not run. It folds away by itself, after 8 seconds for a draft that
    runs and 20 for one that failed, so nothing stays over the game.
    Pressing the chip opens it again, and then it stays until pressed.

Neither reserves a band of the game (no `data-game-overlay`), so a draft
landing never moves the HUD it may be about, and the game under the card
still takes every press.

The note is `--note`, or else the subject of the last commit when it is
new since the previous draft. Write it for the person watching ("lanterns
fade twice as fast"), not as a commit message. Notes are cut at 280
characters, the file list at 30 files.

The command waits for the page's answer and prints it: the draft runs, or
it was rolled back and why. A draft that threw is named by the place in
your own source, not in the bundle:

```
live: draft 7 was rolled back in the open page; the last good version runs.
TypeError: Cannot read properties of undefined (reading 'position')
    at src/world.js:83:27
    at src/game.js:647:17
```

`--once` sends one draft and exits 0 when it runs, 1 when it was rolled
back and 2 when no page answered in time (`--wait <seconds>`, default 30),
so an agent knows whether its change works in the real page. Without
`--once` the command stays up, sends a draft on every save and prints how
each one went. The page reports each swap back to the site
(`gameLive.report`); the next `pull` carries it.

Drafts are per account: nobody else sees yours, and the game's release is
unchanged until you publish it ([publishing.md](publishing.md)). This works
for a game published with `oncyber publish`, for the account that
published it, and for a game in the repository's catalog
(`pnpm games:live <id> --push --site https://<the site> [--note "..."]`).

Files a game imports with `?url` (models, textures, sounds) are not put
into the draft: a draft names the copy the release already serves, so a
draft stays small. Publish again after adding or changing such a file.

A draft is the live entry and what it imports, as code. A stylesheet
imported the usual way and `index.html` are not in it, so an interface kept
there does not change with a draft. Keep the interface in a module the live
entry imports, with its look imported as text and put in the page by that
module (`import css from "./ui.css?inline"`, as the starter's `src/ui.js`
does): then a draft restyles it too ([interface.md](interface.md)).

### What a game needs

1. A **live entry**: a module whose default export is the game's factory
   (`(context) => PortableGame`). `src/game.js` unless `game.json` says
   `"live": { "entry": "..." }`.
2. A host that runs the factory through `LiveSession` instead of
   `RuntimeSession` (same methods), and listens for drafts:

    ```js
    import * as THREE from "three/webgpu";
    import {
        LiveSession,
        connectLive,
        shareModules,
    } from "@oncyber/game-runtime/live";

    shareModules({ "three/webgpu": THREE }); // one copy for every version
    const session = new LiveSession(createGame, options);
    connectLive(session);
    ```

3. Modules every version must share (three.js: the renderer and the
   scene's materials are made from its classes) are the host's. A draft
   does not carry them: it reads `shareModules`' copies by the name it
   imports them as. The default list is `three`, `three/webgpu`,
   `three/tsl` and `@pixiv/three-vrm`; `"live": { "shared": [...] }` in
   `game.json` replaces it.
4. Values worth keeping across versions (the renderer, a loaded model, a
   tracker) come from `kept(key, make)`: made once for the frame, handed
   to every version after. A version's `dispose()` leaves kept values
   alone and only detaches what it added to them.
5. A `restore(saved, how)` that puts the visitor back. A new version
   starts from nothing but the state the old one saved, so `suspend()`
   returns everything that says where the visitor is (the screen, the
   round, their place), and `restore` rebuilds it when `how.handed` is
   true. After a pause `how.handed` is false: the same instance still
   holds everything, and there is nothing to rebuild. A game that ignores
   a handed state sends its developer back to the start card on every
   draft. See `restore` in `games/lantern-tag/src/game.js`.

### A swap

1. The running version `suspend()`s; what it returns is the state.
2. It is disposed, and the new version is made from the draft's factory.
3. The new version `prepare()`s and `enter()`s with the visit's
   continuity, then gets the state through `suspend()` and
   `restore(state, { handed: true })`.
4. It runs on trial for 20 frames.

If any step of the new version throws, or a frame on trial does, the
version that was running is made again with the same state. A newer draft
waiting replaces an older one. The page hears `live-status`: `applied`,
`failed` or `rolled-back`, with the error.

### Messages

| From | Kind          | Data                                                        |
| ---- | ------------- | ----------------------------------------------------------- |
| page | `live-code`   | `{ version, url }`: a draft's address on the page's site    |
| game | `live-status` | `{ version, state, ms, error?, where? }`: how the swap went |

The note and the changed files never reach the frame: the page keeps
them for its notice. `where` is the place a failed draft threw, as line
and column pairs of the draft's own module (`[83, 27, 647, 17]`, at most
six frames). The frame never sends the stack itself; the page passes the
numbers on, and the command that pushed the draft turns them into files
and lines with the source map it kept.

A draft's address is `/api/games/live/<game>/<token>.js` on the page's own
site, signed for its account and version and good for 15 minutes, so the
frame's policy (`script-src 'self'`) loads it like the release's own files.
The frame accepts no address on any other origin.

### Where it runs

Live editing is on where dev frames are: the development server and
preview deployments (`NEXT_PUBLIC_VERCEL_ENV=preview`), with games preview
on (no `GAMES_PREVIEW=0`). Drafts are kept in Firestore
under `gameLive/<game>/drafts/<account>`. The pieces:
`frontend/features/games/live/`, `frontend/pages/api/_v2/gameLive/`,
`frontend/pages/api/games/live/`, `games/runtime/src/live.ts` and
`scripts/games/live-push.mjs`.

## On your machine: the dev frame

```sh
pnpm games:live <id>
```

Starts the game's Vite dev server on `127.0.0.1`, the site's development
server, and a follower that fast-forwards this checkout to its branch on
origin every few seconds, so commits pushed from anywhere (a cloud agent, a
teammate) reach the open page. It prints the one link to open:
`http://localhost:13000/games/<id>?dev=<port>`. `--no-site` skips the
site (a preview deployment of the branch can frame your dev server too),
`--no-follow` skips the follower.

`?dev=` takes a port, or a loopback address ending in `/`, on the
development server and on previews only. The game reaches the page through
`#oncyber-page=<origin>` on the frame's address, which only a loopback
frame reads (`games/runtime/src/pageOrigin.ts`).
