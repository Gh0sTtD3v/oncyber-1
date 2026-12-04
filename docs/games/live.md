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
oncyber login                                   # once, for that site (ONCYBER_BASE_URL)
pnpm games:live <id> --push --site https://<the site>
```

Then open `https://<the site>/games/<id>?live`, signed in as the same
account. Each time you save, the game's live entry is bundled and sent as
your draft; the page fetches it within a second, and the game swaps to it.
A pill in the corner says which draft runs, or why the last one did not.
`--once` sends one draft and exits (for an agent that pushes after each
change). Drafts are per account: nobody else sees yours, and the game's
release is unchanged until you publish it ([publishing.md](publishing.md)).
This works for a game in the repository's catalog and for a game published
from outside it with `oncyber publish`, for the account that published it.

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
