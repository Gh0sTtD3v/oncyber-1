# %NAME%

A game for Oncyber, created with `npx oncyber new %ID%`. As created it is
the starter game: a night-time courtyard where lanterns light up and you
walk to one to catch it before it fades, with your best round kept between
visits. It passes `npx oncyber check` as it is; make it yours from there.

```sh
npm install
npx oncyber dev        # the game alone: add ?arrive, ?party=3 or ?round=20 to the address
npx oncyber look src/world.js createLantern   # one thing alone: six views and its numbers, in seconds
npm test               # the rules and the party's match, without a browser
npx oncyber check      # every check a published game is held to; done is this exiting 0
npx oncyber check --only party   # one stage again after a fix, in seconds
npx oncyber login      # once (add --code where no browser can reach you)
npx oncyber publish    # build, check, upload; prints the game's link
npx oncyber live --note "what changed"   # live drafts into your open ?live page
```

The commands talk to the site `package.json` names (`"oncyber": { "site":
"beta" }`, the games beta site, where games are published for now), so none
of them needs `--site`. `--site <url|beta|oncyber|local>` on a command talks
to another one, and each site keeps its own login.

Read first: `npx oncyber docs` (how a game fits Oncyber, what is required,
the helper for each thing), then `npx oncyber docs good-game` (the rules and
what each finding means), `npx oncyber docs interface` (giving the game an
interface of its own) and `npx oncyber docs shapes` (shaping the world in
code, and looking at each thing as you do). `npx oncyber docs --list` names
every page.

## Where to change things

| File            | What                                                                     |
| --------------- | ------------------------------------------------------------------------ |
| `BRIEF.md`      | What the game is. Rewrite it first; the check reads it.                  |
| `game.json`     | The manifest: name, listing, devices, input, party, saved keys, credits. |
| `src/world.js`  | The world: everything a visitor sees, one function for each thing.       |
| `src/ui.css`    | The interface's look. It is the starter's: draw your game's own.         |
| `src/ui.js`     | The interface's parts and motion: title, menu, HUD, round over.          |
| `src/round.js`  | The rules of a round. Pure, tested.                                      |
| `src/match.js`  | Who runs a round in a party, joining, dropping, taking it over.          |
| `src/game.js`   | The lifecycle game: screens, walking, drawing, leaving.                  |
| `src/host.js`   | The browser host: the page bridge and every runtime helper.              |
| `src/motion.js` | The avatars' idle, walk, run and jump, generated in code.                |
| `src/sound.js`  | Every sound, synthesised.                                                |
| `scenario.json` | The lifecycle scenario the check plays.                                  |
| `bot.json`      | The bot that plays a whole round through declared input.                 |

The build goes to `dist/`, the check's report to `.oncyber/check.json`, its
screenshots to `.check/` and a look's sheet to `.oncyber/look/`. Look at the
pictures: a stage can pass with something drawn wrongly.

The id the game is published under is `oncyber.id` in `package.json`, and
the site it is published to is `oncyber.site`.
