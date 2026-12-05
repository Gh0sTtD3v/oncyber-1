# Strand Hair

A figure wearing strand hair, to turn round and look at: sixteen thousand
strands grown on the figure's head, each drawn as its own camera-facing
ribbon in one instanced draw (WebGPU, or WebGL2 where WebGPU would run in
software). The further the camera, the fewer strands and places along them
are drawn. The figure and the hair are the site's own:
`frontend/features/procedural-avatar/figure/` and its `strands/` folder.

It runs from this folder of the repository: Vite reads the figure's code
from `../../frontend`, and three.js is the repository's vendored build.

```sh
npm install
npx playwright install chromium   # once, for the check
npx oncyber dev                   # the game alone, on a local port
npm test                          # the orbit and the lab's lists
npx oncyber check                 # every check a published game is held to
npx oncyber login                 # once
npx oncyber publish               # build, check, upload; prints the link
```

Set `ONCYBER_BASE_URL` to publish to a site other than oncyber.io.

| File            | What                                                         |
| --------------- | ------------------------------------------------------------ |
| `BRIEF.md`      | What the game is; the check reads it.                        |
| `game.json`     | The manifest: listing, devices, input, party, credits.       |
| `src/lab.js`    | The cuts, the colours and the camera's orbit. Pure, tested.  |
| `src/game.js`   | The lifecycle game: the figure, its hair, arriving, leaving. |
| `src/host.js`   | The browser host: the page bridge and the runtime's helpers. |
| `src/sound.js`  | Every sound, synthesised.                                    |
| `scenario.json` | The lifecycle scenario the check plays.                      |
| `bot.json`      | The bot that looks round the figure through declared input.  |

The id the game is published under is `oncyber.id` in `package.json`.
