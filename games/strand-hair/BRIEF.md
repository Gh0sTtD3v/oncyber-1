# Brief: Strand Hair

## Game

A lab with one figure in it, wearing strand hair: sixteen thousand strands,
each drawn as its own thin ribbon in one instanced draw, thinned as the
camera steps back so the hair costs only what it shows. The visitor turns
round the figure, comes close or steps back, changes the hair's colour and
grows it again in another cut. Nothing is won and nothing ends: it is a
world to look at, so "format" is "world".

## Players

One visitor at a time looks at the figure; there is nobody to play against.
Alone, the visitor has the whole lab. In a party, each member has their own
view of the same figure; looking together is not built.

## Formats

-   1 player: "Look on your own", the lab.
-   2 players: the same, each on their own.
-   3 players: the same, each on their own.
-   4 players: the same, each on their own.
-   5 to 8 players: the same, each on their own.
-   Late, dropped and extra players: someone arriving late gets their own
    view like everyone else; someone dropping changes nothing for the
    others; nobody is ever extra, since nobody waits.

## Arrival

The visitor arrives as the camera, three-quarters round the figure and a
little above its head, and can turn, come close and step back at once.
There is no body of theirs to walk or stand up ("avatars" in game.json says
why) and no round to start, so there is no title screen and nothing starts
on its own: the lab is the arrival.

## Devices

Desktop, phone and gamepad.

-   `left`, `right` (turn round the figure): A and D or the arrow keys; the
    touch stick; the left stick or the d-pad.
-   `closer`, `further`: W and S or the arrow keys; the touch stick; the left
    stick or the d-pad.
-   `lookX`, `lookY`: a drag on the view (mouse or finger); the right stick.
-   `colour`: C; a touch button "Colour"; gamepad A.
-   `cut`: X; a touch button "Cut"; gamepad X.
-   `lobby`: Backspace; gamepad B. The Lobby button too, when embedded.

Escape, Enter, NumpadEnter and M are left to the page. The HUD (the cut and
colour, what is drawn, the buttons, a hint) sits in the corners and the
bottom middle, inside the page's safe areas; on a phone the hint gives way
to the touch controls.

## Kits

The UI kit for the HUD. Not the avatar kit: the one body in the lab is the
figure wearing the hair, and visitors are cameras. Not the locomotion kit:
nobody walks; the camera turns round the figure.

## Sound and pausing

A soft room tone from the start, a brush when the hair is grown in a new
cut and a chime when its colour changes, all synthesised and all through
`connectGameAudio`. The page owns volume and mute. One pause path
(`sessionPausing`): a hidden tab, the page's menu or typing in chat
suspends the lab, which is always looked at alone; the room tone fades out
while it is suspended. No loading screen of the game's own: it reports
progress and the page shows it.

## Leaving and results

There are no matches and no results. The Lobby button, Backspace, gamepad B
and the page's own button all leave through the departure: the interface
goes, the world turns black around the figure, and the last frame is handed
to the page from the camera as drawn.

## Saved data

Nothing.

## Inspect

`screen` is "arrival" (the lab) once entered, "leaving" while leaving.
`position` is the camera's [x, z] in metres. `arrival` is null: there is
no body of the visitor's to stage (see Arrival). `booted`, `came`, `cut` (the
cut's id), `colour` (the colour's id), `cutsChanged`, `coloursChanged`,
`strands` (in the groom), `drawnStrands` and `triangles` (drawn this
frame), `grownMs`, `distance`, `yaw`, `turned`, `zoomed`, `closeUp`,
`leaving` and `backend` ("webgpu" or "webgl2").

## Bot

bot.json waits for the lab, holds `right` to turn round the figure and
expects `turned`, holds `closer` and expects `zoomed`, presses `colour` and
`cut` and expects each to have changed once, then steps back and turns the
other way, about ten seconds in all. scenario.json plays the same through
the lifecycle frame by frame and checks the cut and colour ids.
