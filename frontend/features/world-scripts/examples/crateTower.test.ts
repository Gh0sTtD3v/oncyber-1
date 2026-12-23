import fs from "fs";
import path from "path";
import { WORLD_SCRIPT_LIMITS } from "../basics";
import { cleanOps } from "../protocol";
import { runScript } from "../scriptSandbox.jest";

const SOURCE = fs.readFileSync(path.join(__dirname, "crateTower.js"), "utf-8");
const of = (ops: any[], op: string) => ops.filter((item) => item.op === op);
const VIEW = {
    player: { position: [0, 0, 0], forward: [0, 0, 1], yaw: 0 },
    camera: { position: [0, 1.6, 0], forward: [0, 0, 1] },
};

describe("the Crate tower example", () => {
    test("builds a tower of bodies, throws balls, and counts what physics knocked down", () => {
        expect(Buffer.byteLength(SOURCE)).toBeLessThan(
            WORLD_SCRIPT_LIMITS.maxSourceBytes
        );
        const script = runScript(SOURCE);
        expect(script.errors()).toEqual([]);
        const asked = script.ops();
        const checked = cleanOps(asked);
        expect(checked.dropped).toBe(0);
        const crates = of(checked.ops, "add").filter((a) =>
            a.id.startsWith("crate-")
        );
        expect(crates).toHaveLength(21);
        expect(crates.every((c) => c.props.body?.type === "dynamic")).toBe(
            true
        );
        // Seven metres ahead, the bottom row on the floor.
        expect(crates[0].props.position[2]).toBeCloseTo(7);
        expect(crates[0].props.position[1]).toBeCloseTo(0.31);

        script.send({ t: "key", down: true, key: "e", code: "KeyE" });
        const thrown = cleanOps(script.tick()).ops;
        const ball = of(thrown, "add");
        expect(ball.map((a) => a.id)).toEqual(["ball-0"]);
        // From the chest, the way the camera faces, not into the floor.
        expect(ball[0].props.position).toEqual([0, 1.3, 0.9]);
        expect(ball[0].props.solid).toBe(false);
        expect(of(thrown, "velocity")[0].velocity).toEqual([0, 2.5, 15]);

        // Physics carries every crate away.
        const bodies: Record<string, number[]> = {};
        for (const c of crates)
            bodies[c.id] = [
                c.props.position[0] + 3,
                0.3,
                c.props.position[2] + 2,
                0,
                1,
                0,
            ];
        script.send({
            t: "tick",
            seq: 50,
            dt: 1 / 60,
            view: VIEW,
            physics: { bodies, hits: [["ball-0", crates[0].id, 9]] },
        });
        const after = script.ops();
        expect(of(after, "banner").pop()?.text).toBe("Strike!");
        expect(of(after, "sound").map((s) => s.name)).toEqual(
            expect.arrayContaining(["hit", "win"])
        );
        expect(script.errors()).toEqual([]);
    });
});
