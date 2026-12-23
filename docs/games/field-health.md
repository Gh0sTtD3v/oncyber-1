# Games: field health and the kill switch

A game passes its check on one machine. This is how we learn that it breaks
on someone else's, and how we stop it while it's fixed.

## Reading it back (coding agents: do this after publishing)

A game that passed its check on your machine has only been seen on your
machine. Once people have played it:

```sh
oncyber health my-game        # or, in the game's folder, oncyber health
oncyber health my-game --json # the same, as data
```

It prints, for the release visitors get now and the ones before it, the
visits by device, and for each kind of device the time to the first frame
and the frame times, with what broke. Then what those numbers ask for, as
findings in the form the check's are:

| Code                     | Means                                                                               |
| ------------------------ | ----------------------------------------------------------------------------------- |
| `FIELD_FIRST_FRAME_SLOW` | The slowest visits on a device wait over 5 s for a first frame (the check's budget) |
| `FIELD_FRAMES_SLOW`      | A usual frame on a device takes over 33.4 ms: under 30 frames a second              |
| `FIELD_FRAMES_HITCH`     | Usual frames are fine, the slow ones take over 50 ms: something runs in bursts      |
| `FIELD_LOAD_FAILED`      | More than 2% of visits never reached a first frame                                  |
| `FIELD_ERROR`            | An error or a failed lifecycle stage, with how often and where                      |
| `FIELD_FEW_VISITS`       | Under 20 visits: the numbers are a hint                                             |
| `FIELD_NO_VISITS`        | Nothing reported yet                                                                |

Each device is judged on its own, because a game that runs well on a
desktop and badly on a phone looks fine on average. The command exits 1
when the release on show has something to fix, as a failed check does.
Fix what it names, publish again, and read it again: the new release is
reported apart from the old.

Only the account that published a game (or a site admin) can read its
field health. The numbers come from the last seven days of real visits;
frame times are a sample of them (one visit in five).

### Dev multiplayer reports

In PostHog open **Game health · Dev multiplayer** and export **Multiplayer
by release · CLI export** as CSV. In this checkout run

```sh
node games/cli/bin/oncyber.mjs health my-game --from report.csv --json
```

An agent can also pass a JSON array of table rows or the query's
`{columns, results}` JSON. The command runs offline, filters by game and
checks all included releases. The export covers the past seven days, up to
500 releases. It cannot tell which one is live. It exits 1 for a finding or
an invalid or missing sample. The regular signed-in command is unchanged.
Keep private query keys out of previews.

-   `FIELD_MP_DELIVERY` needs 20 measured windows and 1,000 active intervals.
    More than 5% arrived over 150 ms later than their server spacing implied.
    Compare builds for similar rooms and devices. Check slow frames before
    changing movement prediction.
-   `FIELD_MP_DROPS` needs at least 20 sampled windows. Five or more and at
    least 20% contained a retry. Reproduce a reconnect mid-round with two
    clients and check both the current state and the returning avatar.

These are initial investigation thresholds. A window can come from the
same visit as another. Reproduce a finding, add a regression check, then
compare the next release under similar conditions. Only turn a fix into
a shared SDK rule once the evidence generalizes to another game.

## Rules for a game (coding agents: do these)

1. Call `reportHealth()` from `@oncyber/game-runtime/health` **once, as
   the first thing the game's frame does**, before it loads or builds
   anything. A game on the contract passes nothing and reports as
   `oncyber:game:health`; only a build that still speaks its own prefix
   passes its id (`reportHealth({ game: "garden" })`).
2. Run each lifecycle stage through it, so a stage that fails is named:

    ```js
    import { reportHealth } from "@oncyber/game-runtime/health";
    const health = reportHealth();

    await health.stage("prepare", () => session.prepare());
    await health.stage("enter", () => session.enter(continuity));
    // where the host catches a failed tick:
    onError: (error) => health.stageFailed("update", error);
    ```

    The starter does this in `games/lantern-tag/src/host.js`.

3. Don't catch an error just to hide it. An uncaught error is how a broken
   game shows up; a swallowed one leaves a frozen game that looks healthy.
4. Don't put anything a visitor typed, made or saved in an error message.
   The message is sent as written (cut to 200 characters). `"save is
corrupt"` is fine; the save itself is not.
5. Don't measure and send your own timings. The frame has no network
   access for analytics, and the page already has the numbers below.
6. `pnpm games:check <id>` fails with `HEALTH_ERROR_NOT_RECORDED` when
   rule 1 is missing. A game with its own page that reports nothing says
   so in `game.json` (`"health": "none"`; no game does today).

Alias `@oncyber/game-runtime/health` to `games/runtime/src/health.ts` in
the game's Vite config, as Ace and the garden do.

## What is collected, and why

One PostHog event, `game health`, per fact. Every event carries the game
id, the release id (`release.json`), the device type (`phone`, `tablet`,
`headset` or `desktop`) and a `kind`:

| `kind`         | Fields                                                                                   | Why                                                            |
| -------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `first-frame`  | `ms`: the game's own `first-frame` loading signal                                        | How long visitors wait, per release and device. One per visit. |
| `frames`       | `medianMs`, `p95Ms`, `frames` for 20 s of play                                           | Whether a release got slower, and on which devices.            |
| `error`        | `message`, `where` (`file.js:line`), `afterReady`                                        | A game that throws for visitors but not in its check.          |
| `stage-failed` | `stage`, `message`, `where`                                                              | Which lifecycle stage broke: `prepare`, `enter`, `update`, ... |
| `load-failed`  | `reason`: `error` (the game said so) or `timeout`                                        | Visitors who never saw the game (the page waits two minutes).  |
| `multiplayer`  | Room kind, occupancy band, intervals, late count, timing variation, drops and recoveries | Sampled shared play on dev                                     |

How it is collected:

-   The page cannot see into the sandboxed frame, so the frame measures
    (`games/runtime/src/health.ts`): `error` and `unhandledrejection`
    listeners, the stages above, and its own animation-frame clock,
    summarised every 20 s while the tab is visible. It posts `health`
    messages to the page (`oncyber:game:health`, or `<id>:health` from a
    build that still speaks its own prefix). It sends nothing over the
    network: the game's network declaration ([trust.md](trust.md)) needs no
    host for it, and the check's network stage would fail on one.
-   The page (`frontend/features/games/health/gameHealth.ts`, one hook in
    `GamePage`) treats those messages as outside input: known kinds only,
    numbers range-checked, strings cut to size, and nothing else in the
    message is forwarded. The time to the first frame is not measured a
    second time: it is the `ms` of the game's `first-frame` loading signal
    ([loading-and-pausing.md](loading-and-pausing.md)), read by the page's
    one reader of it (`readGameLoadingMessage`). A build that only says
    `ready` has no first-frame time. The page adds the release and device.
-   Limits per visit: ten failures (each distinct one once), thirty frame
    windows (ten minutes). Frame times are sent for one visit in five
    (`FRAME_SAMPLE_RATE`); failures and the first frame for every visit.
    Frame windows that began before the first frame are dropped.

On the dev preview, `NEXT_PUBLIC_GAME_HEALTH_KEY` enables game health
only. Private game-version reviews are excluded. The page sends the release, device, host build and a random visit ID.
It omits exception text and locations, disables person profiles and
geolocation, and sends no peer IDs or coordinates. The page samples 5% of
visits for multiplayer after the game is ready, using existing room updates
for up to twenty 30-second windows per room. A local development server
samples all visits in memory. Solo play starts no multiplayer windows.

Timing compares adjacent changed poses of at most 32 nearby peers.
The p95 is the 95th percentile of absolute spacing differences rounded
to 5 ms. The late percentage weights each active interval equally. Idle
gaps over 500 ms on the server or 2 s locally are excluded. Scheduling and
render stalls affect delivery. This cannot measure ping, packet loss or
whether avatars face the right way. Hidden tabs and exits discard partial
windows. Failed uploads and early departures can undercount drops.

What is never sent: account ids, names, wallet addresses, avatars, saved
values, chat, room or party ids, input, or URLs beyond a file name. The
standard analytics events go through `amplitude_logAnalyticsEvent`, the same path as load
timings, so PostHog attaches what it attaches to every event of the app
(its own visitor id and screen size). With neither public ingest setting active, no game health data goes to PostHog.

## Reading it

`/dev/games` shows field health under each game, per release: visits by
device, first frame (median, p95), frame time, and the failures, most
frequent first.

-   With `POSTHOG_PERSONAL_API_KEY` and `POSTHOG_PROJECT_ID` in
    `frontend/.env.local` (optionally `POSTHOG_API_HOST`), it shows real
    visits from the last seven days. The key is a personal, read-only
    PostHog key; it stays on your machine and is never `NEXT_PUBLIC_`.
-   Without them it shows the visits made on your development server since
    it started, so you can see a game's reports while you work on it.

## The kill switch

`GAMES_DISABLED` is a server-side list, separated by commas or spaces:

```sh
GAMES_DISABLED="ace, garden@27010df3470c88a0"
```

-   `ace` pauses every release of Ace.
-   `garden@<release id>` pauses that release only. Publishing a fixed
    release brings the game back without touching the variable.

`/games/<id>` reads it on every request. A paused game's frame is never
mounted, so none of its files are requested; the visitor sees "This game
is paused" and a link back to the lobby, and a lobby trip to it ends with
that reason. The paused state is one of the page's overlays
(`data-game-overlay="paused"`). The lobby's hidden preparation of a game
([loading-and-pausing.md](loading-and-pausing.md)) asks the same question
first (`/api/games/paused?game=<id>`) and loads nothing for a paused game,
or when it can't get an answer. `/dev/games` shows what is paused.

The switch lives in `frontend/features/games/health/gameDisabled.ts`
(`gamePause.ts` is the page menu's pause of a running game, a different
thing).

A game loaded from a hosted release ([releases.md](releases.md)) is
stopped the same way: the release id is the one the game's pointer names,
the site decides before anything loads, and the lobby's preparation gets
the same answer. Health events from such a visit carry that id.

To stop a game for certain, pause its id: for the committed build a
release-level pause needs the page to read `release.json`, and if that
fails the game plays. Changing
the variable on the hosting provider takes effect when the deployment
picks up new environment values (on Vercel, a redeploy).

## The check

`pnpm games:check <id>` runs a field-health stage
(`scripts/games/health-stage.mjs`) and writes its result to `check.json`
under `health`:

-   **A game that throws after ready is recorded.** The check asks the
    running game for an uncaught error (`health-probe`, honoured only
    on a page opened with `?check`, asked in the prefix the game greeted
    in) and waits for the report to reach the page. Missing: `HEALTH_ERROR_NOT_RECORDED`.
-   **A disabled game does not load.** The page's decision
    (`gameDisabled.ts`) is run for this game and this build's release id: it
    must pause by id and by release, and play when something else is
    listed. Wrong: `PAUSE_NOT_HONOURED`.

The page's side has Jest tests beside it (`gameHealth.test.ts`,
`gameDisabled.test.ts`, `GameKillSwitchGate.test.tsx`); the frame's side has
`games/runtime/test/health.test.mjs` (`pnpm games:test`).
