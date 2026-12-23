/** @jest-environment node */
jest.mock("./engine/facade", () => ({
    collisionWorld: () => null,
    forgetCollider: () => {},
}));
jest.mock("./engine/specials", () => ({
    SPECIAL_SHAPES: ["model", "solid", "opening", "avatar"],
}));

import { WorldScriptHost } from "./host";
import {
    closeCodeFromText,
    compileInWorld,
    compileScoped,
    InWorldVersion,
    refusedSource,
    scriptScope,
} from "./inWorld";
import {
    enteringScript,
    froze,
    leftScript,
    setNoteStore,
    takeFrozenNote,
} from "./frozen";
import { arrive } from "./scriptSandbox.jest";
import { sceneWorld } from "./sceneWorld.jest";
import { TRIAL_TICKS } from "./trial";

const hosts: WorldScriptHost[] = [];
afterEach(() => hosts.splice(0).forEach((host) => host.dispose()));

function inWorld() {
    const world = sceneWorld();
    const host = new WorldScriptHost(
        null,
        world.sink,
        {},
        (source) => new InWorldVersion(source)
    );
    hosts.push(host);
    /** Starts `source`, frame by frame, until its trial is over. */
    async function start(source: string) {
        const result = host.start(source);
        for (let i = 0; i < TRIAL_TICKS + 5; i++) {
            await arrive();
            world.frame(host);
        }
        return result;
    }
    return { world, host, start };
}

describe("a script in the world's own frame", () => {
    test("moves its things by writing to the scene, with nothing sent", async () => {
        const { world, host, start } = inWorld();
        const result = await start(`
            var box = world.add({ id: "box", shape: "box", position: [1, 2, 3] });
            world.onUpdate(function () { box.position.x += 1; box.rotation.y = 0.5; });
        `);
        expect(result.ok).toBe(true);
        const mesh = world.named("box")!;
        const x = mesh.position.x;
        world.frame(host);
        expect(mesh.position.x).toBe(x + 1);
        expect(mesh.rotation.y).toBe(0.5);
        expect(mesh.position.y).toBe(2);
    });

    test("a write out of bounds is clamped, and one that is not a number is ignored", async () => {
        const { world, host, start } = inWorld();
        await start(`
            var box = world.add({ id: "box" });
            var n = 0;
            world.onUpdate(function () {
                n++;
                if (n === 40) { box.position.x = 1e9; box.position.y = NaN; box.scale = 0; }
            });
        `);
        for (let i = 0; i < 10; i++) world.frame(host);
        const mesh = world.named("box")!;
        expect(mesh.position.x).toBe(2000);
        expect(mesh.position.y).toBe(0);
        expect(mesh.scale.x).toBe(0.001);
    });

    test("what is not a place is still a checked request", async () => {
        const { world, host, start } = inWorld();
        await start(`
            var box = world.add({ id: "box", color: "#ff0000" });
            world.onUpdate(function () { box.color = "not a colour"; box.opacity = 7; ui.hud("score", "Score 1"); });
        `);
        world.frame(host);
        expect(world.hud.get("score")).toBe("Score 1");
        const thing = (world.things as any).place("box");
        expect(thing).not.toBeNull();
    });

    test("a thing that collides or follows is told it moved", async () => {
        const { world, host, start } = inWorld();
        await start(`
            var wall = world.solid({ id: "wall", boxes: [[[0, 0, 0], [1, 1, 1]]] });
            world.onUpdate(function () { wall.position.z += 0.5; });
        `);
        world.calls.length = 0;
        world.frame(host);
        world.frame(host);
        expect(world.calls).toContain("special moved wall");
    });

    test("a keep swap carries where things are in the scene", async () => {
        const { world, host, start } = inWorld();
        await start(`
            var box = world.add({ id: "box", position: [0, 0, 0] });
            world.onUpdate(function () { box.position.x += 1; });
        `);
        const before = world.named("box")!.position.x;
        expect(before).toBeGreaterThan(10);
        const swap = host.swap(
            `world.add({ id: "box", position: [0, 0, 0] });`,
            "keep"
        );
        for (let i = 0; i < TRIAL_TICKS + 5; i++) {
            await arrive();
            world.frame(host);
        }
        expect((await swap).ok).toBe(true);
        expect(world.named("box")!.position.x).toBeGreaterThanOrEqual(before);
    });

    test("a script that throws while starting is refused", async () => {
        const { start } = inWorld();
        const result = await start(`throw new Error("nope");`);
        expect(result.ok).toBe(false);
        expect(result.reason).toMatch(/nope/);
    });

    test("a script that does not parse is refused as the script's fault", async () => {
        const { start } = inWorld();
        const result = await start(`var = ;`);
        expect(result.ok).toBe(false);
        expect(result.fault).toBe("script");
    });

    test("a script that imports is refused before it runs", async () => {
        expect(refusedSource(`import("https://example.com/x.js")`)).toMatch(
            /import/
        );
        expect(refusedSource(`var important = 1;`)).toBeNull();
        const { start } = inWorld();
        const result = await start(`import("https://example.com/x.js");`);
        expect(result.ok).toBe(false);
    });
});

describe("what a script in the world's frame can see", () => {
    // Code compiled as a script's is, answering with `code`.
    const run = (code: string) =>
        compileScoped(`return (${code});`)(scriptScope({}))();

    test("the world's globals are not there", () => {
        expect(run("typeof window")).toBe("undefined");
        expect(run("typeof globalThis")).toBe("undefined");
        expect(run("typeof fetch")).toBe("undefined");
        expect(run("typeof document")).toBe("undefined");
        expect(run("typeof eval")).toBe("undefined");
        expect(run("typeof Function")).toBe("undefined");
        expect(run("typeof setTimeout")).toBe("undefined");
        expect(run("typeof Math.floor")).toBe("function");
        expect(run("typeof JSON.stringify")).toBe("function");
    });

    test("`this` in a function of its own is not the window", () => {
        expect(run("(function () { return this; })()")).toBeUndefined();
    });

    test("a function's constructor cannot compile text", () => {
        closeCodeFromText();
        expect(() => run(`(function () {}).constructor("return 1")()`)).toThrow(
            /cannot compile/
        );
        expect(() =>
            run(`(async function () {}).constructor("return 1")`)
        ).toThrow(/cannot compile/);
        expect(() => run(`(function* () {}).constructor("")`)).toThrow(
            /cannot compile/
        );
        // The language's own Function, by its name, still works.
        expect(new Function("return 2")()).toBe(2);
    });

    test("the SDK and a script compile into one function of the scope", () => {
        expect(typeof compileInWorld("var a = 1;")).toBe("function");
    });
});

describe("a script that froze the world", () => {
    function memory() {
        const kept = new Map<string, string>();
        return {
            getItem: (key: string) => kept.get(key) ?? null,
            setItem: (key: string, value: string) => void kept.set(key, value),
            removeItem: (key: string) => void kept.delete(key),
        };
    }
    afterEach(() => setNoteStore(undefined));

    test("a call that returned leaves no note", () => {
        setNoteStore(memory());
        enteringScript("loop()");
        leftScript();
        expect(takeFrozenNote()).toBeNull();
        expect(froze("loop()")).toBe(false);
    });

    test("a call that never returned is set aside on the next load", () => {
        const store = memory();
        setNoteStore(store);
        enteringScript("while (true) {}");
        // The world is loaded again: the same notes, a fresh document.
        setNoteStore(store);
        expect(takeFrozenNote()).not.toBeNull();
        expect(froze("while (true) {}")).toBe(true);
        expect(froze("something else")).toBe(false);
        // Read once.
        expect(takeFrozenNote()).toBeNull();
    });

    test("a call inside another keeps the outer one's note", () => {
        const store = memory();
        setNoteStore(store);
        enteringScript("outer");
        enteringScript("inner");
        leftScript();
        // Frozen here, in the outer script.
        setNoteStore(store);
        takeFrozenNote();
        expect(froze("outer")).toBe(true);
        expect(froze("inner")).toBe(false);
    });
});
