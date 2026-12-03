# Windward Fair

A walkable Oncyber destination with three short competitive games. Open **/games/windward-fair?draft** on the development frontend. A shared Oncyber room carries fairground poses, avatars, chat and voice. Travel with an Oncyber party to play together. Six competitors fit in a round. Extra players can watch or play solo.

| Ticket | Play | Solo par |
| --- | --- | --- |
| Ribbon Run | Steer through the openings on the pier, jump ribbons and hold forward to sprint. Fastest finish wins. | 24 seconds |
| Bell Bash | Follow the carillon's warning lights and swing when a bell opens. Pink bells and streaks score extra. | 8 points |
| Kite Catch | Track the landing rings and dash to collect the kites. Gold kites score three. | 8 points |

Walk with WASD or arrows, use Q to cycle tickets, press E to enter and Space to jump, swing or dash. Touch and controller actions use Oncyber's device bindings. The native page handles the avatar picker, chat, sound and travel.

## Run the game

From the repository root, with Oncyber's [local frontend and lobby setup](../../AGENTS.md) in place:

```sh
npm --prefix games/windward-fair ci
npm --prefix games/windward-fair run build
pnpm dev
```

Open the game route on the frontend origin printed by Next. A direct Vite preview supports private solo iteration. Shared presence and party games use the native Oncyber page and multiplayer service.

## Quality loop

1. Run `npm --prefix games/windward-fair run eval`. It runs the game, animation and native network tests, then compares six-player scene cost and seeded novice/skilled runs against the checked-in baseline. Installing the frontend dependencies enables the native DOM integration tests. Look for skipped tests in the summary.
2. Build and run `pnpm games:check windward-fair` in a browser-enabled environment. The repository's Games checks also render the committed plaza and three arenas in Chromium. Those checks can run using software WebGL.
3. With the Next frontend running, run the device pass below against its origin. The runner opens the native page at desktop and emulated phone sizes, moves the avatar, plays each round, captures results and writes screenshots, frame times and a JSON report. Use the same browser, hardware and resolution for comparisons. A physical phone is a separate test.

```sh
node games/windward-fair/scripts/browser-eval.mjs --base http://localhost:3000 --out /tmp/fair-before
# After changing the game and rebuilding:
node games/windward-fair/scripts/browser-eval.mjs --base http://localhost:3000 --baseline /tmp/fair-before/report.json --out /tmp/fair-after
```

Review one change at a time. For a race adjustment, compare practiced versus novice finish times and look at shoe contact as a ribbon passes underneath. For the carillon, check whether the flash and bell tone meet the mallet head. For kites, check the landing ring at the instant of a catch. During a two-device party session, have one player leave mid-round and compare both scoreboards. Use the recorded screenshots to check silhouettes and HUD overlap at each viewport.

The geometry eval counts six mascot meshes plus the environment. Its CPU update times exclude GPU work, the host overlay and the cost of arbitrary worn VRMs. Run the browser pass with representative Oncyber avatars for a release decision. The deterministic baseline lives in `scripts/metrics-baseline.json`. Update it with `node games/windward-fair/scripts/evaluate.mjs --write-baseline` after reviewing a deliberate change.
