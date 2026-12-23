# Café Terrace at Night

Van Gogh's _Café Terrace at Night_ (September 1888) as a place you can walk
into with other people: the Place du Forum in Arles and the old town around
it, built from real map data and painted in his hand. Route: `/cafe-terrace`.

You arrive at his easel, looking at what he painted. The first step hands the
camera to an ordinary third-person follow; **V** (or the eye button) brings
the easel back.

## How it plugs into Oncyber

| Part                     | Where                                       | Notes                                                                                                                                                                                                       |
| ------------------------ | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Page                     | `pages/cafe-terrace.tsx`, `CafeTerrace.tsx` | Renders straight into the app with the shared `ExperienceShell` (header, back, chat, dock).                                                                                                                 |
| Lobby travel             | `utils/lobbyDestinationBridge`              | Reports progress, signals `prepared` after shaders are compiled and the first frame is drawn, holds its frame loop until the lobby admits it. `pageProps.lobbyWorld` tells `_app` the page prepares itself. |
| Multiplayer, chat, voice | `room.ts`                                   | One native `cyber` room (`oncyber-cafe-terrace-v1`) on the arena: presence and poses at 10 Hz, chat on the room's chat channel, WebRTC voice with distance falloff.                                         |
| Avatars                  | `world/avatar.ts`, `world/peers.ts`         | Your saved avatar (or the lobby's current choice) and every visitor's VRM, with the lobby's motion pack.                                                                                                    |
| Publishing               | `destination.ts`                            | A card that leads the first page of the curated feeds, so it shows on the landing page and in the lobby's Explore panel.                                                                                    |

## The world (`world/`)

The painting is the material. Everything comes from one museum photograph of
the canvas (Kröller-Müller Museum, public domain), prepared by
`scripts/cafe-terrace/build-textures.cjs` into
`public/worlds/cafe-terrace/paint/`:

-   **The canvas, projected.** From the easel, the painting is projected back
    onto the scene's real walls, ground, trees and sky, so that view is the
    canvas. A depth map rendered once from the easel keeps the paint on the
    surfaces Van Gogh could see. When you step away, paint that only glanced
    along a surface and sky that fell on roofs give way to the grown textures.
-   **No cut-outs.** The painting's people and furniture are real 3D. The
    canvas has them painted out: the boards, wall and cobbles behind them are
    grown back from the paint around each hole, with that surface's own
    strokes. The bentwood chairs and marble tables stand where Van Gogh painted
    them (each foot is read off the canvas and followed down to the floor from
    the easel), in his colours, and VRM townsfolk sit and stand where he painted
    his people.
-   **Real doors.** The doors the canvas shows open: the corner house's lit,
    red-framed doorway at the left edge is an apothecary (counter, faience jars,
    show globes, the pharmacist), and the café's orange door leads into its
    saloon, which runs on through the party wall behind the terrace
    (`heroRooms` in `terrace.ts`; rooms in `cafes.ts`).
-   **Your print's colours.** The photograph keeps the brushwork. Its colour is
    matched, area by area, to the reproduction the easel is fitted to
    (`scripts/cafe-terrace/data/reference.png`, not committed).
-   **Impasto on the cobbles.** Light strokes stand up and dark ones sit low,
    so the ridges catch the gaslight from the side it comes from.
-   **Grown textures.** For everything the canvas does not show, clean patches
    of it are grown into seamless tiles by image quilting and laid at the size
    the canvas shows them.

-   **Street life.** `town.ts` also hangs geranium window boxes, painted shop
    signs on iron brackets, laurel and oleander pots by the doors, and washing
    strung across narrow streets (each line raycast to the house opposite and
    stretched to fit). Benches stand under the square's plane trees; both ends
    are seats. All of it is instanced per 90 m cell and drawn only within 125 m;
    variants are one geometry with a per-instance colour, not separate meshes.
-   **Performance.** Every tree in the woods is one instance of a single lump
    in one mesh (one draw call); within about 260 m, 220 m chunks swap in the
    full crowns and hide those trees' lumps. Chimneys are instanced in 320 m
    cells so the ones behind you are culled. A frame is about 100–160 draw
    calls and 0.9–1.2 million triangles, from 1.3–1.6 million before.
-   **`trees.ts`** Trees with brown trunks, limbs and drooping sprays of leaves:
    each spray a curved ribbon fixed to the crown, wearing a leaf texture
    painted at load (dark greens under long lighter strokes). Trunks and limbs
    never move; only the tips of the sprays stir. Used for the square's plane
    trees and the near woods; far woods stay single lumps.
-   **`land.ts`** Ground (two grids, fine in town and coarse outside), the river,
    the sky dome, the trees (plane trees in town, then round,
    cypress and a cheap far tier in the woods, about 9,000 instances), and the
    drifting petals (one mesh placed in the vertex shader).
-   **`terrace.ts`** The subject of the painting, placed by hand on the real
    café's footprint, plus instanced lanterns, tables, chairs and figures for
    the whole town. It also holds the easel camera and the star positions read
    off the canvas.
-   **`paint.ts`** Loads the brush textures and holds what every material
    shares: sampling them, brush relief for flat-coloured things, the
    night/gaslight palette, moonlit form shading and night haze. One 1024² map bakes the 418
    street lamps (red), the ground height (green) and how built-up a spot is
    (blue, read by the ground as the shadow at the foot of walls), so lamps cost
    one texture read, not one light each.
-   **`avatar.ts`** `paintAvatar` replaces every VRM material with the same
    paint: the avatar's own colours as pigment, dabs anchored to the bind pose,
    and a dark-blue contour where the form turns away.
-   **`post.ts`** One full-screen pass: outlines, canvas weave, a vignette and a
    little bloom, all of which stand down at the easel. Phones skip the bloom.
-   **`cafes.ts`** Cafés you can walk into. `planCafes` picks house fronts that
    look onto the square with open ground in front and room behind (six today).
    For each, a doorway is cut in the façade (`town.ts` splits that wall,
    the collider leaves a gap) and a room is built inside: walls, floor,
    ceiling, a bar with bottles, hanging lamps with halos, a billiard table
    where it fits, tables with wine, an awning and pavement tables outside.
    The rooms follow Van Gogh's _Night Café_ (red walls, green ceiling, yellow
    boards), with three other colourings. One mesh for all of it; furniture
    joins the town's instanced tables and chairs. Seated patrons and barmen are
    the same VRM townsfolk: `Avatar.sit()` puts a figure in a fixed sitting
    pose, so a seated person costs nothing per frame.
-   **`npcs.ts`** The townsfolk. Ten period figures (gentlemen in top hat,
    bowler and boater, ladies in long skirts and shawls, an Arlésienne, a
    waiter, a workman, a red-bearded painter) are modelled in code by
    `scripts/cafe-terrace/build-npcs.mjs` and exported as real VRM 1.0 files to
    `public/worlds/cafe-terrace/npcs/`. Thirty of them load through the same
    avatar pipeline as visitors, so they wear the same two-tone paint and take
    the same walk clips. Each strolls a short beat under a street lantern; where
    they are is a function of the clock, so everyone sees the same people in the
    same places with no networking.
-   **`controls.ts`** Movement and camera are the lobby's
    (`features/worldControls/followControls.ts`); on top: the easel blend, and
    sitting. Every chair in town is a seat unless a townsperson or another
    visitor is on it. Within 1.35 m of a free chair an "E Sit down" sign floats
    over it in the scene (`seatPrompt.ts`; press E, or click or tap the sign); E again, walking or jumping stands you up where you were.
    Visitors see each other sit (pose code `ANIM.sit` = 5 over the room).
    Indoors the ground is the café's floor (`floorAt`), which is level with the
    highest of the room's corners and its doorstep.

Under some lanterns a yellow awning hangs over a couple of café tables, in the
spirit of the painting's own terrace. Nothing in the look is animated in the
shaders (no flicker, no moving strokes); only the trees sway and petals drift.

A frame is about 140 draw calls and 0.9 to 1.6 million triangles.

## Where the painting wins over the map

The town is the real one, and the easel view is fitted to the canvas: points
read off the painting (the awning's edge, the terrace's corners, the lantern,
the horizon) give directions from the easel, and known heights turn them into
distances along the café's real wall. The right-hand side of the canvas turns
out to be today's Hôtel Nord-Pinus and the mouth of the rue du Palais. Three
things still follow the painting instead of the map:

1. One house on the hotel's corner. On the canvas that corner, with its lit
   shop, comes about four metres further into the street than it does today
   (`PAINTED_HOUSES` in `terrace.ts`).
2. One plane tree east of the square's real row, for the branches in the top
   right (`PAINTED_TREE`).
3. Beyond the old town, the real suburbs are replaced by woods and hills.

Van Gogh's perspective is not consistent (the shop is drawn larger than its
distance allows), so the match is close, not exact.

## Rebuilding the textures

```sh
PLAYWRIGHT=/path/to/node_modules/playwright node scripts/cafe-terrace/build-textures.cjs
```

It downloads the photograph on first run and does its image work in Chrome,
so it needs Playwright and no image libraries. Put the 794 × 1000
reproduction the easel is fitted to at `scripts/cafe-terrace/data/reference.png`
to match its colours; without it the colours are only matched on average. The script holds the patch
rectangles, the cut-out outlines and the sky outline, all in percent of the
reference frame the easel camera is fitted to.

## Rebuilding the map data

```sh
node scripts/cafe-terrace/build-geodata.mjs          # from cached extracts
node scripts/cafe-terrace/build-geodata.mjs --fetch  # download them again
```

Sources and licences are in `scripts/cafe-terrace/data/README.md`. Map data ©
OpenStreetMap contributors (ODbL); elevation © IGN (Licence Ouverte 2.0).
