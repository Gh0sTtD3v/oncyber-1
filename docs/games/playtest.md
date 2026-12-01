# The play tester

The other stages of the check ask a game questions through the SDK. The
play tester asks none: it opens the build in a real browser, on a phone
screen and a desktop screen, plays it like a visitor, and flags what a
visitor would notice. It needs nothing from the game, so it works on any
engine's web build, plain canvas or WebGL or WebGPU, inside or outside the
games SDK.

It is a stage of `pnpm games:check <id>` (and `oncyber check`), so it also
runs before every publish. It can run on its own too:

```sh
pnpm games:playtest <id>                 # a game in this repository
pnpm games:playtest --dir path/to/build  # any folder with an index.html
pnpm games:playtest --url http://...     # a game already served
oncyber playtest                         # a game in a folder of its own
```

It writes `.check/playtest/report.html` (open it in a browser: findings,
numbers and every screenshot) and `report.json` beside it, and prints:

```
play test: passed · 0 blocking, 3 warning(s)
  desktop: 58.9 fps, slowest 5 % 18.2 ms · 412 frames looked at · 4 shots
  phone: 41.0 fps, slowest 5 % 30.4 ms · 377 frames looked at · 4 shots
  warning TEXT_SMALL (phone): "A night-time courtyard" is 10 px; 12 px is the smallest readable here
  warning TAP_SMALL (phone): "Lobby" is 74 x 40 px; 44 px is the smallest target here
```

## What it looks for

| Code                 | Blocks | What it means                                                                                    |
| -------------------- | ------ | ------------------------------------------------------------------------------------------------ |
| `NO_FRAMES`          | yes    | The page never drew                                                                              |
| `BLANK_SCREEN`       | yes    | Every frame on screen was one flat colour                                                        |
| `FREEZE`             | yes    | Nothing drawn for over a second (three without a GPU)                                            |
| `REFERENCE_MISMATCH` | yes    | A named moment no longer looks like its reference picture                                        |
| `FLICKER`            | no     | Single frames unlike the frames on both sides (z-fighting, a light toggling, a half-ready frame) |
| `HITCH`              | no     | Three or more frames over 100 ms                                                                 |
| `SLOW_FRAMES`        | no     | The slowest 5 % of frames are over the screen's budget: 20 ms on a desktop, 34 ms on a phone     |
| `LONG_TASKS`         | no     | Script ran for over 200 ms without letting the page draw                                         |
| `INPUT_NO_EFFECT`    | no     | Nothing on screen changed while the tester played                                                |
| `TEXT_SMALL`         | no     | Text under 12 px                                                                                 |
| `TEXT_LOW_CONTRAST`  | no     | Text under 4.5:1 against what is behind it (3:1 for large text), read from the screen itself     |
| `TAP_SMALL`          | no     | A control under 44 px on a phone, 24 px on a desktop                                             |
| `TAP_COVERED`        | no     | Something else sits on a control's centre, so a tap lands there instead                          |
| `TAP_OFFSCREEN`      | no     | A control is partly off the screen                                                               |
| `PAGE_ERROR`         | no     | An error reached the page while playing                                                          |
| `LEFT_GAME`          | no     | An input took the page away from the game                                                        |
| `AI_REVIEW`          | no     | Seen by the AI reviewer in a screenshot (below)                                                  |

How each is measured, from outside the game:

-   **Frames.** Every frame's `requestAnimationFrame` callback is timed in
    every frame of the page, and the one that drew the most is the game.
-   **The screen.** Every frame the browser composites is captured small,
    and each is compared with the ones before and after it: a flash is a
    frame unlike both neighbours while they match each other. A scene cut
    changes once and stays, so it doesn't count.
-   **Text and controls** are read from the page's elements in every frame:
    font size, colour, and what is behind the text, taken from the
    element's own background or, over a canvas, from the screenshot around
    it. Text drawn into the canvas itself is the AI reviewer's to read.
-   **Without a GPU** (the cloud container, most CI machines) every frame
    is slow, so only freezes over three seconds are judged and the report
    says "no GPU". Run on a machine with a graphics card, or set
    `PW_CHANNEL=chrome`, for frame times a visitor would see.

The rules and thresholds are in `games/runtime/src/playtest.ts`, one copy
for the check, the command and the cloud.

## How it plays

1. **The script.** `games/<id>/playtest.json` if the game has one. Else,
   for a game with a bot, the bot's arrival and play turned into keys from
   `game.json` (waits stand in for "until", which needs the game's own
   facts). Else nothing.
2. **Its own play** for `explore` seconds (10 in the check, 15 alone):
   walking and acting keys on a desktop, thumb drags and taps on a phone,
   and every on-screen control it hasn't pressed yet, keeping ways out
   (Lobby, Back, Exit) for last. The same `seed` makes the same choices.

A play script lists steps. Positions are fractions of the screen, so one
script plays on both screens; `only` keeps a step to one.

```json
{
    "version": 1,
    "steps": [
        { "wait": 1000 },
        { "press": "Step into the courtyard" },
        { "hold": "KeyW", "ms": 1500, "only": "desktop" },
        {
            "drag": [
                [0.2, 0.85],
                [0.2, 0.7]
            ],
            "ms": 1500,
            "only": "phone"
        },
        { "key": "Space" },
        { "tap": [0.5, 0.5] },
        { "shot": "courtyard" }
    ],
    "explore": 15,
    "seed": 1,
    "tolerance": 0.05
}
```

| Step                           | Does                                             |
| ------------------------------ | ------------------------------------------------ |
| `wait: ms`                     | waits                                            |
| `key: "Space"`                 | presses a key (`KeyW`, `ArrowUp`, `Enter`, ...)  |
| `hold: "KeyW", ms`             | holds a key                                      |
| `click: [x, y]`, `tap: [x, y]` | clicks on a desktop, taps on a phone             |
| `drag: [[x, y], [x, y]], ms`   | a mouse drag, or a finger on a phone             |
| `press: "Start"`               | the control whose text or `aria-label` says this |
| `shot: "name"`                 | a screenshot to compare with its reference       |
| `explore: seconds`             | the tester's own play, at this point             |

**Record one** instead of writing it: `pnpm games:playtest <id> --record`
(or `oncyber playtest --record`) opens a browser; play, press F8 at each
moment worth comparing, and close the window. The steps are saved to
`playtest.json`.

## Reference pictures

Every `shot` in the script, and the first frame (`start`), is compared with
`games/<id>/playtest/<screen>-<name>.png` when that file exists. Over
`tolerance` (the share of changed pixels, 0.05 by default) blocks the
check, and a picture of what changed is in the report. Save this run's
shots as the references, after looking at them:

```sh
pnpm games:playtest <id> --update-references   # then commit games/<id>/playtest/
```

Animated scenes differ between runs: take reference shots on a menu, a
paused moment, or after the script has put the game in a known state.

## The AI reviewer

The machine checks can't see a score drawn into the canvas, a HUD over the
action, a stretched texture or a screen that doesn't say what to do. With
`--ai` the tester sends up to six of its screenshots (640 px wide) to
Oncyber's AI reviewer, with what it already found, and adds its findings as
`AI_REVIEW` warnings. It never blocks a publish.

```sh
oncyber login
oncyber playtest --ai                    # or: pnpm games:playtest <id> --ai
```

The review costs credits ([../credits.md](../credits.md)): 3 per review
and 2 per screenshot, so 15 for six. The site sends the pictures to its
model (`OPENROUTER_API_KEY`, `PLAYTEST_MODEL`) and charges only when it
answered.

## In Oncyber's cloud

A published game can be play tested in Oncyber's cloud: no Playwright on
your machine, the same tester, and in time machines with a GPU and real
phones.

```sh
oncyber playtest --cloud [--ai] [--seconds 60]
```

It asks the site for a price, says it, asks before spending (`--yes` to
skip), queues the run and prints the report when it's done. A run costs 3
credits, plus 2 per screen per started minute: 11 for a minute on both
screens, 26 with the AI reviewer. Credits are held when the run is queued
and taken when it finishes; a run that couldn't happen gives them all
back, and a review that didn't answer isn't charged.

### Running the cloud

The site holds the queue (`playtestJobs` in Firestore). Workers run the
games; any machine with Node 22, Playwright and Chromium can be one:

```sh
ONCYBER_BASE_URL=https://oncyber.io PLAYTEST_WORKER_SECRET=... \
  node scripts/games/playtest-worker.mjs
```

| Variable                 | Where | Meaning                                                                        |
| ------------------------ | ----- | ------------------------------------------------------------------------------ |
| `PLAYTEST_WORKER_SECRET` | both  | At least 24 characters; the worker's only credential. Without it, no worker.   |
| `OPENROUTER_API_KEY`     | site  | The AI reviewer's model key. Without it, reviews are refused.                  |
| `PLAYTEST_MODEL`         | site  | The reviewer's model; default `OPENROUTER_MODEL`, then the world scripts' one. |
| `CREDITS_WELCOME`        | site  | Credits every account starts with, once. Default 0.                            |

A worker takes the oldest queued run, plays the game's current release at
its address on the site, and answers with the report (numbers and
findings, no pictures). A worker that stops mid-run leaves the job to the
next one after 15 minutes; a job dropped twice is failed and refunded.

## The site's calls

`POST /api/_v2/playtest`, called like every other procedure
([publishing.md](publishing.md)):

| Procedure     | Who              | Does                                                                          |
| ------------- | ---------------- | ----------------------------------------------------------------------------- |
| `quote`       | signed in        | the price of a run and the credits available                                  |
| `balance`     | signed in        | this account's credits                                                        |
| `reviewShots` | signed in        | the AI reviewer on up to 8 screenshots, charged                               |
| `queue`       | the game's owner | a cloud run of a published game; holds its price                              |
| `job`         | its owner        | a cloud run's state and report                                                |
| `grant`       | site admins      | gives an account credits (the `grant` rail), once per reference               |
| `claim`       | a worker         | the next run (with `secret`)                                                  |
| `finish`      | a worker         | the run's report, or why it couldn't run; settles the credits (with `secret`) |
