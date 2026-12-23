# AGENTS.md

Instructions for anyone, human or coding agent, changing this repository.
`CLAUDE.md` points here, so there is one copy to keep current. Where the
project is going: [GOAL.md](GOAL.md).

## What this is

Oncyber is a web app for building and visiting 3D spaces: a shared social
lobby, gallery spaces rendered with WebGPU, and a content host that runs
outside 3D experiences in a sandboxed frame. Visitors bring an identity,
avatar, friends and voice as they travel between spaces.

## Repository map

| Path                            | What it is                                                                                     | Install with                  |
| ------------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------- |
| `frontend/`                     | Next.js 15 app (React 18): pages, API routes, the lobby and the 3D engine                      | root `pnpm install`           |
| `multiplayer/`                  | Colyseus rooms and the shared-world service: presence, chat, voice signaling, TURN credentials | `npm --prefix multiplayer ci` |
| `cloud-functions/functions/`    | Firebase functions: 3D asset and avatar optimization, IPFS uploads                             | its own `npm ci`              |
| `cloud-functions/artist-index/` | Firebase functions: artist search index                                                        | its own `npm ci`              |
| `games/`                        | What games are built with: lifecycle runtime, kits and a starter. No game is kept here         | per package (`npm ci`)        |
| `games/cli/`                    | The `oncyber` command: build, check and publish a game outside this repository                 | `npx oncyber` (npm `oncyber`) |
| `scripts/`                      | Maintenance and content tools (gallery CDN, museum media, world CLI)                           | per script                    |
| `tasks/`                        | Standalone asset tools (VRM resize, texture compression, FBX to VRM animation, camera splines) | per tool                      |
| `docs/`                         | Architecture notes, brand guide, measurements and plans                                        |                               |
| `vendor/`                       | Pinned, patched third-party tarballs the frontend installs (three.js, camera-controls)         |                               |

Only `frontend` is a pnpm workspace member. The other packages keep their own
npm lockfiles because they deploy on their own (Firebase installs with npm;
multiplayer has its own Dockerfile and `multiplayer/infra/`).

### Inside `frontend/`

| Path                              | What it holds                                                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `pages/`                          | Routes. `pages/api/` holds API routes; `pages/api/_v2/` holds RPC procedures (see below)                           |
| `features/`                       | Feature code, one folder per feature: `lobby`, `content-host`, `studio`, `social`, `docs`, `landing-carousel`, ... |
| `components/_3DExhibit-v2/`       | The native 3D engine (three.js `WebGPURenderer`, TSL materials) and the in-space UI                                |
| `components/`, `ui/`              | Shared React components and interface primitives                                                                   |
| `utils/`                          | Shared helpers and service clients (Firebase Admin, Pinata, RPC, security)                                         |
| `dApp/`                           | Wallet connections (Ethereum via ethers, Solana, Tezos) and marketplaces                                           |
| `styles/tokens/`, `styles/brand/` | Design tokens and the landing's brand variables                                                                    |
| `content/docs/`                   | Markdown for the in-app docs at `/docs` (also served as `llms.txt`)                                                |
| `env.ts`                          | Every environment variable the app reads, in one place                                                             |

Path aliases (`@components/*`, `@features/*`, `@utils/*`, `@dapp/*`, `@api/*`
for `pages/api/_v2/*`, `@3/*` for the engine, ...) are in
`frontend/tsconfig.json`; Jest mirrors them in `frontend/jest.config.js`.
Add an alias to both.

## Run it with no services

`pnpm dev:local` starts everything on your machine: Firebase emulators seeded
with a sample space (`local-dev/fixtures/`), the lobby server and the app. The
emulators run on Java 21; when it's missing, the first run downloads a
private copy into `local-dev/.java/`. See [local-dev/README.md](local-dev/README.md).
Use it for anything that doesn't need real uploads, wallets or NFT lookups.
To debug a real space there, copy it in: `pnpm world spaces` lists yours
and `pnpm world import <link>` puts a copy in the local stack
([local-dev/README.md](local-dev/README.md#real-spaces)).

## Set up with your own services

You need Node 22 and pnpm 9.12.2 (`corepack enable` picks it up from
`package.json`).

```sh
pnpm install --frozen-lockfile
cp frontend/.env.example frontend/.env.local   # only if you have none yet
pnpm dev                                        # http://localhost:13000
```

With no keys at all, the landing page and docs run, and the console lists
the missing Firebase settings. Add services as your work needs them; every
key comes from `frontend/.env.local`, nothing falls back to Oncyber's own
accounts.

| To work on                        | Set up                                                                                                                  | Variables                                                                                                   |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Sign-in, profiles, spaces, studio | A Firebase project of your own: Firestore, Realtime Database, Authentication, plus a service account for the API routes | `NEXT_PUBLIC_FIREBASE_*`, `FIREBASE_ADMIN_*`, `SECRET_JWT_KEY` (any long random string)                     |
| The shared lobby                  | Run it locally: `npm --prefix multiplayer ci && npm --prefix multiplayer run lobby:dev`                                 | `NEXT_PUBLIC_LOBBY_REGIONS`, `NEXT_PUBLIC_LOBBY_REGION` (the example already points at it)                  |
| Lobby voice and chat identity     | Same lobby, plus a shared secret                                                                                        | `LOBBY_IDENTITY_SECRET` on both sides                                                                       |
| Uploads                           | A Pinata account                                                                                                        | `PINATA_JWT_KEY` (server-only)                                                                              |
| NFTs from wallets                 | An Alchemy (or other) RPC, a Solana RPC with the DAS API, OpenSea key                                                   | `NEXT_PUBLIC_ETH_MAINNET_RPC`, `NEXT_PUBLIC_ALCHEMY_API_KEY`, `NEXT_PUBLIC_SOLANA_RPC`, `OPENSEA_X_API_KEY` |
| Brand fonts                       | Optional. Without them the site uses open fallbacks                                                                     | `LICENSED_FONTS_URL` (see `docs/fonts.md`)                                                                  |

`frontend/.env.example` lists the rest, grouped and commented. Rules:

-   `NEXT_PUBLIC_*` values ship to every browser. Never put a secret in one.
-   Server-only keys (`FIREBASE_ADMIN_*`, `PINATA_JWT_KEY`, minting signer keys)
    stay unprefixed and out of commits.
-   Use a development Firebase project and test data, never production.

For multiplayer modes, the WebTransport shared world and deployment, see
[multiplayer/README.md](multiplayer/README.md) and
[docs/lobby-world-v2.md](docs/lobby-world-v2.md). For HTTPS (WebXR on a
headset), `pnpm dev:https` uses Next's self-signed certificate.

## Commands

From the repository root:

```sh
pnpm -C frontend test path/to/changed.test.ts   # Jest
pnpm -C frontend check:types                    # type check, fails only on new errors
pnpm -C frontend check:tokens                   # interface colours come from the design tokens
pnpm -C frontend build                          # production build (needs NEXT_PUBLIC_FIREBASE_*)
pnpm -C frontend find:unused                    # files and packages nothing uses (knip)
npm --prefix multiplayer test                   # multiplayer (mocha)
pnpm games:cli:test                             # the oncyber command (games/cli)
pnpm format:all                                 # Prettier
```

### The fast loop

For each change, before you push (about half a minute):

```sh
pnpm check:fast     # design tokens, the tests related to what changed, types
```

`check:types` keeps what it learned between runs, so a repeat takes about
ten seconds instead of a minute (`TYPECHECK_FRESH=1` starts from nothing).
`pnpm -C frontend test:changed` runs only the tests a change can affect;
the whole suite is under a minute and CI runs it on every pull request.

To try a change to worlds in a browser, don't build here: push, let the
preview build, and run the two-minute check against it.

```sh
pnpm worlds:smoke --base https://<the preview's address>
```

Keep the slow things for when they are needed: a production build on your
machine, or a full framed-against-unframed comparison, only for a change to
how the engine or the frame itself loads, and before a merge.

The Next.js build ignores type errors, so run `check:types` separately. The
frontend has a few hundred known type errors; `frontend/scripts/type-baseline.json`
records them and the check fails only when a change adds one. Lower the
baseline with `pnpm -C frontend check:types:update` when you fix some.

CI runs the frontend tests, the type ratchet, the design-token check, the
lobby world tests and the
security regression tests on every pull request (`.github/workflows/`).
Runs on a first pull request from a fork wait until a maintainer approves
them, and so does its Vercel preview; see
[CONTRIBUTING.md](CONTRIBUTING.md#after-you-open-a-pull-request).

## How the code is built

-   **API routes and RPC.** Most server logic is an RPC procedure in
    `pages/api/_v2/<area>/*.ts`, declared with `proc({ schema, auth, handler })`
    from `utils/rpc/server.ts`. `schema` is a Zod schema; `auth: true` rejects
    callers without a valid session. Inside the handler, `this.userId` is the
    signed-in account. Check ownership against it before any write.
-   **Outbound fetches** of user-supplied URLs go through
    `utils/net/publicFetch`, which refuses private and internal addresses at
    connect time. Don't call `fetch` on a user URL directly from the server.
-   **3D engine.** three.js r187 `WebGPURenderer` from `vendor/three/`. Shaders
    are TSL node materials, so the same code runs on WebGPU and on the WebGL2
    fallback (`?renderer=webgl`). Spaces keep the r153 light scale through
    `three/compat.js`. See [docs/webgpu-porting-guide.md](docs/webgpu-porting-guide.md).
-   **State machines.** Where a feature moves through a fixed set of states,
    the transitions live in one pure file beside it. See
    [docs/state-machines.md](docs/state-machines.md) and add a row when you
    extract one.
-   **Content host.** Outside experiences run in a sandboxed frame and talk to
    the page through the message bridge in `features/content-host/`. See
    [docs/content-host.md](docs/content-host.md).
-   **Framed worlds.** With `NEXT_PUBLIC_WORLD_ORIGIN` set, a space's page
    on the site frames the same address on the world host, and the world
    speaks the games contract to it (`features/worlds/`). Unset, worlds run
    in the page. The plan and its slices:
    [docs/plans/framed-worlds.md](docs/plans/framed-worlds.md).
-   **World scripts.** Scripts on top of a native space, written by the
    AI sidebar or pushed from a file (`npx oncyber world script push`)
    (`features/world-scripts/`). In a framed world they run in the world's
    own frame and place their things by writing to the scene; unframed,
    they run in an opaque sandboxed frame and change the scene only
    through checked messages. On unless
    `NEXT_PUBLIC_WORLD_SCRIPTS=0`. See [docs/world-scripts.md](docs/world-scripts.md).
-   **Wallets.** `dApp/connect.tsx` returns a connection per chain. An Ethereum
    connection carries an ethers provider (`getEthersProvider(connection)`);
    sign and send through it.
-   **UI.** Build every interface on the design system; see
    [Interface](#interface) below.

TypeScript is not strict (`strict: false`), and JavaScript and TypeScript
files sit side by side. New files should be TypeScript.

## Interface

Every interface change is built on Oncyber's design system. This is a rule,
not a preference, and it applies to coding agents as much as to people:
don't invent a look, and don't bring one from another product.

-   **Take values from the tokens.** Colours, type, radii, spacing, motion and
    focus rings come from `frontend/styles/tokens/`
    ([docs/brand/tokens.md](docs/brand/tokens.md); browse them at
    `/dev/tokens`). Don't write a hex colour, a font stack or a duration in
    place.
-   **Use the shared primitives before writing a control.** Buttons are
    `ActionButton` and the action styles in `frontend/styles/brand/`; panels
    and controls over 3D use the lobby set; the Studio uses its own. Pick the
    set for the surface you are on (the table in `tokens.md`).
-   **Follow the brand guide** for layout, wording and tone:
    [docs/brand/README.md](docs/brand/README.md).
-   **Style every state a visitor can reach,** including open menus and
    lists: no native `<select>` popups or unstyled browser controls in the
    interface. Menus follow the brand guide's menu rows (a check on the
    current choice, arrow keys, Escape, focus return).
-   **A game's own interface is the one exception, on purpose.** Inside a
    game's frame, the title, menus, HUD and round-over screen are drawn
    from that game's world: its own palette, typeface, icon and motion,
    like no other game's ([docs/games/interface.md](docs/games/interface.md)).
    The page around the game stays on the design system and stays plain,
    so the game is the thing with a look. The UI kit (`games/kits/ui/`)
    gives a game motion helpers and a shelf of typefaces; its copy of
    Oncyber's plain look is for a tool, not for a game's screens.
-   **If the system lacks what you need, add it to the system.** Put the new
    value or primitive in the tokens, then use it. Don't work around it in
    the feature.

`pnpm -C frontend check:tokens` enforces the first point: it fails when a
file under `features/`, `components/`, `ui/` or `pages/` gains a colour
written in place (a new file may have none). Older files are recorded in
`scripts/ui-token-baseline.json`; lower it with `check:tokens:update` when
you move one onto the tokens. A line that truly needs its own colour (a 3D
material, a partner's mark) says why in a comment: `tokens-ok: <why>`. A
file that is nothing but such colours (paint for a 3D scene) says so once,
where it opens: `tokens-ok-file: <why>`.

## Making a change

1. Branch off `main`; land through a pull request. Keep branches short-lived.
2. Keep the change focused and add or update tests beside the code
   (`thing.ts` and `thing.test.ts`).
3. Run the checks for what you touched. For rendering or interaction changes,
   also try it in a browser and say which one.
4. Before opening the pull request, share a test link (the Vercel preview, or
   steps to run it locally) so a reviewer can try it.
5. Fill in `.github/pull_request_template.md`: what changed, how you checked
   it, any setup or data migration it needs.

### Corrections

A correction from a person is not done until it exists as a docs line, an
SDK helper and a check. Fixing the one game they were looking at is the
start: write the rule where the next agent will read it (for games,
[docs/games/good-game.md](docs/games/good-game.md)), put the right behaviour
in a helper so it is the easy path (`games/runtime/src/`, or a kit in
`games/kits/`), and add a check
that fails without it (`pnpm games:check`). Then prove the check on the game
that was corrected.

### Building a game

Start from [games/llms.txt](games/llms.txt): what a game must do, what is
optional (lobby arrival, avatars, animations, walking, parties, voice,
results, saved data), how it gets an interface of its own, and the SDK
helper for each. Then the rules page above and the brief.

A game is not added to this repository. Make it in a folder of its own
(`npx oncyber new <id>`), where done is `npx oncyber check` passing, and
ship it with `npx oncyber publish`: it is then a draft under its owner's
"My games" until it is listed ([docs/games/publishing.md](docs/games/publishing.md)).
The repository keeps one starter, `games/lantern-tag`, which the site does
not serve; `pnpm games:new <id>` and `pnpm games:check <id>` work on a copy
of it in a checkout, for changes to the SDK itself, and builds are
git-ignored. When the SDK gains or changes a helper, update `games/llms.txt` in
the same change; `pnpm games:test` fails when it names something that isn't
there.

Keep games built against the portable SDK 0.3.0 contract working. Add new
checks as warnings or require them only for features a game opts into.
Preserve existing SDK calls, project layouts, and publish payloads. Test
extensions alongside the fixed cases in `games/cli/test/fixtures/portable-v1.json`
and see [publishing compatibility](docs/games/publishing.md#compatibility).

Formatting is Prettier: four spaces, 80 columns. Format the files you change,
not the whole repository.

Don't commit environment files, build output (`.next*`, `lib/`, `build/`),
network captures or exported archives. `vendor/` tarballs and the decoder
files in `frontend/public/` are inputs, not caches.

## Naming

The product is Oncyber. Don't add other product or SDK names to code, docs
or the interface. The one exception is the content-host code that can serve
awe.box experiences, which names that domain.

## Security

Report suspected vulnerabilities or exposed credentials privately to the
maintainers, not in a public issue. Don't paste credentials, account data
or private logs into issues or pull requests.
