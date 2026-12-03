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
