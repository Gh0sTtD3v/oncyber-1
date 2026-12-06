# Brief: Crane Valley

<!--
Fill this in before writing any game code. `pnpm games:new <id>` copies it to
games/<id>/BRIEF.md. `pnpm games:check <id>` fails while a section is empty
or still says TODO, and holds the Inspect section against the running game.
Rules and the definition of done: docs/games/good-game.md.
Text inside comments like this one is guidance and is ignored by the check.
-->

## Game

Fly a small floatplane up a Japanese valley at golden hour, from a lake
jetty through a gorge, over rice terraces, a riverside village with a
pagoda, a shrine's path of red gates and a bamboo wood, then over a pass
above a sea of clouds. Paper cranes hang in strings along the way; fly
through them to catch them and they follow the plane. The flight ends at the
end of the valley (about two minutes); the score is the cranes caught and the
time. "format": "match".

The flight is on rails with freedom: the plane follows the valley's route
(`src/route.js`, a centripetal Catmull-Rom spline with frames) and the player
steers and climbs inside a corridor with soft walls, banks into turns and
boosts on a charge (`src/flight.js`). Everything comes from one seed: the
land carved round the route (`src/land.js`, `src/terrain.js`), the village
and shrine (`src/village.js`), about twenty thousand trees in three levels
of detail (`src/trees.js`, `src/scatter.js`), the cranes, clouds and leaves.
It draws with three.js's WebGPURenderer and a painterly look of its own
(`src/look.js`, all TSL: MSAA, tinted ambient occlusion, sun shafts, bloom, a
warm grade and a Kuwahara paint filter, a zoom blur at speed), WebGL2 with
`?renderer=webgl`.

## Players

One pilot. In a party each member flies their own flight from their own
jetty; flying together over the match channel is not built yet.

## Formats

- 1 player: Fly the valley (`solo`).
- 2 players: Fly the valley, each on their own.
- 3 players: Fly the valley, each on their own.
- 4 players: Fly the valley, each on their own.
- 5 to 8 players: Fly the valley, each on their own.
- Late, dropped and extra players: a late member starts their own flight
  from the jetty; a member leaving stops nothing, since every flight is
  solo.

## Arrival

The game opens on its own screen ("arrival": { "walkable": false }): a
direct visit sees the title card, a visit from the lobby opens at the jetty
with the plane on the water. Flying is chosen with Fly (or E); the plane
takes off from the lake. Leaving a flight or finishing one returns to the
jetty.

## Devices

Desktop, phone and gamepad. Keyboard: A D or Left Right to steer, W S or Up
Down to climb and dive, Space or Shift to boost, C to change camera, R to
fly again, E to confirm, Backspace to go back. Touch: the stick steers and
climbs, a Boost button, OK to confirm. Gamepad: left stick flies, A boosts.
The HUD (cranes caught, time, boost charge) sits inside the page's safe
areas.

## Interface

Not yet its own. The title card, the HUD and the results card are built
from the UI kit's plain elements, Oncyber's own look, which the check warns
about (`UI_PLAIN`). An interface drawn from the valley is owed
(docs/games/interface.md).

## Kits

No avatar or locomotion kit: the pilot is part of the plane and nobody
walks. The look kit's `splitShadow` gives the cascaded sun shadows; the
painterly look is the game's own (`src/look.js`). The cards and HUD follow
the games UI kit's tokens.

## Sound and pausing

All sound is synthesised (`src/sound.js`): the engine's pulse, the wind, a
bell for each crane, the finish, and an original generative score in the yo
scale, into the runtime's one output, `connectGameAudio`. A solo flight
suspends on a hidden tab, the page's menu or typing (`sessionPausing`). No
loading screen of its own: progress goes to the page.

## Leaving and results

Leave flight and Jetty return to the jetty; Lobby leaves through the
departure from the jetty. A finished flight reports exactly one result (the
cranes and the time); a flight left early is abandoned.

## Saved data

Nothing.

## Inspect

`screen`, `position`, `arrival`, `phase` (idle, flying, done), `distance`,
`progress`, `zone`, `cranes`, `cranesTotal`, `time`, `finished`, `speed`,
`boost`, `drawCalls`, `triangles`.

## Bot

bot.json presses E twice (title, jetty) and holds Up then Right: the plane
takes off and flies the valley. The results check plays a short flight with
`autoplay`, the autopilot steering for the cranes.
