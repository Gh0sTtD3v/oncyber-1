# A game's interface

The page around a game is Oncyber's, and it is plain on purpose: the header,
the dock, chat, the result card. Everything inside the game's frame is the
game's: its title, its menus, its HUD, its round-over screen. That part
should look and move like this game and no other. A visitor should be able
to tell which game they are in from one button.

The starter shows it. Lantern Tag's interface is drawn from its courtyard:
the yard's night blue, the lanterns' warm light, the lamp on its post as the
one icon. A caught lantern's light flies to the count, the clock burns down
like a wick, the round's total counts itself up. A game made from the
starter is a different game, so it needs a different interface, not
Lantern Tag's with new words.

## The short version

The page around the game is Oncyber's and plain on purpose. Everything
inside the frame is the game's: its title, menus, HUD and round-over screen
look and move like this game and no other. A visitor should know which game
they are in from one button.

-   **Draw it from the game's world.** A palette from the world's colours,
    one icon that is a thing in the world, one typeface with character.
    Not the starter's look, not another game's, not Oncyber's plain one.
-   **Everything answers.** A button goes down under the finger, a number
    that changes pops, something won flies to its counter, a card lands on
    a spring. Nothing just appears.
-   **Values drive the art.** The game says what is true (a count, the
    share of time left, a state); the interface draws it as a bar, a ring,
    a colour. Bind a value once and write it every frame; never build HTML
    in the game loop.
-   **Move like the world.** Two or three motions from the game's fiction,
    used everywhere: a lantern sways, a racing panel skews, a slime
    wobbles. The helpers stop for a visitor who asked for less motion.
-   **Draw every state**: pressed, in focus, chosen, running out, won.

```js
// src/host.js: one of the kit's eight open display faces. Credit it.
import "@oncyber/game-ui/type/fredoka.css";

// src/ui.js: the interface, a module of its own
import { bindNumber, burst, fly, meter } from "@oncyber/game-ui/juice";

const showCount = bindNumber(countEl, {
    onRise: () => burst(iconEl, { shape: "spark" }), // pops, then sparks
});
const setTime = meter(clockEl); // writes --value, 0 to 1, for CSS to draw

showCount(round.score); // every frame: writes only when it changes
setTime(round.left / round.total);
await fly(caughtAt, iconEl); // what was won flies to its counter
```

| To do this                              | `@oncyber/game-ui/juice`                               |
| --------------------------------------- | ------------------------------------------------------ |
| A value changed; no, or danger          | `pop(el)`, `shake(el)`                                 |
| A card or rows arrive; something leaves | `enter(el)`, `stagger(list)`, `await leave(el)`        |
| A number, a bar or ring, a named state  | `bindNumber(el)`, `meter(el)`, `setState(el, "low")`   |
| A total counts itself up                | `roll(el, total, { onStep })`                          |
| A reward here; a won thing flies there  | `burst(el)`, `await fly(from, to)`                     |
| The same springs in CSS                 | `installSprings(root)`: `--juice-pop`, `--juice-enter` |

-   Keep `src/ui.js`, `src/ui.html` and `src/ui.css` together in the
    live entry so `oncyber live` can restyle the open page. Import the
    typeface from the host module.
-   Menus are driven by the actions `game.json` declares, not by key
    listeners of their own. Every piece is marked `data-hud` and stays in
    the safe areas. The loading is the page's: no splash in the game's
    look.
-   A typeface is someone's work: paste the face's
    `games/kits/ui/type/fredoka/credit.json` into `credits` and copy its
    `OFL.txt` to the game's `public/licenses/`. The check's finding for an
    uncredited face says exactly this.
-   `@oncyber/game-ui/oncyber-ui.css` is Oncyber's own plain look. It is
    for a tool or a first sketch; a game's screens built from it get
    `UI_PLAIN` (`docs/games/ui-kit.md`).

## Rules for a coding agent

1. **Draw it from the game's world.** Take the palette from the world's own
   colours, the shapes from its objects, and one icon that is a thing in the
   world. Don't reuse the starter's look, another game's, or Oncyber's
   plain one.
2. **One typeface with character.** Pick it for the game: from the kit's
   shelf below, or an open one of the game's own, credited
   ([credits.md](credits.md)). The system font is nobody's.
3. **Everything answers.** A button goes down under the finger. A number
   that changes pops. Something won in the world flies to its counter. A
   card lands on a spring; nothing just appears. The helpers below do each
   of these in a line.
4. **Values drive the art.** The game says what is true (the count, the
   share of time left, the state) and the interface draws it: a bar, a
   ring, a dial, a colour. Bind the value once and write it every frame.
   Don't build HTML in the game loop.
5. **Move like the world.** Choose two or three motions from the game's
   fiction and use them everywhere: a lantern sways and flickers, a racing
   panel slides and skews, a slime wobbles. Motion that could belong to any
   game belongs to none.
6. **Draw every state.** Pressed, in focus, chosen, running out, won. Show
   it with shape and motion as well as colour, and name it in the markup
   (`aria-pressed`, `aria-current`, `data-state`).
7. **Say it once, at the right moment.** A hint leaves after a few seconds.
   A result waits for its count. Never hold a button back for an animation:
   what the visitor can press is there from the first frame.
8. **Keep what the page needs.** Every piece a visitor reads or presses is
   marked `data-hud` and stays inside the safe areas
   ([safe-area.md](safe-area.md)); a button is at least 44 px on a touch
   screen; focus is visible; text is read over a moving world, so give it an
   outline or a plate. The box the page measures rests where it is: move
   what is inside it. Menus are driven by the actions `game.json` declares,
   never by key listeners of the interface's own
   ([keys-focus.md](keys-focus.md)). The loading is the page's: no splash
   or loading screen in the game's look
   ([loading-and-pausing.md](loading-and-pausing.md)).
9. **Keep the game in charge of state.** The interface displays values
   and sends actions. A visitor switching views with a button should
   trigger the same action as a visitor using the controller.

## Separating the interface

Put the static layout, including reusable `<template>` elements, in
`src/ui.html` and the styles in `src/ui.css`. In `src/ui.js` bind events,
clone templates or create dynamic nodes with `document.createElement`.
Use `textContent` for a visitor's name or a changing score. Keep inline
HTML strings out of JavaScript, including the UI module. The source
check also flags JSX and tagged HTML or CSS templates.

Both starters import the files as text in `src/ui.js`. That lets a
[live draft](live.md) replace the layout, styles and listeners together.

```js
import markup from "./ui.html?raw";
import css from "./ui.css?inline";
```

Mount the imported markup once and install the stylesheet when
`createUi` runs. The starters remove the previous root and style on
reload and bind listeners with the game's `signal`. An existing host
can also mount the HTML and load the stylesheet during page setup.
In that case, have `ui.js` bind to the existing elements.

For a ride camera like Luna Luna's, the entry owns the view choice.
Both the button callback and the declared `camera` action call the
same function. The UI receives the result to update the button.

```js
// src/game.js
import { createUi } from "./ui.js";

export default function createGame(context) {
    let thirdPerson = true;
    const ui = createUi({ signal: context.signal, actions: { camera } });
    function camera() {
        thirdPerson = !thirdPerson;
        ui.view(thirdPerson);
    }
    ui.view(thirdPerson);
    return {
        update(seconds) {
            if (context.pressed.camera) camera();
            // Advance the simulation and draw the chosen view.
        },
        // Keep the other lifecycle methods here.
    };
}
```

In `ui.js`, call `actions.camera()` on click and implement
`view(thirdPerson)` by setting the label and `aria-pressed`. Call UI
methods as statements. A condition like `if (ui.isOpen())` reads state
from the interface. Replace it with a flag in gameplay, updated by
open and close callbacks. Keep imports of the game and rules out of
the UI. The [contract](contract.md#which-imports-the-check-follows)
describes the import checks.

## Motion and feedback: `@oncyber/game-ui/juice`

No dependencies, no framework: each helper takes an element the game
already has. Every one does nothing, or jumps to its end, for a visitor who
asked for less motion.

| To do this                                  | Call                                                         |
| ------------------------------------------- | ------------------------------------------------------------ |
| A value changed: jump out, spring back      | `pop(el)`                                                    |
| No, or danger: a short shake                | `shake(el)`                                                  |
| A card or a row arrives                     | `enter(el, { from: "below" })`, `stagger(list, { each })`    |
| It goes; hide it when the promise resolves  | `await leave(el)`                                            |
| A number, written every frame               | `const show = bindNumber(el, { onRise }); show(value)`       |
| A bar, a ring or a dial follows a share     | `const set = meter(el); set(left / total)` writes `--value`  |
| A named state, written only when it changes | `setState(el, "low")` sets `data-state`                      |
| A total counts itself up                    | `roll(el, total, { onStep })`                                |
| Something good happened here                | `burst(el, { colors, shape: "spark" })`                      |
| Something won flies to its counter          | `await fly(fromPoint, counterIcon); show(value)`             |
| The same springs in CSS transitions         | `installSprings(root)` gives `--juice-pop`, `--juice-pop-ms` |
| A spring of your own, as a CSS curve        | `springEasing({ stiffness, damping })`                       |

The springs have names for what they are for: `pop` (a value changed),
`enter` (something arrives), `bounce` (a reward), `settle` (a big thing).
`pop`, `shake`, `enter` and `leave` are added to where the element rests:
a piece centred with `translate: -50% 0` stays centred while it arrives,
and lands exactly there. In an animation of your own, animate `translate`,
`scale` and `rotate`, never `transform`: they add to the transform the
layout already uses.

```js
import { bindNumber, burst, fly, meter, pop } from "@oncyber/game-ui/juice";

const showCount = bindNumber(countEl, {
    onRise: () => burst(iconEl, { colors: ["#ffe59a"], shape: "spark" }),
});
const setTime = meter(clockEl); // CSS: stroke-dashoffset: calc(100 * (1 - var(--value)))

function drawHud(round) {
    showCount(round.score); // writes only when it changes, pops on a rise
    setTime(round.left / round.total);
}
```

The interface makes no sound of its own. Where its motion wants one (a
count stepping, a stamp landing, a button going down) it asks the game,
which plays it through the one output ([sound.md](sound.md)).

## Typefaces

The kit carries a shelf of open display faces, Latin only, 10 to 45 kB
each. Import the one that fits and name it in your CSS:

```js
import "@oncyber/game-ui/type/fredoka.css"; // font-family: "Fredoka"
```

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

A font is someone's work, so the game credits it. Each face has the credit
ready: paste `games/kits/ui/type/<name>/credit.json` into `credits` in
`game.json`, and copy `games/kits/ui/type/<name>/OFL.txt` to the path its
`licenseFile` names under `public/` (`public/licenses/Fredoka-OFL-1.1.txt`).
The check says so when a font ships without one. Import the font from the
host module, not from the interface's: a draft carries code, not files.

A typeface of the game's own works the same way: an open licence from
`games/licenses.json`, its file and licence text in the game, a credit.
Never bundle a licensed font, Oncyber's included.

## The starter's interface

| File          | What it holds                                                                                              |
| ------------- | ---------------------------------------------------------------------------------------------------------- |
| `src/ui.css`  | The look and the layout: the palette, the typeface, every shape, every state. Rewrite this first.          |
| `src/ui.js`   | The markup, the art (one SVG symbol) and the behaviour. The game calls `ui.screen`, `ui.score`, `ui.time`… |
| `index.html`  | The canvas and the colour behind it. Nothing of the interface, and no splash: the page shows the loading.  |
| `src/game.js` | Makes the interface (`createUi`), gives it the keys `game.json` binds and what each button does.           |

Keep the shape: one module the game drives with values. Change everything
a visitor sees: the palette at the top of `ui.css`, the typeface, the icon
in `ui.js`, the shapes of the buttons and cards, the motions in `arrive()`
and what flies, pops and counts. Every colour in the starter's stylesheet
is one of the palette's, or a share of one (`color-mix`), so a new palette
reaches every glow and shadow. The touch stick and buttons are the
runtime's ([devices.md](devices.md)); they wear the same palette, at the
bottom of `ui.css`.

## Oncyber's plain look

`@oncyber/game-ui/oncyber-ui.css` is the site's own look as CSS, generated
from its design tokens ([ui-kit.md](ui-kit.md)). It is right for a tool, an
editor or a first sketch, and wrong for a game's screens, for the same
reason the page around the game is plain: so the game is what has a look.

## The check

`npx oncyber check --portability` checks the separation of gameplay and
presentation. A `UI_SEPARATION` finding blocks publishing. Run the full
`npx oncyber check` after fixes to record `uiSeparation: "passed"`.

The full check also gives two design warnings under `ui`. These are
advisory and independent of the required source check.

-   `UI_STARTER`: the game still wears the starter's look. The check reads
    three marks of Lantern Tag's look in the game's own files and warns
    while two or more are still there, naming each:

    -   its **palette**: more than half of the colours the starter's
        styles name (`index.html` and the stylesheets under `src/`) are
        in the game's;
    -   its **typeface**: the game's styles name the same family first;
    -   its **icon**: more than half of the shapes the starter draws (the
        paths in `index.html` and the markup, SVG and code under `src/`)
        are in the game's.

    One of them alone is no warning: Fredoka is a fair choice for another
    game, and so is a lantern in a game about lanterns. New colours on the
    starter's shapes and type are still the starter's look.

-   `UI_PLAIN`: a menu screen is built from the kit's plain elements
    (`oui-button`, `oui-panel`). A menu screen is a top-level block with
    two or more controls; hidden screens count, `aria-hidden` blocks such
    as touch pads don't. Leave it where the frame holds a tool, not a
    game.

Both are in `check.json` under `warnings`; `ui.screens` lists the screens
found and `ui.starter` the marks of the starter still in the game
(`["palette", "typeface", "icon"]`, empty when its look is its own). Code:
`scripts/games/interface-check.mjs`.
