# Live editing

Change a game's code and see it in the open game page within a second or
two: no rebuild of the site, no deploy, no reload. The game keeps its
state, the visitor keeps their place, and bad code never stays on the
page. It works on two kinds of site:

-   **A deployed site** (a preview, where live editing is on): you push
    drafts with your `oncyber` login; your own open `/games/<id>?live` page
    swaps each one in through the lifecycle.
-   **Your machine**: `/games/<id>?dev=<port>` frames the game's own Vite
    dev server, so Vite's hot reload runs inside the real page.

## On a deployed site: drafts

```sh
oncyber publish --site beta                 # once: drafts are of a published game
oncyber live --site beta --note "what changed"
```

Then open `https://<the site>/games/<id>?live`, signed in as the same
account (an agent gives its person this link). Each time you save, the
game's live entry is bundled and sent as your draft with a note and the
list of source files that changed since the last one; the page fetches it
within a second, and the game swaps to it. A notice at the top of the page
says what arrived and how it went: "Draft 4 arriving", then "Draft 4 is
live (86 ms)" with the note and "Changed: src/world.js, src/round.js", or
"Draft 4 was rolled back: the last good one runs" with the error. A
running draft's notice folds into a small pill after eight seconds; a
rolled-back one stays open.

The note is `--note`, or else the subject of the last commit when it is
new since the previous draft. Write it for the person watching ("lanterns
fade twice as fast"), not as a commit message. Notes are cut at 280
characters, the file list at 30 files.

The command waits for the page's answer and prints it: the draft runs, or
it was rolled back and why. `--once` sends one draft and exits 0 when it
runs, 1 when it was rolled back and 2 when no page answered in time
(`--wait <seconds>`, default 20), so an agent knows whether its change
works in the real page. The page reports each swap back to the site
(`gameLive.report`); the next `pull` carries it.

Drafts are per account: nobody else sees yours, and the game's release is
unchanged until you publish it ([publishing.md](publishing.md)). This works
for a game published with `oncyber publish`, for the account that
published it, and for a game in the repository's catalog
(`pnpm games:live <id> --push --site https://<the site> [--note "..."]`).

Files a game imports with `?url` (models, textures, sounds) are not put
into the draft: a draft names the copy the release already serves, so a
draft stays small. Publish again after adding or changing such a file.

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

### A swap

1. The running version `suspend()`s; what it returns is the state.
2. It is disposed, and the new version is made from the draft's factory.
3. The new version `prepare()`s and `enter()`s with the visit's
   continuity, then gets the state through `suspend()` and `restore()`.
4. It runs on trial for 20 frames.

If any step of the new version throws, or a frame on trial does, the
version that was running is made again with the same state. A newer draft
waiting replaces an older one. The page hears `live-status`: `applied`,
`failed` or `rolled-back`, with the error.

### Messages

| From | Kind          | Data                                                     |
| ---- | ------------- | -------------------------------------------------------- |
| page | `live-code`   | `{ version, url }`: a draft's address on the page's site |
| game | `live-status` | `{ version, state, ms, error? }`: how the swap went      |

The note and the changed files never reach the frame: the page keeps
them for its notice.

A draft's address is `/api/games/live/<game>/<token>.js` on the page's own
site, signed for its account and version and good for 15 minutes, so the
frame's policy (`script-src 'self'`) loads it like the release's own files.
The frame accepts no address on any other origin.

### Where it runs

Live editing is on where dev frames are: the development server and
preview deployments (`NEXT_PUBLIC_VERCEL_ENV=preview`), with games preview
on (`GAMES_PREVIEW=1` outside development). Drafts are kept in Firestore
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
