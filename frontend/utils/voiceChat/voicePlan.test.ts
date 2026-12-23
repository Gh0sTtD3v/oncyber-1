import { planPan, planVolume, readVoicePlan, VOICE_PAN_MAX } from "./voicePlan";
import { voicePlace } from "@features/games/social/gameSocial";

const plan = (radius: number, floor: number, peers: Array<[string, number]>) =>
    readVoicePlan({ r: radius, f: floor, u: 1, a: null, p: peers })!;

describe("voice plan in the browser", () => {
    test("reads the wire form and drops what is malformed", () => {
        const read = readVoicePlan({
            r: 20,
            f: 0.25,
            u: 1.9,
            a: ["bench", "group", 2],
            p: [["a", 3], ["b", 4 | 1], [5, 1], ["c"], "d"],
        })!;
        expect(read.radius).toBe(20);
        expect(read.unitsPerMeter).toBe(1.9);
        expect(read.area).toEqual({ id: "bench", mode: "group", count: 2 });
        expect([...read.peers.values()]).toEqual([
            { id: "a", hear: true, send: true, mode: "near" },
            { id: "b", hear: true, send: false, mode: "area" },
        ]);
        expect(readVoicePlan({ p: "x" })).toBeNull();
        expect(readVoicePlan(null)).toBeNull();
    });

    test("volume: full up close, gentle fade to the edge, silent past it", () => {
        const p = plan(20, 0, [["a", 1]]);
        expect(planVolume(p, "a", 2)).toBe(1);
        const mid = planVolume(p, "a", 11.5);
        expect(mid).toBeGreaterThan(0.15);
        expect(mid).toBeLessThan(1);
        expect(planVolume(p, "a", 20)).toBeCloseTo(0.15);
        expect(planVolume(p, "a", 24)).toBe(0);
        // nearer is never quieter
        let last = 1;
        for (let d = 0; d <= 26; d += 0.5) {
            const v = planVolume(p, "a", d);
            expect(v).toBeLessThanOrEqual(last + 1e-9);
            last = v;
        }
    });

    test("volume: not heard is silent; area and stage are full; murmur is quiet; few people keep a floor", () => {
        expect(planVolume(plan(20, 0, [["a", 2]]), "a", 1)).toBe(0);
        expect(planVolume(plan(20, 0, [["a", 1 | 4]]), "a", 500)).toBe(1);
        expect(planVolume(plan(20, 0, [["a", 1 | 16]]), "a", 80)).toBe(1);
        expect(planVolume(plan(20, 0, [["a", 1 | 8]]), "a", 2)).toBeCloseTo(
            0.2
        );
        expect(planVolume(plan(100, 0.25, [["a", 1]]), "a", 90)).toBe(0.25);
        expect(planVolume(null, "a", 1)).toBe(0);
    });

    test("pan: right is right for a camera looking down -z, and never all one side", () => {
        const listener = { x: 0, z: 0, h: 0 };
        expect(planPan(listener, { x: 5, z: 0 })).toBeCloseTo(VOICE_PAN_MAX);
        expect(planPan(listener, { x: -5, z: 0 })).toBeCloseTo(-VOICE_PAN_MAX);
        expect(planPan(listener, { x: 0, z: -5 })).toBeCloseTo(0);
        // turned to face +x (heading -90°), a voice ahead on +x is centred
        expect(
            planPan({ x: 0, z: 0, h: -Math.PI / 2 }, { x: 5, z: 0 })
        ).toBeCloseTo(0);
        expect(planPan(listener, { x: 0, z: 0 })).toBe(0);
    });

    test("the game page's placed voices pan the same way (gameSocial has its own copy)", () => {
        const listener = { x: 1, y: 0, z: 2, h: 0.7 };
        const poses = {
            listener,
            players: new Map([["a", { x: 4, y: 0, z: -3 }]]),
        };
        expect(voicePlace(poses, "a")!.pan).toBeCloseTo(
            planPan(listener, { x: 4, z: -3 })
        );
        expect(voicePlace(poses, "a")!.meters).toBeCloseTo(Math.hypot(3, 5));
        expect(voicePlace(poses, "b")).toBeNull();
    });
});
