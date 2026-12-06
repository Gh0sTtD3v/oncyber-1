# Brief: Loop Rally

## Game

Race a neon car round an elevated track that loops, banks and rolls over a
night city, against five CPU cars, for three laps. Boost pads and drift boosts make
the speed; a loop taken too slowly drops you off. The race ends when you cross
the line after the last lap. "format": "match".

Everything is built from seeds: the track (`src/track.js`, a closed spline with
hills, banked curves and loop-the-loops), the city around it (`src/city.js`)
and the cars (`src/car.js`, cyberpunk wedges from five families). "New track"
and "New car" in the garage roll new ones.

Every car is a tumble body (`src/physics.js`): four sprung wheels against the
track, drive and grip as impulses, walls and the road as colliders. It draws
with three.js's WebGPURenderer and the look kit's WebGPU look (TSL materials,
ink, bloom, MSAA, near/far shadows), WebGL2 with `?renderer=webgl`. The city
is the notnyc kitbash (loaded by URL from `cyber.mypinata.cloud`, one
InstancedMesh per part, turned in quarter turns on a seeded grid) with towers
built from the kit's own facade textures between them.

## Players

One player races five CPU cars. In a party, each member races their own race
against the CPU from their own garage; racing each other over the match
channel is not built yet.

## Formats

- 1 player: Race the CPU (`solo`).
- 2 players: Race the CPU, each on their own.
- 3 players: Race the CPU, each on their own.
- 4 players: Race the CPU, each on their own.
- 5 to 8 players: Race the CPU, each on their own.
- Late, dropped and extra players: a late member starts their own race from
  the garage; a member leaving stops nothing, since every race is solo.

## Arrival

The game opens on its own screen ("arrival": { "walkable": false }): a direct
visit sees the title card, a visit from the lobby opens in the garage on the
visitor's car at the start line. Racing is chosen with Race (or E); leaving a
race or finishing one returns to the garage.

## Devices

Desktop, phone and gamepad. Keyboard: W or Up to drive, S or Down to brake, A
D or Left Right to steer, Shift or Space to drift, R to get back on the track,
C to change camera, E to confirm, Backspace to go back, T for a new track.
Touch: the stick steers, Gas, Brake and Drift buttons, OK to confirm; drag the
garage view to turn it. Gamepad: left stick steers, right trigger or A drives,
left trigger brakes, the bumpers or X drift, Y resets, B goes back. The HUD
sits inside the page's safe areas; on a phone the speed moves to the top
right, clear of the controls.

## Interface

Not yet its own. The title card, the HUD and the results card are built
from the UI kit's plain elements, Oncyber's own look, which the check warns
about (`UI_PLAIN`). An interface drawn from the track is owed
(docs/games/interface.md).

## Kits

The look kit (`@oncyber/kit-look`): the toon look with ink, bloom and SMAA.
The UI kit for the cards and HUD. No avatar or locomotion kit: racers are cars,
and nobody walks.

## Sound and pausing

All sound is synthesised (engine, tyres, wind, beeps, boost, bumps, fanfare)
into the runtime's one output, `connectGameAudio`. A solo race suspends on a
hidden tab, the page's menu or typing (`sessionPausing`). No loading screen of
its own: progress goes to the page.

## Leaving and results

Leave race and Garage return to the garage; Lobby leaves through the departure
from the garage. A finished race reports exactly one result (every racer
ranked); a race left early is abandoned.

## Saved data

Nothing.

## Inspect

`screen`, `position`, `arrival`, `phase` (countdown, racing, finished),
`place`, `lap`, `laps`, `speed`, `airborne`, `inLoop`, `finished`, `track`,
`loops`, `racers`.

## Bot

bot.json presses E twice (title, garage) and holds W: the race starts after
the countdown and the car drives. The results check plays a one-lap race with
`autoplay`, the CPU driving the player's car.
