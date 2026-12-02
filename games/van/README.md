# Road Van

A camper van at a roadside camp in Oncyber's toon look, with five residents
whose faces talk, blink and look, and whose hands type, gesture and hold
mugs. A world: walk round with your party, look in with E, talk over the
page's voice and chat. Start with [BRIEF.md](BRIEF.md).

```sh
npm ci
npm run dev                     # standalone: ?arrive, ?renderer=webgl
pnpm games:publish van          # from the repository root: build, check, release
```

| File            | What                                                                         |
| --------------- | ---------------------------------------------------------------------------- |
| `src/world.ts`  | The van inside and out, the camp, the props; where people sit and what they hold |
| `src/people.ts` | The residents: procedural figures, speech (visemes), blinks, gaze, hands     |
| `src/paint.ts`  | The palette and the canvas-drawn pictures (poster, screen, glass, plate)     |
| `src/game.js`   | The lifecycle game: walking, looking in, the party's avatars, leaving        |

The same scene runs on its own in the avatar kit's lab
(`games/kits/avatar`, `npm run lab`, `/van.html`).
