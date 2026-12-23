# Shapes: make things in code, and look at them

A game's things (a lantern, a crate, a tree, the yard itself) are written
as three.js code: one function that builds the thing and returns it. Code
is a few hundred bytes to download, exact to the centimetre, and changed
with one edit. What code does not give is a view of what was made.
`oncyber look` does. It draws one thing alone from six sides, beside a
visitor for scale, and says what it measured of it, in about two seconds:

```sh
npx oncyber look src/world.js createLantern
```

```
createLantern()  src/world.js
  picture    .oncyber/look/createLantern.png
             six views; the orange figure is a 1.75 m visitor; grid squares are 0.5 m; the two boldest lines cross at its origin; the arrow points to its front (+z)
  size       0.59 m wide, 2.52 m tall, 0.68 m deep
  stands     on the ground (its lowest point is at y = 0)
  origin     under its middle
  triangles  74 in 4 meshes, 1 sprite, 5 draw calls (under 0.1% of the 100,000 a phone's frame carries)
  materials  4; 1 texture, the largest 128 x 128, about 85 KiB on the card
  heaviest   CylinderGeometry (radialSegments 8): 32 triangles; CircleGeometry (segments 20): 20; ConeGeometry (radialSegments 6): 12
  faults     none measured
  notes      2 parts add light to what is behind (AdditiveBlending), which this light paper washes out: --paper dark draws it as at night.
```

Open the picture, every time. The lines say what can be measured; whether
the thing looks like a lantern is in the picture, and only there. Look
after each change to a shape, before the whole game is built and checked:
the check takes a minute and a half and shows the game, not the crate.

## The short version

A game's things are three.js code: one function for each thing, which
builds it and returns it. That is the whole pipeline for most things: no
modelling tool, nothing to download, and a change is one edit (a model
file of your own works too: `docs/games/models.md`). What code does not give is
a view of what it made. So look, each time a shape changes:

```sh
npx oncyber look src/world.js createLantern     # the starter's lantern, alone
npx oncyber look src/world.js createLantern --args '{ "level": 1 }' --paper dark
npx oncyber look src/world.js createWorld --span 30   # the yard, not the fields round it
npx oncyber look public/models/statue.glb       # a model file, as it is
```

In about two seconds it writes `.oncyber/look/<name>.png`: one sheet of six
views (three-quarter, front, right, three-quarter from behind, back, top)
with a 1.75 m visitor beside the thing, a grid on the ground, and its
origin and its front marked. It prints what it measured:

```
  size       0.59 m wide, 2.52 m tall, 0.68 m deep
  stands     on the ground (its lowest point is at y = 0)
  origin     under its middle
  triangles  74 in 4 meshes, 1 sprite, 5 draw calls (under 0.1% of the 100,000 a phone's frame carries)
  faults     none measured
```

-   **Open the picture, every time.** The lines are what can be measured.
    Whether it looks like a lantern is only in the picture.
-   **One function for each thing.** It returns a `Group` or a `Mesh`, or
    an object that keeps it under `root`, and every argument has a
    default. Metres, y up, standing on y = 0 with its origin under its
    middle, its front to +z. It builds and nothing else: the game places
    what it returns. The starter's `createLantern` and `createBearer` in
    `games/lantern-tag/src/world.js` are two.
-   **`faults` are what will draw wrong**: the back of one-sided faces
    (the game draws nothing there, a hole: close the shape, or give that
    material `side: THREE.DoubleSide`), positions that are not numbers, a
    file it asked for that did not come (a texture's path), an error it
    logged (a shader that did not compile), more triangles than a phone's
    whole frame.
-   **`notes` are facts to weigh**, right in one thing and a mistake in
    another: a part that touches no other part, metal with no environment
    to show, forty meshes that could be one `InstancedMesh`.
-   **`heaviest`** names the geometry that costs most, with the segment
    numbers that set it: a pole needs 8 sides, not the default 32.
-   **When it cannot draw, it says why and exits 1**, with the place in
    your source: the line of a syntax error or of an import that does not
    resolve, the error your function threw, the exports a file has.
-   A model file is right for a thing made somewhere else (an avatar, a
    scan). `look` says what the file does not: its size in metres, which
    way it faces, where its origin is, its triangles, textures and bytes.

## One function for each thing

```js
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/**
 * A stone well with a wooden roof. It stands on y = 0 with its origin
 * under its middle, and is 2.4 m to the ridge.
 */
export function createWell({ radius = 0.8 } = {}) {
    const root = new THREE.Group();
    root.name = "well";

    // The wall: its cross-section, turned round the axis. The outline runs
    // up the outside, over the rim and down the inside, so it is closed.
    const wall = new THREE.Mesh(
        new THREE.LatheGeometry(
            [
                [radius, 0],
                [radius, 0.7],
                [radius + 0.06, 0.7],
                [radius + 0.06, 0.82],
                [radius - 0.22, 0.82],
                [radius - 0.22, 0],
            ].map(([x, y]) => new THREE.Vector2(x, y)),
            16
        ),
        new THREE.MeshLambertMaterial({ color: 0x8a8f9c, flatShading: true })
    );
    wall.name = "wall";

    const water = new THREE.Mesh(
        new THREE.CircleGeometry(radius - 0.22, 16).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0x23406e })
    );
    water.position.y = 0.5;

    // The woodwork: two posts and a roof, merged into one geometry, so it
    // is one draw call however many pieces it has.
    const post = (x) =>
        new THREE.BoxGeometry(0.1, 1.9, 0.1).translate(x, 0.95, 0);
    // The roof: a flat outline given depth.
    const gable = new THREE.Shape()
        .moveTo(-radius - 0.35, 1.9)
        .lineTo(0, 2.4)
        .lineTo(radius + 0.35, 1.9)
        .closePath();
    const roof = new THREE.ExtrudeGeometry(gable, {
        depth: 1.2,
        bevelEnabled: false,
    }).translate(0, 0, -0.6);
    const wood = new THREE.Mesh(
        mergeGeometries([
            post(-radius - 0.05).toNonIndexed(),
            post(radius + 0.05).toNonIndexed(),
            roof.toNonIndexed(),
        ]),
        new THREE.MeshLambertMaterial({ color: 0x8a5a33, flatShading: true })
    );
    wood.name = "wood";

    root.add(wall, water, wood);
    return root;
}
```

`npx oncyber look src/well.js` draws it: 2.3 m wide, 2.4 m tall, 208
triangles in 3 draw calls, no faults. What makes a function easy to look
at, and easy to use in the game:

-   **It returns the thing**: a `Group` or a `Mesh`, or an object that
    keeps it under `root` (`{ root, glow(level), dispose() }`, as the
    starter's `createLantern` does). `group`, `mesh`, `scene` and `model`
    are found too. A class is made with `new`; a promise is waited for.
-   **Metres, y up, standing on y = 0**, with its origin on the ground
    under its middle. The origin is the point the game places and turns it
    by: a lamp whose origin is a metre to its left swings round that
    metre.
-   **Its front faces +z**, as avatars do.
-   **Arguments for what varies, each with a default** (`{ radius = 0.8 }`),
    so it draws with none. `--args` passes others.
-   **It builds and nothing else**: no scene, no camera, no renderer, no
    listeners. The game places what it returns.
-   **Name the parts you will come back to** (`wall.name = "wall"`):
    `--part wall` looks at one alone, and messages name it.
-   Many copies share their geometry and material: make those once and
    pass them in (the starter's `lanternKit()`), or draw the copies as one
    `InstancedMesh`.

## The sheet

Six views, each labelled: three-quarter, front, right, three-quarter from
behind, back, and top with the front at the bottom. The first and fourth
are in perspective; the rest are flat, so sizes can be compared across
them.

-   **The orange figure is a visitor, 1.75 m tall**, off the thing's front
    left corner. It is drawn for things between 0.6 m and 60 m.
-   **The grid** is on y = 0. The size of a square is under the picture.
    The two boldest lines cross at the thing's origin, and the arrow on
    the ground points to its front.
-   **What is under the ground** shows dimmed through the floor.
-   **The light is plain studio light.** The thing's own lights are
    switched off, since they would light it twice; `--own-light` draws it
    by them instead. `--paper dark` draws it on dark paper, where a glow
    reads.

It is a picture of the thing, not of the game: no fog, no camera of the
game's, nothing the game does to it each frame.

## The lines

| Line        | What it says                                                                                            | When to act                                                                 |
| ----------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `size`      | Its surfaces, in metres. A glow, a sprite or a cloud of points is drawn and not measured                | It is not the size you meant: compare with the visitor                      |
| `stands`    | Its lowest point against y = 0                                                                          | It floats, or part of it is under the ground                                |
| `origin`    | Where its middle is against its origin                                                                  | The origin is off to one side: move the geometry, not the thing             |
| `triangles` | Triangles and draw calls of one frame of it, and the share of the 100,000 a phone's whole frame carries | One prop takes a large share, or a draw call for each small piece           |
| `materials` | Materials, textures, the largest texture and their bytes on the graphics card                           | A texture far larger than the thing is on screen                            |
| `file`      | A model file's size to download                                                                         | It is counted before the first frame ([scene-profile.md](scene-profile.md)) |
| `heaviest`  | The geometry that costs most, with the segment numbers that set its triangles                           | Lower those numbers: 8 round a far pole reads as 32 does                    |
| `faults`    | What will draw wrong: below                                                                             | Always                                                                      |
| `notes`     | Facts that are right in one thing and a mistake in another: below                                       | Read each and decide                                                        |

Faults:

-   **The back of one-sided faces.** A material draws the front of each
    face unless it says `side: THREE.DoubleSide`. Where a view shows the
    back (a can with no lid seen from above, a box turned inside out, a
    wall seen from behind), the game draws nothing: a hole. The line names
    the views and the parts. Close the shape, turn the faces round, or
    make that material two-sided. A room made to be seen only from inside
    reads the same from outside, and is right.
-   **Positions that are not numbers** (`NaN`): the part cannot be drawn.
    It is named.
-   **A file it asked for that did not come**, by its address and why (a
    texture at a path that is not there is a `404`). What the file carries
    is not in the picture, and the `materials` line says the texture has
    no picture in it.
-   **An error it logged while it was made**, in its own words: a shader
    that did not compile, a `console.error` of your own.
-   **More triangles than a phone's whole frame.**

Notes:

-   **A part that touches no other part**, with the gap: a hat a hand
    above its post. Right for a thing that floats.
-   **Flat one-sided parts seen from behind** (a plane, a disc): right for
    a backdrop or a decal, a hole in a sign.
-   **Metal with nothing to show.** A material with `metalness` of 0.5 or
    more shows what is around it. In a scene with no `scene.environment`
    it draws near black, as it does on the sheet.
-   **Many meshes of one geometry and one material**: as one
    `InstancedMesh` they are one draw call.
-   **Lights it carries, parts set invisible, parts that add light**, and
    what `--span` left out of the picture.

`look` exits 0 when it drew the thing, faults or none: it is a look, not a
check. It exits 1 when it could not, and says why, with the place in your
source where there is one:

```
$ npx oncyber look src/props/bench.js
oncyber: src/props/bench.js:14: missing ) after argument list
      const back = new THREE.Mesh(new THREE.PlaneGeometry(length, 0.4);
                                                                     ^
```

| It could not, because                              | It says                                                              |
| -------------------------------------------------- | -------------------------------------------------------------------- |
| The file, or one it imports, does not read as code | The file, the line and the words, as above                           |
| An import does not resolve                         | The line of the import, and for a package the `npm install` it needs |
| The export is not there, or there are several      | The exports that can be looked at                                    |
| The function threw                                 | The error, with its file and line                                    |
| The module threw as it loaded                      | The same, and that what runs as a file loads belongs in a function   |
| It returned something that is not a three.js thing | What it returned                                                     |
| Its positions are not numbers                      | That, and how to pass the arguments it was called without            |
| The game's packages are not installed              | `npm install`                                                        |

The sheet is `.oncyber/look/<name>.png`, and what was measured is beside
it as `<name>.json`; `--json` prints that instead of the lines.

## Its flags

| Flag              | What it does                                                                     |
| ----------------- | -------------------------------------------------------------------------------- |
| `--args <json>`   | What to call the export with: `--args '{ "level": 1 }'`, `--args "[1.75, true]"` |
| `--part <name>`   | One named part alone, at its own origin                                          |
| `--span <metres>` | Frame that many metres around the origin: `createWorld --span 30` is the yard    |
| `--paper dark`    | Dark paper, the night a glow is made for                                         |
| `--own-light`     | Light it by the lights it carries                                                |
| `--json`          | What was measured, as JSON                                                       |

A thing that needs more than JSON to be made (a texture, another object)
gets a module of three lines that makes it, and that is looked at:

```js
// look/gate.js
import { createGate } from "../src/world.js";
import { stoneTexture } from "../src/paint.js";

export default () => createGate({ stone: stoneTexture() });
```

## Shapes worth knowing

-   **Round things have a number of sides.** `CylinderGeometry`,
    `SphereGeometry`, `ConeGeometry`, `TorusGeometry` and
    `CapsuleGeometry` take segment counts, and their defaults are for a
    close-up: 32 round a cylinder, 32 by 16 on a sphere. A pole is fine
    with 8, a ball in the hand with 16 by 12.
-   **`LatheGeometry`** turns an outline round an axis: a well, a vase, a
    pillar, a bell, a bowl. Run the outline up the outside and back down
    the inside and the shape is closed.
-   **`ExtrudeGeometry`** gives a flat `Shape` depth, with holes and a
    bevel: a roof, an arch, a sign, a gear, a wall with a window.
-   **`TubeGeometry`** follows a curve: a rope, a rail, a pipe, a vine.
-   **`RoundedBoxGeometry`** (`three/addons/geometries/RoundedBoxGeometry.js`)
    is a box with soft edges.
-   **Merge what does not move apart.** `mergeGeometries`
    (`three/addons/utils/BufferGeometryUtils.js`) makes pieces that share
    a material one geometry and one draw call. Give it geometries of one
    kind: all `.toNonIndexed()`, as above.
-   **Many of one thing** are one `InstancedMesh`.
-   **Colour without files**: a colour for each material, vertex colours,
    or a small canvas painted in code as a texture (the starter's
    `painted()` in `games/lantern-tag/src/world.js`).
-   **`flatShading: true`** shows each face, which suits shapes with few
    of them.

## What it collides with

A thing made in code knows its own shape. Give the physics kit the same
numbers the geometry was made with (a box's size, a ball's radius), not
the mesh: `docs/games/physics.md`.

## Model files

A file is right for a thing made somewhere else: an avatar, a scan, a
sculpture, something a person modelled. `oncyber look` opens a `.glb`,
`.gltf` or `.vrm` as it is, compressed or not:

```sh
npx oncyber look public/models/statue.glb
```

The sheet and the lines then answer what a file does not say of itself:
how large it is in metres, which way it faces against the arrow (an avatar
file often faces -z as stored; the avatar kit turns the ones it loads),
where its origin is, its triangles and textures, and its bytes to
download. A file is also someone's work to credit
([credits.md](credits.md)).

## In this repository

```sh
pnpm games:look <id> <file> [export]    # as `oncyber look`, for games/<id>/
pnpm games:look:test                    # one real look of each kind, in a browser
```

## How it works, and what it cannot see

The game's own dev server (its Vite, its config, its three) serves the
module to a page in the browser the check uses, which calls the export and
draws what it returns. So the thing is drawn by the game's own three.js,
and a module loads as it does in the game. Node materials (TSL) are drawn
by the WebGPU renderer.

-   The back of faces is measured in the six views, never from below.
-   Parts are compared by their boxes: that can miss a gap between two
    slanted parts, and never reports one that is not there.
-   It needs the game's packages installed, and Playwright with Chromium,
    as the check does.

Source: `scripts/games/look.mjs` (the command), `scripts/games/look-page.js`
(the page that draws) and `scripts/games/look-facts.mjs` (the lines).
