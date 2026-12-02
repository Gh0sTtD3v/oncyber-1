# Look kit

Oncyber's toon look for three.js games: colours as picked (no tone
mapping), a cool shadow side, ink lines that fade with distance, a light
bloom and SMAA, at the screen's pixel density. Optional: a game with a
look of its own doesn't use it.

How to use it, and the rules: [docs/games/look.md](../../../docs/games/look.md).

| File           | What it is                                                                         |
| -------------- | ---------------------------------------------------------------------------------- |
| `src/index.ts` | The look as numbers: pixel ratio rule, light levels, ink and bloom settings. Pure. |
| `src/three.ts` | `createLook`, `addLookLights`, `toonMaterial`, `toonGradient`. Imports three.js.   |

```sh
npm test    # from this folder, or `pnpm games:test` from the repository root
```
