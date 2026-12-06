# Party Plaza

## The fantasy

A sunny party plaza on a summer afternoon. You walk up a sand path, under a
steel arch heaped with balloons, into a round plaza where six big screens
stand in coloured frames. In front of each screen is a stage. Step on one
and you are in its next round, with whoever else stepped on: jump a
sweeping bar, stand on the right colour, grab falling gems, press when the
lamp says go, dodge what drops from the sky, pump a balloon until it pops.
Up to 200 people share the plaza; everyone not playing watches the rounds
going on around them.

## The palette

`src/palette.js`, nothing else. Light bases for big surfaces (cream stages,
pale sand, soft grass) and saturated accents for what matters: coral, sun,
leaf, sky, grape, with pink and teal in the balloons. A painted sky from a
saturated blue to a pale horizon, with flat toon clouds. Stepped,
subdivided cube shapes and candy-pastel tones borrowed from Oncyber's
Surprise Land sit among the party props.

## The hero view

From the spawn on the path: the sand path leading under the balloon arch,
the bell and bunting, the screens' coloured frames on the far side of the
plaza, round trees either side, people walking in and out.

## Budget

| What       | Target                                                              |
| ---------- | ------------------------------------------------------------------- |
| Download   | under 3 MB (no models, no textures, no fonts beyond the UI kit)     |
| Draw calls | under 100 in the busiest view (plaza ~40, arenas ~8 each, crowd ≤3) |
| Triangles  | under 500k on desktop, 150k on a phone                              |
| Avatars    | 200 in at most 3 draws, a few hundred triangles each up close       |
| Frame      | 120 fps on a recent laptop, 60 fps on a mid-range phone             |
| Hitches    | none over 2x the median in the first 10 s (everything prewarmed)    |

## Multiplayer

The plaza is one room (`page.room`, `page.peers: 200`). Poses travel ten
times a second; one small packet per visitor at most every 0.3 s carries
booth announcements (from each booth's host, the smallest id on its stage)
and round events. Every mini game is a pure function of its seed and the
round's clock, and each player simulates only themself against it, so no
server simulation is needed and nobody waits on a fast channel. See
`src/minigames/contract.js` and `src/booth/director.js`.

## Game

Walk a round party plaza with up to 200 people and play quick mini games
at six booths. Step on a booth's stage and you are in its next round
(up to eight seats; the earliest arrivals sit first, and who just played
goes to the back of the line): Spin Sweep (jump the bar), Tile Tumble
(stand on the sign's colour), Gem Shower (grab gems, dodge spiky balls),
Quick Draw (press on green, not on a fake), Shadow Drop (get out from
under the shadows), Pump Pop (pump your balloon, stop on red). Each
round runs 15 to 40 seconds and ends on a podium on the booth's screen.
"format": "world".

Everything is built in code from seeds: the plaza (`src/plaza/`), the
crowd (`src/crowd/`, every visitor one instance of three shared meshes,
animated in the vertex shader) and each arena (`src/minigames/`). It
draws with three.js's WebGPURenderer and the look kit's WebGPU look (TSL
toon materials, ink, bloom, MSAA, split shadows), WebGL2 with
`?renderer=webgl`.

## Players

1 to 200 in one room. Booths seat 1 to 8; nobody waits on anyone to
start, and a booth with one person on it plays a round alone.

## Formats

-   1 player: the plaza (`solo`), alone or with whoever is there.
-   2 to 8 players: the plaza, together: a party walks in as a group and
    plays the booths with everyone else.
-   Late, dropped and extra players: game.json's `party` says each; a late
    member arrives on the plaza as it is, a dropped one's round goes on.

## Arrival

Walkable ("arrival": { "walkable": true }): visitors appear on the sand
path facing the arch, with the plaza and its screens ahead. The plaza
draws its own party characters ("avatars": { "others": "other" }), so
there is no Oncyber avatar to stand up.

## Devices

Desktop, phone and gamepad. Keyboard: W A S D or the arrows to walk,
Shift to run, Space to jump, E for a game's action (Press, Pump), drag to
look. Touch: the stick walks, Jump and Action buttons, drag to look.
Gamepad: left stick walks, right stick looks, A jumps, X is the action.
The HUD sits in the page's safe areas; the round card takes the top left
so the booth's big screen stays clear.

## Interface

Not yet its own. The HUD wears the UI kit's plain look, Oncyber's own. An
interface drawn from the plaza is owed (docs/games/interface.md).

## Kits

The look kit (`@oncyber/kit-look/webgpu`), the locomotion kit's follow
camera, the UI kit for the HUD. No avatar kit: the crowd is the game's own.

## Sound and pausing

All sound is synthesised (`src/sound.js`) into `connectGameAudio`. Alone
in a round, a hidden tab, the page's menu or typing suspends the session;
otherwise the plaza goes on and catches up (`sessionPausing`). Loading
progress goes to the page; the first frame shows the plaza and the
arenas appear on their stages as their shaders finish compiling.

## Leaving and results

Leaving is the page's: walk away or use its menu. Rounds are the plaza's
own; standings show on the booth's screen, and no match result is sent.

## Saved data

Nothing.

## Inspect

`screen` ("arrival" on the plaza, "match" in a round), `position`,
`arrival` (the runtime's arrival facts while the lobby's view is on), `place`
(the plaza's own screen), `booted`, `walked`, `standing`, `people`, `arenas`
(how many are warmed and on their stage), `booths` (each booth's phase),
`playing` (the booth the visitor is in, or -1), `crowd` and `plaza`
counts.

## Bot

bot.json walks straight up the path and across the plaza (a stage's
rim is steps, so no jump is needed) until it stands on a stage (`zone` is "stage"): visitors arrive
2.2 m to one side of the path's centre, and straight ahead from either
side is a booth.
`?autoplay&booth=N` walks to booth N and plays it; `?bots=N` adds N
local players through an in-memory room.
