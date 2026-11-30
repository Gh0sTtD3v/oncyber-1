import { cleanOps } from "./protocol";
import { runScript } from "./scriptSandbox.jest";

const of = (ops: any[], op: string) => ops.filter((item) => item.op === op);

describe("physics, as a script uses it", () => {
    test("a body travels with the thing, and pushes and gravity are requests the host checks", () => {
        const script = runScript(`
            const ball = world.add({ id: "ball", shape: "sphere", body: { type: "dynamic", bounce: 0.6 } });
            world.add({ id: "crate", body: "dynamic" });
            input.onKeyDown(() => { ball.push([0, 5, 0]); ball.setVelocity({ x: 1, y: 0, z: 0 }); world.gravity([0, -2, 0]); });
        `);
        const adds = of(script.ops(), "add");
        expect(adds.map((a) => a.props.body)).toEqual([
            { type: "dynamic", bounce: 0.6 },
            "dynamic",
        ]);
        // The host reads the shorthand as a type.
        expect(cleanOps(adds).ops.map((a: any) => a.props.body)).toEqual([
            { type: "dynamic", bounce: 0.6 },
            { type: "dynamic" },
        ]);
        script.send({ t: "key", down: true, key: "e", code: "KeyE" });
        const ops = script.tick();
        expect(cleanOps(ops).ops).toEqual([
            { op: "push", id: "ball", impulse: [0, 5, 0] },
            { op: "velocity", id: "ball", velocity: [1, 0, 0] },
            { op: "gravity", gravity: [0, -2, 0] },
        ]);
    });

    test("where physics put a thing is the thing's, and is not sent back", () => {
        const script = runScript(`
            const ball = world.add({ id: "ball", shape: "sphere", body: "dynamic" });
            world.onUpdate(() => ui.hud("y", "y " + ball.position.y.toFixed(1), "top"));
        `);
        script.tick();
        script.send({
            t: "tick",
            seq: 99,
            dt: 1 / 60,
            view: {
                player: { position: [0, 0, 0], forward: [0, 0, 1], yaw: 0 },
                camera: { position: [0, 1, 0], forward: [0, 0, 1] },
            },
            physics: { bodies: { ball: [1, 2.5, 3, 0, 0.5, 0] }, hits: [] },
        });
        const ops = script.ops().slice(-2);
        expect(of(ops, "hud").at(-1).text).toBe("y 2.5");
        expect(of(ops, "set")).toEqual([]);
        expect(script.tick().filter((o) => o.op === "set")).toEqual([]);
    });

    test("hits reach the thing's and the world's listeners, with the player and the world itself", () => {
        const script = runScript(`
            const ball = world.add({ id: "ball", shape: "sphere", body: "dynamic" });
            const pin = world.add({ id: "pin", shape: "cylinder", body: "dynamic" });
            ball.onHit((other, speed) => console.log("ball hit", other === pin ? "pin" : other === world.player ? "player" : String(other), speed));
            world.onHit((a, b) => console.log("world heard", a && a.id, b && b.id));
        `);
        script.send({
            t: "tick",
            seq: 1,
            dt: 1 / 60,
            view: {
                player: { position: [0, 0, 0], forward: [0, 0, 1], yaw: 0 },
                camera: { position: [0, 1, 0], forward: [0, 0, 1] },
            },
            physics: {
                bodies: {},
                hits: [
                    ["ball", "pin", 4],
                    ["player", "ball", 1],
                    ["ball", "", 2],
                ],
            },
        });
        expect(of(script.ops(), "log").map((l) => l.text)).toEqual([
            "ball hit pin 4",
            "world heard ball pin",
            "ball hit player 1",
            "world heard undefined ball",
            "ball hit null 2",
            "world heard ball null",
        ]);
        expect(script.errors()).toEqual([]);
    });
});
