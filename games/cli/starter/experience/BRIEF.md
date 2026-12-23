# Brief: %NAME%

## Game

A small hangout, not a game: a rooftop at sunset with a big twisted
sculpture on a plinth in the middle. Friends come up together as their
Oncyber avatars, walk around, and watch the golden hour run down on a sign
in the corner. There are no rounds, no score and no results: "format" is
"world".

## Players

One to eight, all on the same rooftop. Each member sees the others as their
avatars, moving where they walk (the page relays poses). The golden hour is
read from the clock, so everyone sees the same sun without sending anything.

## Formats

-   1 to 8 players: Hang out (the only option, the same at every size).
-   The party statement is `shared`: the roof is one place for everyone.
-   Late, dropped and extra players: someone who comes late steps onto the
    same roof; someone who drops simply goes; nobody waits for a seat.

## Arrival

A visitor from the lobby stands on the roof facing the sculpture, crouched
in the lobby's last view, and stands up when the page reveals the place.
They can walk, run, jump and look around at once; there is nothing to
start. A direct visit sees a title card first ("Step onto the roof", or E).
game.json says "arrival" is walkable.

## Devices

Desktop, phone and gamepad. Use Left and Right to turn. Walk with W A S D, Up and Down, the touch stick,
the left stick. Jump: Space, the Jump button, A. Run: Shift, the Run
button, the right trigger. Look: drag, or the right stick. Interact (E, Go,
X) only steps past the title card. A second jump before landing flips.
Arrive in third person and switch views with Q, right stick press or
Switch camera in More. Use View on hosts without menu support.

## Interface

Drawn from the sunset: dusk plum surfaces, sun gold for buttons and the
timer, a rose for the last light, cream for words. The typeface is Cinzel,
like a carved rooftop sign. The one icon is the sun sinking behind a
skyline; on the sign it sinks as the golden hour runs out. The sign pops
when the light changes phase (golden hour, last light, next golden hour).

## Kits

The avatar kit draws everyone as their avatars, with name tags and the
arrival pose; the Avatar button asks the page for its picker. A visitor
with no avatar is a pale figure in a red hat, made in code. The avatars'
idle, walk, run, jump and flip come from the lobby. src/motion.js supplies
stand-in clips when the host has none. The locomotion kit does
the walking, the camera and the arrival framing. The models kit loads the
sculpture (public/models/sculpture.glb, made by a script for this place).
The UI kit's motion helpers move the sign; its shelf gives Cinzel.

## Sound and pausing

A soft wind-and-city bed, and a three-note chime when the golden hour
begins and ends, all synthesised into the SDK's one output. The page owns
volume and mute. One pause path (sessionPausing): a hidden tab or the
page's menu suspends the visitor's own view.

## Leaving and results

The Lobby button and the page's own button go through the departure: the
visitor stands in third person, the interface hides and the roof fades to
black around the avatar. There are no results.

## Saved data

None.

## Inspect

`screen`, `position` and `arrival` (the standard three), `golden` (the sun
is up), `goldenLeft` (seconds left of the current phase) and `sculpture`
(the scene is built).

## Bot

bot.json walks forward from the arrival, then left, up and right around
the sculpture, jumps, and checks it is still standing on the roof with the
sculpture there. scenario.json is the lifecycle half: a lobby arrival,
standing up, a walk.
