# Brief: Exchange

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

A trading floor for Jack Butcher's exchange (jack.art/exchange): a white
hall with a big board, a trading post with a screen per market, a ticker
round the walls, a giant Credit and the Balance's columns. Every screen is
live market data, and every screen is used together: what one visitor
picks, everyone sees. There are no rounds; "format" is "world".

## Players

<!-- Who plays at once, and against whom. Say what one player alone plays:
     every game keeps a solo path. The page puts a party in a room of its
     own; the game reads who is there from the trip (enter()'s
     continuity.trip, then party(trip)): its roster, the host, who dropped.
     Members play each other over the match channel (createPartyLink).
     docs/games/party.md. -->

One to thirty-two walk the same hall. Alone, a visitor has the whole
floor: every screen works the same with nobody else there. Everyone in the
room shares one set of screens (shared.js): the market shown, the page of
listings, the Credit picked out, the Statement being built, the amount on
the Balance screen and the activity filter. The last change wins and
travels over the room's relay (`net`).

## Formats

<!-- What you offer a party of 1, 2, 3, 4 and 5 to 8, and what late, dropped
     and extra players get. Write the same in game.json "party": "formats"
     ([{ id, label, sizes }], every size from 1 to 8 covered), "solo" (the
     format that needs nobody else, offered at every size), "play" (one two
     members start together), and a sentence each for "late", "dropped" and
     "extra". docs/games/party.md. -->

-   1 player: Share the floor (the whole hall, alone).
-   2 players: Share the floor.
-   3 players: Share the floor.
-   4 players: Share the floor.
-   5 to 8 players: Share the floor.
-   Late, dropped and extra players: a late arrival walks onto the floor as
    it is, with the screens as the others left them. Someone who drops
    leaves; what they picked stays for everyone. There are no seats, so
    there are no extra players.

## Arrival

<!-- Where a visitor from the lobby stands and what they can walk to, how
     they choose to start ("start the game" is a choice, never automatic),
     and where leaving a match puts them (back here). The lobby's last view
     arrives in enter() (continuity.arrival: { from: "lobby", view }); a
     direct visit ({ from: "direct" }) is the only one that sees a title
     screen. game.json says "arrival": { "walkable": true }.
     docs/games/contract.md, docs/games/locomotion.md. -->

A visitor from the lobby stands in front of the big board, in the lobby's
last view (the locomotion kit's arrival helper), crouched, and stands up
when the page reveals the hall. A direct visit sees the title card first.
They can walk the whole hall, run, jump and look around. E (or the Look
closer button) frames the nearest screen; walking steps back. A click on a
screen uses it. `?look=<screen>` arrives looking at one screen.

## Devices

<!-- The devices game.json "devices" claims (desktop, phone, gamepad) and,
     for each action in "runtime.input", its keyboard, touch and gamepad
     binding. Escape, Enter, NumpadEnter and M are the page's: bind none of
     them. Say where the HUD sits: inside the page's safe areas
     (--oncyber-safe-*), on a phone too. docs/games/keys-focus.md,
     docs/games/devices.md, docs/games/safe-area.md. -->

Desktop and phone. Keyboard: W A S D or arrows walk, Shift runs, Space
jumps, E looks closer, Backspace steps back; G waves, B dances, V sits;
drag to look; click a screen to use it. Touch: the runtime's stick, Jump, Run and Look buttons, drag to
look, tap a screen to use it. A gamepad walks and looks (left and right
sticks, A jumps, X looks closer) but cannot press a screen, so it is not
claimed. Escape, Enter, NumpadEnter and M are the page's. The game adds no
buttons of its own: the page's bar has the way back to the lobby, and the
HUD (notices top centre, the hint at the bottom) sits inside the page's
safe areas.

## Kits

<!-- Which kits the game uses, or why not: the avatar kit (other people as
     their Oncyber avatars, the arrival pose), the locomotion kit (walk, run
     and jump as in the lobby, the arrival camera) and the UI kit (menus).
     docs/games/avatar-kit.md, docs/games/locomotion.md, docs/games/ui-kit.md. -->

The avatar kit draws the visitor and everyone in the room as their
Oncyber avatars, with the arrival pose, the lobby's own walk, run and
jump clips and its emotes (the kit's motion/locomotion.json and
emotes.json). The locomotion kit walks, runs,
jumps and frames the camera as the lobby does. The UI kit styles the title
card and the HUD; the screens in the hall are drawn on canvases in the
exchange's own look.

## Sound and pausing

<!-- All sound goes through the SDK's one output (connectGameAudio); the
     page owns volume and mute. One pause path (sessionPausing): say what
     suspends alone (a hidden tab, the page's menu, typing) and that a match
     between people never does. docs/games/sound.md,
     docs/games/loading-and-pausing.md. -->

All sound goes through the SDK's one output: the hall's air and a low
hum, a tick for a press on a screen and a note for stepping up to one. The
page owns volume and mute. The hall is shared, so it never suspends: a
hidden tab or the page's menu holds the clock, and the room goes on.

## Leaving and results

<!-- Where a finished or abandoned match returns to (the arrival), how the
     visitor leaves for the lobby (through the departure, from the arrival
     state), and what one finished match reports: exactly one result.
     docs/games/departure.md, docs/games/results.md. -->

The Lobby button and the page's own way out start the departure: the
hall fades to black around the standing avatar, which the lobby takes over.
There are no matches, so nothing is reported.

## Saved data

<!-- The keys the game saves, each with its scope (visitor, party, game),
     declared in game.json "saved"; or "Nothing". Never sound settings or
     results. docs/games/saved-data.md. -->

Nothing.

## Inspect

<!-- The facts the game's host hands exposeInspect(), each in backticks.
     Always `screen` ("title", "arrival", "menu", "match" or "results"),
     `position` ([x, z] in metres) and `arrival` (from describeArrival).
     Add what a check needs to know the game works: the score, the phase,
     who won. -->

`screen` ("title" or "arrival"), `position` ([x, z]), `arrival` (from
describeArrival), `came`, `standing`, `walked`, `feed` ("live", "sample"
or "none"), `screens` (how many are drawn), `focus` (the screen looked
at), `looking`, `near` (the screen E would look at), `tab`, `basket` (Credits in the
shared Statement), `clicks`, plus the avatar kit's facts.

## Bot

<!-- How bot.json plays one match through declared input: which actions it
     presses to walk, to start, to play and to leave, and how long a match
     takes. scenario.json is the other half: the lifecycle scenario the
     contract check plays frame by frame. -->

bot.json walks forward from the arrival, presses E to look at the board,
waits until `focus` is "board", walks to step back, and leaves.
scenario.json is the contract check's half: it waits until the visitor
stands, checks the hall booted with its fifteen screens and a feed, walks,
looks closer with E and steps back.
