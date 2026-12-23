# Games: keys and focus

The rule, for anyone (person or coding agent) writing a game:

> **A game takes input only as the actions it declares in `game.json`. It
> never listens for keys itself, and never binds a key the page reserves.**

The page around a game has chat and a sound switch. If a game
reads the keyboard itself, typing "wasd" in chat walks the player and Enter
starts a match. So the page owns a few keys, and tells the game when the
visitor's attention is elsewhere. It takes no more than that: every other
key is the game's.

## Optional first-visit movement hints

Call `page.movementHint` on the client returned by `connectPage`. Use it
where play starts or controls change. The bottom-right walking hint alternates
between WASD and the arrow keys without a caption. Flight shows
WASD with a separate ↑/↓ pair for altitude. Use a hint only when those
keys match the game. It never binds input.

```js
// In update, after applying the player's input.
if (atEntrance) page.movementHint("walk", playerWalked);
else if (flying) page.movementHint("flight", steered || changedAltitude);
else page.movementHint(null);
```

Report the first real movement, not camera motion, automatic takeoff or a
ride carrying the player. The client sends `movement-hint` on entry,
first movement and exit. The keys disappear as soon as the visitor moves.
Each game remembers walking and flight separately for the visitor in that
browser. Leaving before moving keeps that hint available. Touch-only
players keep their on-screen controls. During play, the keys check reports
`KEYS_HINT_MISMATCH` if a requested hint shows a key missing from the
declared bindings.

## Keys the page reserves

| Key (`KeyboardEvent.code`)          | The page does              |
| ----------------------------------- | -------------------------- |
| `Escape`                            | Releases pointer lock      |
| `Enter`, `NumpadEnter`              | Focuses chat               |
| `KeyM`, with or without Cmd or Ctrl | Turns the sound off and on |

M is Oncyber's sound key everywhere: in galleries, in the lobby and in
every game, so a visitor learns it once. The first time a visitor hears a
game, the page shows "Mute Sound" with the M key, once per place
([sound.md](sound.md)). A game that had a map or anything else on M moves
it to another key.

The table lives in `games/runtime/src/keys.ts` (`RESERVED_KEYS`,
`PAGE_CHORDS`) and `frontend/features/games/contract/gameInput.ts`; a test keeps
them equal. A reserved key in `game.json` fails the check. Use other keys:
Space or J to confirm, Backspace to go back, P for a pause of your own.

Keep Tab available for focus traversal. An embedded world can opt in
with `tabShortcut` on `bindSessionKeys` or `bindPageKeys`. Return `"chat"`
when page chat is available, `"action"` for a declared Tab binding or
`undefined` for native focus. Only plain Tab on the world surface takes
the shortcut. Keep Shift+Tab, dialogs and focused controls native.

## Do

1. Declare every action and its keys in `game.json`: `runtime.input` for a
   game on the lifecycle, top-level `input` otherwise.

    ```json
    "input": {
        "up": { "keyboard": ["KeyW", "ArrowUp"] },
        "flat": { "keyboard": ["KeyJ", "Space"] }
    }
    ```

2. Bind once, with the runtime (alias `@oncyber/game-runtime/keys-browser`
   to `games/runtime/src/keysBrowser.ts` in the game's Vite config):

    ```js
    import { bindPageKeys } from "@oncyber/game-runtime/keys-browser";
    import manifest from "../game.json";

    const keys = bindPageKeys({
        game: "ace", // the game's id
        prefix: GAME_MESSAGE_PREFIX, // a game on the one contract (contract.md)
        input: manifest.input,
        action(name, value) {}, // a declared action went down (1) or up (0)
        paused(reason) {}, // "typing", "menu", ...: stop taking input
        resumed() {},
        probe: () => ({ position: [x, y, z] }), // facts for the check
    });
    ```

    A game on the lifecycle calls
    `bindSessionKeys(session, { game, prefix, input })` instead (the starter
    does, in `games/lantern-tag/src/host.js`): the actions are the ones `runtime.input`
    declares, they go to the session, the session takes no action or delta
    from any device while input is paused, and the game may implement
    `inputPaused(paused, reason)`. A game whose interface is a nested frame
    binds in that frame too and calls `relayPageKeys(frame, game)` in the
    outer one (Garden does).

3. On `paused`, stop reading every device (touch, gamepad, mouse), not only
   the keyboard, and let nothing the visitor controls move. Held actions
   have already been released with `action(name, 0)`. A single-player game
   should also stop its clock: hold the game's one pause for it
   (`pausing.hold("input")`, [loading-and-pausing.md](loading-and-pausing.md)),
   as Ace does for a match against the CPU. A match another person is
   playing is never held. `resumed` comes
   exactly once per pause, however many page surfaces overlapped.

4. Take the pointer lock with `keys.lockPointer(element)`. The binder gives
   the lock up when input pauses and takes it back on the visitor's next
   click after it resumes. Escape releases capture and play continues.
   When entering a cursor-driven activity, call `keys.unlockPointer()`.
   This also cancels automatic recapture, even if the browser has already
   released the pointer. Use `keys.lockPointer(element)` on a fresh canvas
   gesture when the visitor returns to the world.

## Don't

-   `addEventListener("keydown" | "keyup" | "keypress", ...)`, `onkeydown`,
    or a helper that does the same, anywhere in the game's source.
-   `element.requestPointerLock()` or `navigator.keyboard.lock()`.
-   A sound key, a menu on Escape, or anything on Enter. Keep a sound
    _button_ if you like: it asks the page through the game's sound output
    (`audio.requestMuted`, [sound.md](sound.md)).
-   A text field that needs a key listener. `change` fires when the visitor
    presses Enter in a field.

## What the page does

`frontend/features/games/contract/gameInput.ts` (used by `GameInputLayer`, mounted in
`GamePage`):

-   Pauses the game while any text field of the page has focus (and, inside
    the lobby, any text field of the lobby). Page surfaces call `host.hold("reason")` and
    `host.release("reason")`.
-   Handles the reserved keys the same way whether the game or the page has
    focus. Enter opens the page's chat (`GameChat`) and focuses its field,
    the element marked `data-game-chat`. In a text
    field the keys are text, except Escape, which leaves the field and
    gives the game its focus back.
-   Cmd or Ctrl with M changes the page's one sound setting
    (`gameAudio.ts`); the game hears it on the sound channel
    ([sound.md](sound.md)).

Messages, after the prefix (`oncyber:game:` for a game on the one contract,
`<id>:` for an older build; the page answers in the form the game greeted
in, see [contract.md](contract.md)):

| From | Kind          | Meaning                                                                                                          |
| ---- | ------------- | ---------------------------------------------------------------------------------------------------------------- |
| game | `key`         | `{ code }`: a reserved key was pressed while the game had focus; `{ code, mod: true }`: one of the page's chords |
| page | `input`       | `{ paused, reason }`: stop or resume all input                                                                   |
| page | `muted`       | `{ muted }`: only for a build from before [sound.md](sound.md)                                                   |
| page | `input-probe` | Checks only: asks for `input-state`                                                                              |
| game | `input-state` | `{ paused, reason, held, delivered, locked, probe }`                                                             |

## The check

`pnpm games:check <id>` runs `scripts/games/keysCheck.mjs` after the other
stages and writes the result under `keys` in `check.json`:

-   **Scan.** Reads the game's source (not `test/`, `scripts/`, `tools/`,
    `public/`). Fails on raw key listeners (`RAW_KEY_LISTENER`), direct
    pointer or keyboard lock (`RAW_POINTER_LOCK`, `RAW_KEYBOARD_LOCK`) and
    reserved or malformed bindings (`KEY_RESERVED`, `KEY_INVALID`). Alone:
    `node scripts/games/keysCheck.mjs scan <id>`.
-   **Browser.** Opens the build beside the page's real key handling and a
    chat field. It plays, holds a movement key while pressing Enter, types
    every bound letter into chat and verifies Escape leaves play active.
    It checks an explicit panel hold separately, then tests Ctrl+M. The game must take no
    action and `probe().position` must not change while paused
    (`KEYS_LEAK`, `KEYS_MOVED_WHILE_TYPING`, `KEYS_MOVED_IN_MENU`), and must
    move again after.

Tell the browser half how to reach play, in `game.json`:

```json
"keysCheck": { "start": ["Space", "Space"], "ready": { "screen": "playing" }, "move": "KeyD" }
```

`start` is keys to press from the first screen, `ready` is what `probe()`
must report before the test begins, `move` is a key that moves the player.
With `move` set, the check also fails if that key does not move the player
in play, since then it would prove nothing. The key is held several times
(before typing, as focus leaves, after resuming), so pick a place and a
direction with room: Padel's server stands in a box a few metres wide and
ran into its edge, so its check walks the club instead
(`"ready": { "screen": "arrival" }, "move": "KeyW"`). A walker keeps gliding
after its keys are let go: stop it dead in `inputPaused`
(`walker.place({})`), or the visitor slides while they type.

`"keysCheck": { "legacy": true }` lists the scan's findings as warnings and
skips the browser half. It is for a game that still runs on a page of its
own (none today); a game on the shared `GamePage` must not use it.

Tests: `pnpm games:test` (runtime and the check, including a fixture game
that breaks the rule on purpose) and
`pnpm -C frontend test features/games/contract/gameInput.test.ts`.
