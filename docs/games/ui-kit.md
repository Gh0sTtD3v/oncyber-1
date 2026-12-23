# Games UI kit

`games/kits/ui/` is three things a game may take, each on its own. None is
required.

| Part                 | Import                                                | For                                                                         |
| -------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------- |
| Motion and feedback  | `@oncyber/game-ui/juice`                              | A game's own interface: springs, pops, counters, bursts, things that fly.   |
| A shelf of typefaces | `@oncyber/game-ui/type/<name>.css`                    | Eight open display faces, each with its licence and a ready credit.         |
| Oncyber's plain look | `@oncyber/game-ui/oncyber-ui.css`, `@oncyber/game-ui` | The site's own buttons, panels and type as CSS. For a tool, not for a game. |

The first two are how a game gets an interface of its own, and
[interface.md](interface.md) is their page: the rules, each helper, the
shelf and how to credit a face. Start there. This page is the third part.

## Oncyber's plain look

The page around a game is plain on purpose, so that what it frames is the
thing with a look. `oncyber-ui.css` is that plainness as CSS, generated
from the site's design tokens: `oui-` classes and `--oui-*` variables with
no dependencies.

Use it where the frame holds a tool: an editor, a lab, a settings sheet a
person works in, a debug panel. Use it for a first sketch, before the game
has a look. Don't ship a game's title, menus, HUD or round-over screen in
it: those are drawn from the game's own world, and `pnpm games:check`
warns (`UI_PLAIN`) about menu screens built from it.

### Rules for a coding agent

1. **Never copy a value out of the kit.** Use the classes, or the `--oui-*`
   variables for your own layout. Don't write the hex colours, radii or
   durations yourself, and don't edit `oncyber-ui.css`: it is generated.
2. **One white button per screen** (`oui-button--white`) for the main action;
   every other button is the plain `oui-button` outline. `oui-button--blue`
   is only for signing in or publishing.
3. **Sentence case, no fitted text.** "Match setup", not "MATCH SETUP". Let
   long names truncate (`oui-score__name` does); never squeeze or re-track.
4. **Show state with more than colour.** Set `aria-pressed`, `aria-checked`
   or `aria-current`; the kit draws the dot, the check or the switch from it.
5. **Keep the focus ring.** Real focus gets it. If the frame moves its own
   focus (gamepad, arrow keys), set `data-oui-focus` on the focused control
   and remove it from the others.
6. **Don't bundle the brand fonts.** They are licensed. `fonts.css` ships the
   open ones the site falls back to; without it the kit uses the system sans.
7. **The frame is sandboxed.** It can't submit forms, so a dialog form
   (`method="dialog"`) does nothing: use `<button value>` and `openDialog`.
   Fonts and CSS must come from the frame's own build (the kit's do).

### Use it

```js
import "@oncyber/game-ui/fonts.css"; // optional: open fonts
import "@oncyber/game-ui/oncyber-ui.css";
import { segmented, toggle, openDialog, toast } from "@oncyber/game-ui"; // optional
```

Import the kit before the frame's own styles.

| Element          | Markup                                                                         | Notes                                                                |
| ---------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| Screen root      | `<div class="oui oui-panel">`                                                  | Glass over the world. `oui-panel--solid` for a flat surface.         |
| Title, copy      | `<h2 class="oui-title">`, `<p class="oui-text">`, `<span class="oui-label">`   | 16 px medium, 14 px, 10 px mono label. `oui-text--small` is 12 px.   |
| Button           | `<button class="oui-button">`                                                  | Add `--white`, `--blue`, `--pill` (corners only), `--block`.         |
| List             | `<div class="oui-list">` of `<button class="oui-list__item">`                  | `oui-list__body` and `oui-list__meta` inside; `aria-pressed` checks. |
| Toggle           | `<button class="oui-toggle" role="switch" aria-checked="false">Music</button>` | `toggle(button, onChange)` flips it.                                 |
| Segmented choice | `<div class="oui-segmented">` of `<button data-value aria-pressed>`            | `segmented(group, { onChange })` adds arrow keys and one tab stop.   |
| Dialog           | `<dialog class="oui-dialog">` with `<button class="oui-button" value="leave">` | `await openDialog(dialog)` gives the value, `""` on Escape.          |
| Toast            | `toast("Saved")`                                                               | One polite live region, 3 s by default.                              |
| Scoreboard row   | `<div class="oui-score">` with `__rank`, `__name`, `__value` spans             | `aria-current="true"` marks the visitor's row.                       |
| Layout           | `oui-stack`, `oui-stack--tight`, `oui-actions`                                 | 16 px and 8 px gaps; actions sit right. `--oui-space-1` … `-7`.      |

Buttons are 40 px high and every control is at least 44 px on touch screens.
Reduced motion sets the kit's durations to zero.

### Where the values come from

`games/kits/ui/scripts/generate.mjs` reads `frontend/styles/tokens/` (base,
action, lobby, landing) and writes `oncyber-ui.css`: the `--oui-*` variables,
then `src/elements.css`, which may only use those variables. After changing
a token or the template:

```sh
pnpm games:ui      # regenerate
pnpm games:test    # fails when the committed CSS differs from the tokens
```

A few brand-guide values have no token yet (the 4 px spacing steps, the
16 px panel title); they are listed in `guide` at the top of the generator.

## What is in the folder

| Path                                    | What it is                                                                    |
| --------------------------------------- | ----------------------------------------------------------------------------- |
| `src/juice.ts`                          | The motion and feedback helpers ([interface.md](interface.md)).               |
| `type/<name>.css`, `type/<name>/`       | The shelf: a face's `@font-face`, its file, its `OFL.txt`, its `credit.json`. |
| `oncyber-ui.css`, `fonts.css`, `fonts/` | The plain look, generated. Don't edit; run `pnpm games:ui`.                   |
| `src/elements.css`, `src/index.ts`      | The plain elements and their optional behaviour.                              |
| `test/`                                 | `pnpm games:test` runs them: the helpers, the shelf, the generated CSS.       |

## The check

The two warnings about a game's interface, `UI_STARTER` and `UI_PLAIN`, are
described in [interface.md](interface.md#the-check).
