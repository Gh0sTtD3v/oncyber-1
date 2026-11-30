# Physics

Things that fall, roll, bounce, stack and get knocked over. Oncyber's
physics is **tumble** (the `tumble.js` package, MIT): a rigid body engine
written in C++ and built to WebAssembly. It has boxes, spheres, capsules,
cylinders and triangle meshes, contacts, rays, kinematic bodies, joints and
a character controller, and its steps are deterministic: the same bodies,
made in the same order and stepped by the same fixed time, give the same
numbers bit for bit in any browser and in Node. That is what lets the
multiplayer server step a world and every visitor's browser agree with it.

Optional. A game whose movement is its own (a court, a board, a racing
line) doesn't need it. A game that wants things to fall over does, and
should not write its own.

| Where              | What                                                                                                       |
| ------------------ | ---------------------------------------------------------------------------------------------------------- |
| A game, on its own | The physics kit: `@oncyber/kit-physics`, with `tumble.js` in the game's own `package.json`                 |
| A game, in a party | The same kit, and the party's room steps the world on the server (`@oncyber/kit-physics/link`)             |
| A world script     | `body` on a thing: the site steps it, nothing to install ([world-scripts.md](../world-scripts.md#physics)) |

## The version

tumble is young and publishes nightly builds; its `latest` tag is a
placeholder. Oncyber pins one build everywhere, so every side steps the
same engine:

```
tumble.js 0.0.0-canary-20261123-89d3af2b
```

Use exactly that in a game's `package.json`. The kit's tests step one pile
of bodies and compare its hash with a recorded one, in Node and in
Chromium, and the server's tests do the same: moving the pin to a new build
means running them and recording the new hash on purpose
(`games/kits/physics/test/pile.mjs`).

## A game on its own

```sh
npm install --save-exact tumble.js@0.0.0-canary-20261123-89d3af2b
```

```js
import * as tumble from "tumble.js";
import wasm from "tumble.js/tumble.wasm?url";
import { createPhysicsWorld, createBodySync } from "@oncyber/kit-physics";

await tumble.init({ wasm }); // in prepare(): it is about 1.4 MB with its wasm
const physics = createPhysicsWorld(tumble); // gravity -9.81, 60 steps a second
physics.add({
    shape: "box",
    size: [40, 1, 40],
    motion: "static",
    position: [0, -0.5, 0],
});
const ball = physics.add({
    id: "ball",
    shape: "sphere",
    radius: 0.3,
    position: [0, 4, 0],
    bounce: 0.6,
});

const sync = createBodySync(physics);
sync.link(ball, ballMesh);

// update(seconds), the host's clock:
physics.advance(seconds); // fixed steps; a late frame catches up at most 4
sync.update();
```

-   **Bodies are plain data** (`BodySpec`): `shape` is `box` (`size`, full
    sizes), `sphere` (`radius`), `capsule` or `cylinder` (`radius`,
    `height`), or `mesh` (`triangles`: x, y, z per corner, static or
    kinematic only). `motion` is `dynamic` (the default), `static` or
    `kinematic`. Then `position`, `rotation` (a quaternion), `mass`,
    `friction`, `bounce`, `damping`, `gravity`, `sensor`, `fast` (swept, for
    something quick and small), `velocity`.
-   **Handles.** `add` returns a handle; `find(id)` finds one by the id you
    gave. Read with `position`, `rotation`, `velocity`, `spin`; act with
    `push(handle, impulse, at?)`, `setVelocity`, `teleport`, and
    `moveTo` for a kinematic body (a paddle, a lift).
-   **Contacts and rays.** `physics.onContact(({ idA, idB, speed }) => ...)`
    hears each new contact after the step; `physics.ray(origin, direction,
length)` returns the nearest hit.
-   **The host owns the clock.** Step in `update(seconds)` with
    `physics.advance(seconds)`, never on a timer of your own
    ([contract.md](contract.md)). `suspend` simply stops calling it.
-   **`inspect()` and the bot.** Put what matters in `inspect()` (the
    ball's height, how many crates are standing) so the bot and the check
    can see the physics did its part.
-   **Free what you make.** `physics.dispose()` in `dispose()`: the engine's
    memory is not the garbage collector's.
-   **Vite.** `oncyberGame()` already keeps `tumble.js` out of the dev
    server's pre-bundle, where its wasm would not be found. Import the wasm
    as above (`?url`) so the build carries it beside the code.

### Drawing many bodies

One mesh per body is one draw call per body: three hundred crates are three
hundred draw calls, which a phone doesn't keep up with (the check's scene
profile warns: [scene-profile.md](scene-profile.md)). Draw every body of one
shape and look with one `InstancedMesh`:

```js
const crates = new InstancedMesh(boxGeometry, crateMaterial, handles.length);
scene.add(crates);
sync.instances(handles, crates); // instance i follows handles[i]
```

The kit writes each instance's matrix itself and imports no three.js.

## A game in a party: the server steps it

In a party's room the multiplayer server can be the authority: the host
sends the scene, the room steps it with the same engine and the same
`world.ts`, and every member's frame follows the room's state. Nobody's
browser decides where the ball went, so nobody's slow machine or edited
page can.

```js
import { connectServerPhysics } from "@oncyber/kit-physics/link";
import {
    createPhysicsWorld,
    buildScene,
    followServer,
} from "@oncyber/kit-physics";

const server = connectServerPhysics();
let physics = null;
let follow = null;

link.on("host", ({ self }) => self && server.scene(SCENE)); // the host sends it
server.on((message) => {
    if (message.op === "scene") {
        physics?.dispose();
        physics = createPhysicsWorld(tumble);
        buildScene(physics, message.scene); // the same handles as the room's
        follow = followServer(physics);
        follow.apply(message); // where it is now: a late arrival starts here
    } else if (message.op === "state") follow?.apply(message);
    else if (message.op === "refused") console.warn(message.why);
});

// A player's action:
server.push("ball", [0, 6, 3]);
server.move("paddle", [x, 0.5, z]);

// update(seconds): step the copy between the room's states, then draw.
physics?.advance(seconds);
```

-   Messages: the game sends `physics` (`{ op: "scene", scene }`,
    `{ op: "push", id, impulse, at? }`, `{ op: "move", id, position,
rotation? }`, `{ op: "stop" }`); the page passes back `physics-state`
    (`{ message }`: the room's `scene`, `state`, `stop` or `refused`).
-   **The room steps at 60 Hz and sends the moving bodies' state 20 times
    a second**, as float32 bytes in handle order, with the contacts it
    heard (`[idA, idB, speed]`). A quiet world says where it is once a
    second.
-   **Your copy steps between states.** `followServer(physics).apply`
    puts each state on the copy and takes again the steps the copy had run
    past it: a copy that was right does not move, one that missed a push is
    pulled to the server's.
-   **Who may do what.** Only the host sets or stops the scene. Members with
    a player seat push and move; spectators watch. A push is capped at
    25 m/s of change for the body, a kinematic move at 50 m/s, 40 inputs a
    second each. Nobody can teleport a body through the room.
-   **Limits** (`SCENE_LIMITS` in the kit, checked on the server with
    `checkScene`): 400 bodies, 20,000 mesh triangles, sizes and places
    within 2 km, a scene at most 512 KB of JSON. A scene over them is
    refused with the reasons.
-   **Outside a party** `server.available` is true but nothing answers.
    Step the same scene yourself, as above: the kit works the same alone.

## Determinism, and what breaks it

The engine is deterministic; a game stays deterministic if it:

-   **Steps by the fixed time** (`advance`, or `step`), never by a frame's
    seconds.
-   **Makes bodies in the same order with the same values** on every side.
    `buildScene` adds them in the scene's order, so a scene sent over the
    wire makes the same handles everywhere.
-   **Applies an input at the same step.** A push in the browser between two
    server states is a prediction; the server's state replaces it.

`physics.hash()` is one number for every body's state: equal hashes, equal
worlds. Put it in `inspect()` while debugging a desync.

## Where it lives

| File                                                | What                                                                     |
| --------------------------------------------------- | ------------------------------------------------------------------------ |
| `games/kits/physics/src/world.ts`                   | The world: make, step, push, ray, contacts, snapshot, hash, `checkScene` |
| `games/kits/physics/src/three.ts`                   | `createBodySync`: meshes and `InstancedMesh` follow bodies               |
| `games/kits/physics/src/follow.ts`                  | `followServer`: a copy kept on the room's state                          |
| `games/kits/physics/src/link.ts`                    | `connectServerPhysics`: the game's end of the room's physics             |
| `multiplayer/src/physics/`                          | The room's side; `world.ts` there is a copy the tests hold to the kit's  |
| `frontend/features/world-scripts/engine/physics.ts` | World scripts' bodies, stepped by the site                               |

```sh
pnpm games:physics:test                      # the kit, in Node and Chromium
npm --prefix multiplayer test                # the room's side, with the same pile
```
