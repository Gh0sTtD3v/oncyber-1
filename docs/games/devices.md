# Games: phones and gamepads

Rule for coding agents: **declare the devices your game supports in
`game.json`, bind every action there, and never read touch or gamepad
events yourself.** The runtime builds the on-screen stick, the buttons and
the gamepad mapping from the bindings; `pnpm games:check` then plays the
game on each device.

## Declare

```json
{
    "devices": ["desktop", "phone", "gamepad"],
    "runtime": {
        "input": {
            "up": {
                "keyboard": ["KeyW", "ArrowUp"],
                "touch": "stick-up",
                "gamepad": ["left-stick-up", "dpad-up"]
            },
            "jump": {
                "keyboard": ["Space"],
                "touch": "button:Jump",
                "gamepad": "button-a"
            }
        }
    }
}
```

`devices` lists what you claim works: `desktop` (keyboard), `phone` (touch,
portrait, 412 x 839) and `gamepad`. Claim only what the check passes.

| Binding    | Values                                                                                                                                                                                                                                                                                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `keyboard` | A list of `KeyboardEvent.code` values.                                                                                                                                                                                                                                                                                                                                               |
| `touch`    | `stick-up`, `stick-down`, `stick-left`, `stick-right` (0 to 1); `stick-x`, `stick-y` (-1 to 1, right and up positive); `button` or `button:Label` (label up to 12 characters). The first button sits on the right. Standard Run and Jump use dock icons.                                                                                                                             |
| `gamepad`  | One name or a list. Buttons: `button-a`, `button-b`, `button-x`, `button-y`, `left-bumper`, `right-bumper`, `left-trigger`, `right-trigger`, `button-select`, `button-start`, `left-stick-press`, `right-stick-press`, `dpad-up`, `dpad-down`, `dpad-left`, `dpad-right`. Sticks: `left-stick-` or `right-stick-` plus `up`, `down`, `left`, `right` (0 to 1) or `x`, `y` (-1 to 1). |

Any other `touch` string names a control your own UI page provides through
the UI bridge; the runtime draws nothing for it and the phone check cannot
press it.

## Read

Game code reads actions, never devices:

```js
const x = ctx.input.right - ctx.input.left; // held value, any device
if (ctx.pressed.jump) jump(); // rising edge, any device
```

A game on the lifecycle gets this from `createBrowserSession`. A host that
runs its own session, with the keyboard on `bindSessionKeys`
([keys-focus.md](keys-focus.md)), calls
`bindDeviceControls(session, manifest.runtime.input)` from
`@oncyber/game-runtime/device-controls` for the touch controls and the
gamepad (see the starter's `games/lantern-tag/src/host.js`). A game not
on the lifecycle can call `bindBrowserInput(sink, manifest.runtime)` from
`@oncyber/game-runtime/browser` with a sink that has `action(name, value)`,
`clearInput()` and `phase: "entered"`.

Devices follow the page's pause: while the session's input is paused (the
visitor types in chat, or a page menu is open) the controls and the gamepad
send nothing, and a button still down when input resumes counts as a new
press.

Do not add listeners for `touchstart`, `touchmove`, `touchend`, pointer
events filtered by `pointerType`, or call `navigator.getGamepads()`. The
check lists every source line that does (`DEVICE_CODE`).

## Lobby controls on a keyboard

Use separate actions for A and D (strafe) and the Left and Right arrows
(turn). Up and Down share forward and back with W and S. The starters
declare `turnLeft` and `turnRight` in `runtime.input`. Older games that
also bind the horizontal arrows to `left` and `right` need to move those
keys to the turn actions. Apply the turn before calculating movement.

```js
const keys = (input.turnLeft ?? 0) - (input.turnRight ?? 0);
turnLook(
    follow,
    keys * CAMERA.keyTurnRate * seconds + (bridge.touchTurn?.(seconds) ?? 0)
);
```

The standalone locomotion kit's `readKeys` already returns this angle as
`turn`. Apply keyboard steering once.

## Lobby controls on a phone

The runtime and lobby share the thumbpad geometry, tilt and turn curve.
Use `stick-up`, `stick-down`, `stick-left`, `stick-right` for walking,
and declare actions such as `button:Jump` and `button:Run`. The SDK places
the controls above chat and respects the safe area when the phone rotates.

The standard `jump` and `run` actions with `button`, `button:Jump` and
`button:Run` use the dock's 50 px circles and 24 px arrow and runner
icons. The names stay available to screen readers and as text when CSS
masks are unavailable. A different label such as `button:Vault` stays
visible as text. Other actions keep their captions and a mixed row keeps
its original placement. A game with ride prompts can reposition
`[data-oncyber-buttons]` above them without drawing new buttons.

Both starters already steer from the thumbpad. In an existing custom host,
keep one `bindDeviceControls` call and make the turn available through
the same bridge as the camera. Track only the pointer dragging the view.
Releasing a second finger on a button should leave that drag active.

```js
// Host, alongside the existing view drag
bridge.touchTurn = (seconds) => controls.touchTurn(seconds, drag !== null);

// Game, while walking, before updateCamera
turnLook(follow, bridge.touchTurn(seconds));
```

The result is a yaw increment in radians. Only the touch stick steers
this way. A manual drag suspends steering, as in the lobby. Keep keyboard
strafing and gamepad look independent. Skip the turn when a ride or
a fixed camera owns the view. The standalone locomotion kit's
`bindControls` already applies this turn internally.

## Style and show

Keep the lobby appearance for movement controls. Scope button resets to
your own interface, such as `#ui button`. Runtime rules have zero
specificity, so a global button reset can erase the controls.

```css
.oncyber-controls {
    display: none;
} /* hide in menus */
body.playing .oncyber-controls {
    display: block;
}
```

Menus are ordinary HTML buttons; a tap is a click. Keep the controls
hidden while a menu is open so they don't cover it, or, when the scenario
walks through the menus (it needs a control for every action it presses),
keep the menus clear of the controls as Ace does.

The controls are HUD ([safe-area.md](safe-area.md)): each is marked
`data-hud` (`control-stick`, `control-<action>`), so `hudRects()` reports
them, and their default place is inside the page's insets
(`--oncyber-safe-*`). Keep them there when you move one.

## Check

Run `npx oncyber check` in the game folder, or `pnpm games:check <id>`
in the Oncyber repository. The check prints one line for each profile it runs.

| Profile   | How it plays                                                                                                                                                                     |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `desktop` | 1280 x 720. The scenario sets actions directly.                                                                                                                                  |
| `phone`   | A phone-sized touch viewport. Each scenario action is a real touch on the stick or button bound to it. Also checks the controls are on screen, 44 px or more, and don't overlap. |
| `gamepad` | 1280 x 720 with a simulated standard gamepad. Each scenario action presses its button or tilts its stick. Runs when the game claims `gamepad` or has a valid gamepad binding.    |

The phone and gamepad profiles are one more visit each of the check page
(`/devices/phone`, `/devices/gamepad`): the same staged visit as the
scenario's, with the game opened as `?check=phone` or `?check=gamepad`. They
run after the safe-area stage (stage order: departure, results, social,
keys, safe area, devices, avatars, party).

A game without a scenario (boot only) gets every control pressed in turn
instead; open with `?check`, it should go straight to play so the controls
are showing.

Results land in `check.json` under `devices` (`declared`, `notes`,
`profiles.desktop|phone|gamepad`) with `.check/screenshot-phone.png` and
`.check/screenshot-gamepad.png`. **Each device you claim must pass.**
A failed phone or controller visit blocks publishing with `PHONE_FAILED`
or `GAMEPAD_FAILED` respectively if `devices` includes that profile.
Failures on unclaimed phone and gamepad profiles are advisory.

Claiming `gamepad` requires at least one standard gamepad binding in
`runtime.input` and a valid gamepad binding for every action used in
`scenario.json`. Exercise at least one nonzero input, such as pressing
`interact` to start the game or tilting the stick to move. The check verifies
that the simulated controller sent each nonzero action and that the runtime
delivered it to the game. Assigning actions directly with `session.action`
skips that path and fails the gamepad check. Try the menus and gameplay on
a real controller too, since the simulation only exercises scenario actions.

To make a lifecycle game's host drive devices, pass the driver to
`runCheck` (one line, see the starter's `games/lantern-tag/src/host.js`):

```js
import { deviceAct } from "@oncyber/game-runtime/device-check";
runCheck({ ..., act: deviceAct(host.session) });
```

Common findings:

| Code                                  | Fix                                                                         |
| ------------------------------------- | --------------------------------------------------------------------------- |
| `DEVICES_UNDECLARED`                  | Add `devices` to `game.json`.                                               |
| `NO_TOUCH_CONTROL:<action>`           | The scenario uses an action with no `stick-*` or `button` binding. Add one. |
| `TOUCH_MOVEMENT_LABEL`                | Keep the accessible name and a visible movement icon or caption.            |
| `TOUCH_CONTROL_HIDDEN:<action>`       | Your CSS hides the controls while the scenario needs them.                  |
| `NO_GAMEPAD_BINDING:<action>`         | Add a `gamepad` binding.                                                    |
| `NO_GAMEPAD_BINDINGS`                 | Set at least one valid gamepad binding in `runtime.input`.                  |
| `GAMEPAD_ACTIONS_UNREACHABLE`         | Bind each named scenario action to a standard gamepad button or stick.      |
| `GAMEPAD_NO_ACTION`                   | Exercise at least one action with a nonzero value in `scenario.json`.       |
| `GAMEPAD_INPUT_MISSING`               | Use `bindDeviceControls` and pass `deviceAct(session)` to `runCheck`.       |
| `DEVICE_INPUT_LOST`, `CONTROL_DEAD`   | The control was pressed but the game never saw it; something covers it.     |
| `TOUCH_CONTROLS_OVERLAP`, `..._SMALL` | Too many buttons for a phone. Merge actions or restyle.                     |
| `DEVICE_CODE`                         | Remove the touch or gamepad listener; bind the action instead.              |

## Where it lives

| Path                                  | What                                                      |
| ------------------------------------- | --------------------------------------------------------- |
| `games/runtime/src/devices.ts`        | Binding names, stick and gamepad maths, `describeDevices` |
| `games/runtime/src/deviceControls.ts` | The on-screen controls and gamepad polling                |
| `games/runtime/src/deviceCheck.ts`    | `deviceAct`, the in-frame half of the device profiles     |
| `scripts/games/devices.mjs`           | The device stage of `games:check`                         |
| `scripts/games/devices.test.mjs`      | Device claims and starter bindings                        |
| `games/runtime/test/devices.test.mjs` | Tests                                                     |

## What the site does with it

The site offers a game only on devices it lists
(`frontend/features/games/interface/gameDevices.ts`). A phone or tablet needs `phone`;
a desktop needs `desktop`. On a device a game doesn't list:

-   the lobby's Explore panel leaves its card out;
-   the lobby doesn't prepare it ahead of a trip;
-   its page shows "isn't on phones yet" and a way back, and never loads the
    game's files (`GameDeviceGate.tsx`).

So a game reaches phones by adding `phone` to `devices`, which the check
only accepts once the phone run passes.

## Today

Ace declares all three devices and passes all three. Its stick shows on
every screen (it walks the arrival and steps through menus), the shot
buttons and Pause during play, and OK in menus; all of it hides while Ace
leaves for the lobby. Garden declares
desktop and gamepad; its touch controls are still drawn by its own UI page,
so its phone run is reported as failing and not claimed.

Not built: look and pinch gestures as bindings, a landscape phone profile,
and a headset profile.
