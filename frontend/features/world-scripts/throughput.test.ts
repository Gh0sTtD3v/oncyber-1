/**
 * @jest-environment node
 *
 * How many object updates a script makes per millisecond of the world's
 * time, three ways, with the same motion (300 boxes, each moved and turned
 * every frame):
 *
 * - through the sandbox, as unframed worlds run scripts: the SDK in its
 *   own context finds what changed, the requests are copied out as a
 *   worker's are, checked (cleanOps) and applied one by one (things.set);
 * - in the world's own frame (./inWorld.ts): the script writes to the
 *   scene, through the host as the world runs it;
 * - plain three.js, writing to the meshes itself.
 *
 * Each includes the scene's own matrix update, as a frame drawn would. The
 * numbers are printed; the test holds the in-world path to being many
 * times faster than the sandbox and within reach of plain three.js, with
 * room for a slow or busy test machine.
 */
jest.mock("./engine/facade", () => ({
    collisionWorld: () => null,
    forgetCollider: () => {},
}));
jest.mock("./engine/specials", () => ({
    SPECIAL_SHAPES: ["model", "solid", "opening", "avatar"],
}));

import { BoxGeometry, Group, Mesh } from "three";
import { cleanOps } from "./protocol";
import { WorldScriptHost } from "./host";
import { InWorldVersion } from "./inWorld";
import { arrive, copied, runScript } from "./scriptSandbox.jest";
import { sceneWorld } from "./sceneWorld.jest";
import { TRIAL_TICKS } from "./trial";

const BOXES = 300;
const FRAMES = 120;
const WARM = 30;

const SCRIPT = `
var boxes = [];
for (var i = 0; i < ${BOXES}; i++) {
    boxes.push(world.add({ id: "b" + i, shape: "box", position: [i % 20, 1, Math.floor(i / 20)] }));
}
var t = 0;
world.onUpdate(function (dt) {
    t += dt;
    for (var i = 0; i < boxes.length; i++) {
        var b = boxes[i];
        b.position.y = 1 + Math.sin(t * 2 + i) * 0.5;
        b.rotation.y = t + i;
    }
});
`;

/** Milliseconds per frame, over FRAMES after WARM. */
function perFrame(frame: () => void) {
    for (let i = 0; i < WARM; i++) frame();
    const start = performance.now();
    for (let i = 0; i < FRAMES; i++) frame();
    return (performance.now() - start) / FRAMES;
}

const perMs = (ms: number) => Math.round(BOXES / ms);

describe("throughput: objects moved per millisecond", () => {
    const results: Record<string, number> = {};

    afterAll(() => {
        const line = (name: string) =>
            `${name.padEnd(12)} ${results[name].toFixed(3)} ms a frame, ${perMs(
                results[name]
            )} updates/ms`;
        // eslint-disable-next-line no-console
        console.log(
            [
                `${BOXES} boxes, each moved and turned every frame:`,
                line("sandbox"),
                line("in-world"),
                line("three.js"),
            ].join("\n")
        );
    });

    test("through the sandbox (unframed worlds)", () => {
        const world = sceneWorld();
        const sandbox = runScript(SCRIPT);
        // Its things, as the host would have made them.
        for (const op of cleanOps(copied(sandbox.ops()), 10_000).ops)
            if (op.op === "add") world.things.add(op.id, op.props);
        results.sandbox = perFrame(() => {
            const ops = cleanOps(copied(sandbox.tick(1 / 60))).ops;
            for (const op of ops)
                if (op.op === "set") world.things.set(op.id, op.props);
            world.group.updateMatrixWorld();
        });
        expect(world.things.size).toBe(BOXES);
    });

    test("in the world's own frame", async () => {
        const world = sceneWorld();
        const host = new WorldScriptHost(
            null,
            world.sink,
            {},
            (source) => new InWorldVersion(source)
        );
        const started = host.start(SCRIPT);
        for (let i = 0; i < TRIAL_TICKS + 5; i++) {
            await arrive();
            world.frame(host);
        }
        expect((await started).ok).toBe(true);
        expect(world.things.size).toBe(BOXES);
        const box = world.named("b7")!;
        const y = box.position.y;
        results["in-world"] = perFrame(() => {
            world.frame(host);
            world.group.updateMatrixWorld();
        });
        // It moved, by the script's own writes.
        expect(box.position.y).not.toBe(y);
        host.dispose();
    });

    test("plain three.js", () => {
        const group = new Group();
        const geometry = new BoxGeometry();
        const boxes = Array.from({ length: BOXES }, (_, i) => {
            const mesh = new Mesh(geometry);
            mesh.position.set(i % 20, 1, Math.floor(i / 20));
            group.add(mesh);
            return mesh;
        });
        let t = 0;
        results["three.js"] = perFrame(() => {
            t += 1 / 60;
            for (let i = 0; i < boxes.length; i++) {
                boxes[i].position.y = 1 + Math.sin(t * 2 + i) * 0.5;
                boxes[i].rotation.y = t + i;
            }
            group.updateMatrixWorld();
        });
    });

    test("the world's own frame is many times faster than the sandbox", () => {
        expect(results["in-world"] * 8).toBeLessThan(results.sandbox);
        // Within reach of plain three.js (the SDK's checks are the rest).
        expect(results["in-world"]).toBeLessThan(results["three.js"] * 10);
    });
});
