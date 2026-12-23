# The typeface shelf

Open display faces for a game's own interface. One typeface with character
does more for a game's look than anything else on its screens; the system
font says nothing. Pick the one that sounds like the game, or bring an open
one of the game's own. The rules:
[docs/games/interface.md](../../../../docs/games/interface.md#typefaces).

| Import                  | Family         | Weights    | It says                        |
| ----------------------- | -------------- | ---------- | ------------------------------ |
| `type/fredoka.css`      | `Fredoka`      | 300 to 700 | soft, round and friendly       |
| `type/baloo-2.css`      | `Baloo 2`      | 400 to 800 | big, warm and heavy            |
| `type/bangers.css`      | `Bangers`      | 400        | comic-book loud                |
| `type/bungee.css`       | `Bungee`       | 400        | signs and arcades, capitals    |
| `type/chakra-petch.css` | `Chakra Petch` | 500, 700   | squared and technical          |
| `type/cinzel.css`       | `Cinzel`       | 400 to 900 | carved capitals, old and grand |
| `type/dynapuff.css`     | `DynaPuff`     | 400 to 700 | puffy and bouncy               |
| `type/grandstander.css` | `Grandstander` | 100 to 900 | hand-drawn and playful         |

## Use one

```js
// src/host.js: with the game's first code, not in the live entry
import "@oncyber/game-ui/type/fredoka.css";
```

```css
#ui {
    font-family: "Fredoka", ui-rounded, system-ui, sans-serif;
}
```

Then credit it, because a font is someone's work and its licence asks for
its text to travel with it:

1. Paste `type/<name>/credit.json` into `credits` in the game's
   `game.json`.
2. Copy `type/<name>/OFL.txt` to the path that credit's `licenseFile`
   names, under the game's `public/` (`public/licenses/Fredoka-OFL-1.1.txt`).

`pnpm games:check` (`npx oncyber check`) fails on a font with no credit
(`ASSET_UNCREDITED`), and for a face from this shelf its message carries
these two steps with the paths filled in.

## What a face is

Each face is a folder and a stylesheet:

| Path                   | What it is                                                        |
| ---------------------- | ----------------------------------------------------------------- |
| `<name>.css`           | Its `@font-face` rules. The family name is in the comment on top. |
| `<name>/*-latin.woff2` | The font: Latin only, a variable font where the family has one.   |
| `<name>/OFL.txt`       | Its licence, as its authors publish it.                           |
| `<name>/credit.json`   | The credit a game pastes into `game.json`.                        |

Every face here is under the SIL Open Font License 1.1 and reserves no font
name, so a cut-down file may keep the family's name. Latin only keeps a
face between 10 and 45 kB: a game for another script brings its own.

## Add one

Take an OFL face with no Reserved Font Name from its authors' repository.
Cut it to Latin as woff2, add the four files above, a row to both tables
(here and in `docs/games/interface.md`), and run `pnpm games:test`:
`games/kits/ui/test/type.test.mjs` holds every face to this page.
