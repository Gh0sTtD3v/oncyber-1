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

## The short version

Things that fall, roll, stack and get knocked over: use the physics kit,
never an engine of your own. It is tumble (`tumble.js`, WebAssembly,
deterministic: the same steps give the same bits in every browser and on
the server). Pin the build Oncyber pins:
`npm install --save-exact tumble.js@0.0.0-canary-20261123-89d3af2b`.

```js
import * as tumble from "tumble.js";
import wasm from "tumble.js/tumble.wasm?url";
import { createPhysicsWorld, createBodySync } from "@oncyber/kit-physics";

await tumble.init({ wasm }); // in prepare()
const physics = createPhysicsWorld(tumble);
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
});
const sync = createBodySync(physics);
sync.link(ball, ballMesh); // or sync.instances(handles, instancedMesh)
physics.advance(seconds); // in update(seconds), then:
sync.update();
```

-   Step only in `update(seconds)` through `advance`: fixed 60 Hz steps.
-   Many bodies of one shape: one `InstancedMesh` (`sync.instances`), not a
    mesh each.
-   In a party the room can step the world on the server, the authority
    for everyone: the host sends the scene and players push
    (`connectServerPhysics` from `@oncyber/kit-physics/link`);
    `followServer` keeps the frame's copy on the room's state.
-   `physics.dispose()` in `dispose()`.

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

## Party physics

Use this when colliding bodies affect the outcome. For a scripted ride,
a shared phase can suffice. See [multiplayer.md](multiplayer.md) for the
choice of room. The standard social room shares avatars. The **party**
room can step the scene and accept player inputs.

Initialize `tumble` as above. Keep the starter's existing party link.
Register the follower during preparation. It asks the page for a current
scene in case the game finished loading after the room joined.

```js
import { connectServerPhysics, followPartyPhysics } from "@oncyber/kit-physics";

const server = connectServerPhysics();
const copy = followPartyPhysics(tumble, server, {
    contacts(hits, tick) {
        // Play effects for this accepted tick. Only the match authority
        // resolves points and shares the resulting score snapshot.
    },
    onError(why) {
        console.warn(why);
    }, // offer retry or solo on refusal
});

function startRound(scene) {
    // Call once from an explicit round start. Changing host during a
    // round must never replace a running scene.
    const r = bridge.link.roster;
    if (r.online && r.self && r.self === r.host) server.scene(scene);
}

function hitBall() {
    const r = bridge.link.roster;
    const me = r.members.find((m) => m.id === r.self);
    if (copy.world && r.online && me?.state === "here" && me.seat === "player")
        server.push("ball", [0, 6, 3]);
}

function update(seconds) {
    const world = copy.world;
    if (!world) return; // still loading, offline, stopped or refused
    world.advance(seconds);
    // Draw from world. Rebind meshes when the world instance changes.
}

function dispose() {
    copy.dispose();
    server.dispose();
}
```

-   The host calls `server.stop()` to end the whole scene. Leaving one
    frame only releases its copy. A spectator can follow the same copy.
-   `server.available` only tells you the game runs in a frame. Gate on a
    live roster and wait for the scene. Offer an explicit solo fallback
    when the room is offline, refuses physics or never answers. Keep solo
    outcomes separate from the shared score.
-   The game sends `physics` operations `scene`, `push`, `move` and `stop`.
    The page answers `sync` locally with the latest scene and bodies, with
    no past contacts. Older pages may ignore this request. Register early.
    The room replies through `physics-state` with `scene`, `state`, `stop`
    or `refused`. A new host takes over game decisions while the server
    continues stepping the active world.
-   **The room steps at 60 Hz and sends the moving bodies' state 20 times
    a second** under normal load, as float32 bytes in handle order, with the contacts it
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
-   **Capacity.** The default process budget is three active worlds.
    The service can set a different limit or disable server physics. A
    scene start or stop shares a budget of one every two seconds with a
    burst of two. Release a finished scene. A disabled or busy room can
    refuse a start. Show the fallback instead of retrying every frame.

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
