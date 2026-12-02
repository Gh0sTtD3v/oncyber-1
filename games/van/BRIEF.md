# Brief: Road Van

<!--
Fill this in before writing any game code. `pnpm games:new <id>` copies it to
games/<id>/BRIEF.md. `pnpm games:check <id>` fails while a section is empty
or still says TODO, and holds the Inspect section against the running game.
Rules and the definition of done: docs/games/good-game.md.
Text inside comments like this one is guidance and is ignored by the check.
-->

## Game

<!-- One or two sentences: what the visitor does, and what makes a round end.
     A game with matches sets "format": "match" in game.json; a world you
     only walk sets "format": "world". -->

A camper van parked by an empty road at a roadside camp, drawn in
Oncyber's toon look. Three people talk round a table inside under a
swinging lamp, one typing at an old computer; two more sit and stand by
the fire. Their mouths follow their speech, they blink, look at whoever is
talking (or at you when you come close) and their hands type, gesture and
hold mugs. The visitor walks round with their party, looks in through the
open doors with E, and talks over the page's voice and chat. There are no
rounds; "format" is "world".

## Players

<!-- Who plays at once, and against whom. Say what one player alone plays:
     every game keeps a solo path. The page puts a party in a room of its
     own; the game reads who is there from the trip (enter()'s
     continuity.trip, then party(trip)): its roster, the host, who dropped.
     Members play each other over the match channel (createPartyLink).
     docs/games/party.md. -->

One to 32 people share a camp. A party gets a camp of its own (the
page's room). One player alone walks round the van with its five
residents; with others, everyone sees each other's avatars and talks with
the page's voice and chat. Nobody plays against anybody.

## Formats

<!-- What you offer a party of 1, 2, 3, 4 and 5 to 8, and what late, dropped
     and extra players get. Write the same in game.json "party": "formats"
     ([{ id, label, sizes }], every size from 1 to 8 covered), "solo" (the
     format that needs nobody else, offered at every size), "play" (one two
     members start together), and a sentence each for "late", "dropped" and
     "extra". docs/games/party.md. -->

-   1 player: Hang out at the van alone, with the five residents.
-   2 players: Hang out at the van together.
-   3 players: Hang out at the van together.
-   4 players: Hang out at the van together.
-   5 to 8 players: Hang out at the van together.
-   Late, dropped and extra players: a late member walks up to the camp
    as it is; a dropped member's avatar leaves; there are no seats to
    fill, so nobody is extra.

## Arrival

<!-- Where a visitor from the lobby stands and what they can walk to, how
     they choose to start ("start the game" is a choice, never automatic),
     and where leaving a match puts them (back here). The lobby's last view
     arrives in enter() (continuity.arrival: { from: "lobby", view }); a
     direct visit ({ from: "direct" }) is the only one that sees a title
     screen. game.json says "arrival": { "walkable": true }.
     docs/games/contract.md, docs/games/locomotion.md. -->

From the lobby the visitor arrives crouched where the lobby's camera left
them, on the road side of the van with the open back doors ahead, and
stands once the page says entered. A direct visit sees the title card
first ("Walk to the van"). They walk anywhere round the van and the camp;
the van itself is solid. E near the back or sliding door looks in: the
camera moves inside to the table, as a photo of the van would frame it;
walking or E steps back. Leaving fades the camp to black round the
avatar.

## Devices

<!-- The devices game.json "devices" claims (desktop, phone, gamepad) and,
     for each action in "runtime.input", its keyboard, touch and gamepad
     binding. Escape, Enter, NumpadEnter and M are the page's: bind none of
     them. Say where the HUD sits: inside the page's safe areas
     (--oncyber-safe-*), on a phone too. docs/games/keys-focus.md,
     docs/games/devices.md, docs/games/safe-area.md. -->

desktop and phone. Keyboard and mouse: W A S D or arrows to walk, Shift
to run, Space to jump, drag to look, E to look in, G wave, B dance, V
sit. Phone: the page's stick, drag to look, and Look in, Jump and Run
buttons. It draws with WebGPU where the browser has it and falls back to
WebGL2.

## Kits

<!-- Which kits the game uses, or why not: the avatar kit (other people as
     their Oncyber avatars, the arrival pose), the locomotion kit (walk, run
     and jump as in the lobby, the arrival camera) and the UI kit (menus).
     docs/games/avatar-kit.md, docs/games/locomotion.md, docs/games/ui-kit.md. -->

The avatar kit (the visitor, the party's avatars, the residents'
procedural figures with their faces, look and hands), the locomotion kit
(walking and the follow camera, the lobby's arrival), the UI kit (the
title card and the chips) and the look kit's WebGPU version (one surface
shader, ink from object IDs, bloom, the look's light levels).

## Sound and pausing

<!-- All sound goes through the SDK's one output (connectGameAudio); the
     page owns volume and mute. One pause path (sessionPausing): say what
     suspends alone (a hidden tab, the page's menu, typing) and that a match
     between people never does. docs/games/sound.md,
     docs/games/loading-and-pausing.md. -->

A crackle by the fire and the room tone come through the SDK's one audio
output (connectGameAudio); the page owns volume and mute. A solo visit
suspends when the page pauses it; with a party it keeps running.

## Leaving and results

<!-- Where a finished or abandoned match returns to (the arrival), how the
     visitor leaves for the lobby (through the departure, from the arrival
     state), and what one finished match reports: exactly one result.
     docs/games/departure.md, docs/games/results.md. -->

No results: it is a world. Leaving fades the camp to black around the
avatar standing in third person, and hands the page the departure shot.

## Saved data

<!-- The keys the game saves, each with its scope (visitor, party, game),
     declared in game.json "saved"; or "Nothing". Never sound settings or
     results. docs/games/saved-data.md. -->

None.

## Inspect

<!-- The facts the game's host hands exposeInspect(), each in backticks.
     Always `screen` ("title", "arrival", "menu", "match" or "results"),
     `position` ([x, z] in metres) and `arrival` (from describeArrival).
     Add what a check needs to know the game works: the score, the phase,
     who won. -->

`screen` ("title" or "arrival"), `position` ([x, z]), `arrival` (from
describeArrival), `came`, `standing`, `walked`, `looking` (looking in
through a door), `near` (the door E would look in at, or ""), `people`
(residents drawn), `talking` (residents speaking now), `leaving`, plus
the avatar kit's facts.

## Bot

<!-- How bot.json plays one match through declared input: which actions it
     presses to walk, to start, to play and to leave, and how long a match
     takes. scenario.json is the other half: the lifecycle scenario the
     contract check plays frame by frame. -->

bot.json walks forward from the arrival toward the van, presses E to
look in, waits until `looking` is true, walks to step back and waits
until `looking` is false. scenario.json is the contract check's half: it
waits until the visitor stands, checks the camp booted, and walks.
