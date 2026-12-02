import { BODYSUIT, type FigureSuit } from "./style";
import { easeSeat, fitSuit, limbsOf, type FigureLimbs } from "./suit";

/** A skeleton's bones, named as the figure's are, and where each rests. */
const BONES: [name: string, x: number, y: number, z: number][] = [
    ["J_Bip_C_Hips", 0, 1, 0],
    ["J_Bip_C_Neck", 0, 1.44, 0.01],
    ["J_Bip_C_Head", 0, 1.53, 0.02],
    ["J_Bip_L_UpperArm", -0.15, 1.39, -0.004],
    ["J_Bip_L_LowerArm", -0.37, 1.38, -0.01],
    ["J_Bip_L_Hand", -0.62, 1.38, -0.026],
    ["J_Bip_R_UpperArm", 0.15, 1.39, -0.004],
    ["J_Bip_L_UpperLeg", -0.08, 0.95, 0],
    ["J_Bip_L_Foot", -0.05, 0.1, 0],
];
const names = BONES.map(([name]) => name);
const joints = BONES.flatMap(([, x, y, z]) => [x, y, z]);

const LIMBS: FigureLimbs = {
    shoulder: 0.15,
    wrist: 0.62,
    hip: 0.95,
    ankle: 0.1,
    neck: 1.44,
    head: 1.53,
    thigh: 0.08,
    arm: 1.38,
    shoulderZ: -0.004,
    wristZ: -0.026,
};

describe("a figure's limbs", () => {
    it("are read from where its bones rest, by how their names end", () => {
        expect(limbsOf(names, joints)).toEqual(LIMBS);
    });

    it("are how far out a joint is, whichever side its bone is on", () => {
        const mirrored = joints.map((value, i) => (i % 3 ? value : -value));
        expect(limbsOf(names, mirrored)).toEqual(LIMBS);
    });

    it("are nothing for a skeleton without the bones a suit is fitted to", () => {
        const without = names.filter((name) => !name.endsWith("_L_Hand"));
        expect(limbsOf(without, joints)).toBeNull();
        expect(limbsOf([], [])).toBeNull();
    });

    it("are nothing for a figure that does not rest standing, arms out", () => {
        const put = (bone: string, axis: number, value: number) => {
            const moved = joints.slice();
            moved[names.indexOf(bone) * 3 + axis] = value;
            return moved;
        };
        // A wrist nearer the middle than its shoulder, a hip under its
        // ankle, a head under its neck.
        expect(limbsOf(names, put("J_Bip_L_Hand", 0, -0.1))).toBeNull();
        expect(limbsOf(names, put("J_Bip_L_UpperLeg", 1, 0.05))).toBeNull();
        expect(limbsOf(names, put("J_Bip_C_Head", 1, 1.4))).toBeNull();
    });
});

describe("a bodysuit on a character", () => {
    it("has its lengths in metres, each a share of the wearer's own limbs", () => {
        const fitted = fitSuit(BODYSUIT, LIMBS);
        // A sleeve nearly to the wrist; a leg to the ankle.
        expect(fitted.sleeve).toBeCloseTo(0.15 + 0.97 * 0.47, 6);
        expect(fitted.leg).toBeCloseTo(0.1, 6);
        // The top ends at the hips, with a band above its hem.
        expect(fitted.hem).toBeCloseTo(0.95, 6);
        expect(fitted.band).toBeCloseTo(0.95 + 0.14 * 0.49, 6);
        // A stand-up collar, from the neck's joint part of the way to
        // the head's, notched in front.
        expect(fitted.neck).toBe(1.44);
        expect(fitted.collar).toBeCloseTo(1.44 + 0.4 * 0.09, 6);
        expect(fitted.dip).toBeCloseTo(0.45 * 0.09, 6);
        // The stripe: its half width, and where it ends down the back.
        expect(fitted.stripe).toBeCloseTo(0.15 * 0.15, 6);
        expect(fitted.stripeEnd).toBeCloseTo(1.44 - 0.3 * 0.49, 6);
        // A side panel's half width; it runs on under the arm to the cuff.
        expect(fitted.panel).toBeCloseTo(0.37 * 0.15, 6);
        expect(fitted.gusset).toBeCloseTo(fitted.sleeve, 6);
        // A shoe to the ankle, on a sole.
        expect(fitted.shoe).toBeCloseTo(0.1, 6);
        expect(fitted.sole).toBeCloseTo(0.022, 6);
        expect(fitted.seams).toBe(BODYSUIT.seams);
        // And the arm it is fitted to.
        expect(fitted).toMatchObject({
            shoulder: 0.15,
            wrist: 0.62,
            arm: 1.38,
            shoulderZ: -0.004,
            wristZ: -0.026,
        });
    });

    it("fits a longer-limbed wearer with the same cut", () => {
        const tall: FigureLimbs = { ...LIMBS, wrist: 0.7, hip: 1.05 };
        const [one, other] = [
            fitSuit(BODYSUIT, LIMBS),
            fitSuit(BODYSUIT, tall),
        ];
        expect(other.sleeve).toBeGreaterThan(one.sleeve);
        expect((other.sleeve - 0.15) / (0.7 - 0.15)).toBeCloseTo(
            (one.sleeve - 0.15) / (0.62 - 0.15),
            6
        );
        expect(other.hem).toBeCloseTo(1.05, 6);
        expect(other.leg).toBeCloseTo(one.leg, 6);
    });

    it("leaves out a part that has no length", () => {
        const cut: FigureSuit = {
            ...BODYSUIT,
            sleeve: 0,
            leg: 0,
            shoe: 0,
            stripe: [0, 0.3],
            panel: 0,
            gusset: 0,
        };
        const fitted = fitSuit(cut, LIMBS);
        // No sleeve past the shoulder, no leg below the hips, no shoe.
        expect(fitted.sleeve).toBe(0.15);
        expect(fitted.gusset).toBe(0.15);
        expect(fitted.leg).toBe(0.95);
        expect(fitted.shoe).toBe(0);
        expect(fitted.stripe).toBe(0);
        expect(fitted.panel).toBe(0);
    });

    it("keeps to what a figure has, whatever a style asks for", () => {
        const wild: FigureSuit = {
            ...BODYSUIT,
            sleeve: 9,
            leg: -3,
            collar: NaN,
            stripe: [5, 7],
            seams: 4,
        };
        const fitted = fitSuit(wild, LIMBS);
        expect(fitted.sleeve).toBeLessThanOrEqual(0.15 + 1.2 * 0.47 + 1e-9);
        expect(fitted.leg).toBe(0.95);
        expect(fitted.collar).toBe(1.44);
        expect(fitted.stripe).toBeCloseTo(0.15, 6);
        expect(fitted.stripeEnd).toBeCloseTo(fitted.hem, 6);
        expect(fitted.seams).toBe(1);
    });
});

/**
 * A seat to try easing on: a sheet facing backwards (the figure faces
 * the other way along its depth), from the knees to the waist, with a
 * groove down its middle 3 cm deep and 4 cm wide. Vertices 2 cm apart
 * across and 2 cm apart up and down.
 */
function grooved() {
    const [across, up] = [13, 28];
    const positions = new Float32Array(across * up * 3);
    const normals = new Float32Array(across * up * 3);
    const at = (i: number, j: number) => j * across + i;
    for (let j = 0; j < up; j++)
        for (let i = 0; i < across; i++) {
            const x = (i - 6) * 0.02;
            // How far in the groove goes at this distance from the middle.
            const dip = 0.03 * Math.max(0, 1 - Math.abs(x) / 0.04);
            positions.set([x, 0.6 + j * 0.02, 0.08 - dip], at(i, j) * 3);
            // Its walls face the middle; the rest faces straight back.
            const lean = Math.abs(x) < 0.04 && x !== 0 ? -Math.sign(x) : 0;
            const long = Math.hypot(lean * 0.75, 1);
            normals.set([(lean * 0.75) / long, 0, 1 / long], at(i, j) * 3);
        }
    const index: number[] = [];
    for (let j = 0; j + 1 < up; j++)
        for (let i = 0; i + 1 < across; i++)
            index.push(
                at(i, j),
                at(i + 1, j),
                at(i, j + 1),
                at(i + 1, j),
                at(i + 1, j + 1),
                at(i, j + 1)
            );
    return { positions, normals, index, at };
}
/** Facing forwards along -z: backwards is +z. */
const FORWARD = -1;
const SEAT = { hip: 0.95, ankle: 0.1, thigh: 0.08 };

describe("a suit eased over a seat", () => {
    it("is drawn taut across the groove between the cheeks, at 1", () => {
        const seat = grooved();
        const before = seat.positions.slice();
        const eased = new Float32Array(seat.positions.length / 3);
        const moved = easeSeat(seat, SEAT, FORWARD, 1, eased);
        expect(moved).toBeGreaterThan(0);
        // Well within the stretch, the groove is level with its sides.
        for (const j of [16, 17, 18])
            for (const i of [5, 6, 7])
                expect(seat.positions[seat.at(i, j) * 3 + 2]).toBeCloseTo(
                    0.08,
                    6
                );
        // And where everything round a vertex is level too, it faces
        // straight back, as what lies across the groove does.
        for (const j of [17, 18])
            for (const i of [5, 6, 7]) {
                const v = seat.at(i, j);
                expect(seat.normals[v * 3]).toBeCloseTo(0, 5);
                expect(seat.normals[v * 3 + 2]).toBeCloseTo(1, 5);
            }
        // The bottom of the groove went all the way, and says so.
        expect(eased[seat.at(6, 17)]).toBeCloseTo(1, 6);
        // What was not in the groove has not moved, and nothing has
        // moved but backwards.
        for (let v = 0; v < before.length / 3; v++) {
            expect(seat.positions[v * 3]).toBe(before[v * 3]);
            expect(seat.positions[v * 3 + 1]).toBe(before[v * 3 + 1]);
            expect(seat.positions[v * 3 + 2]).toBeGreaterThanOrEqual(
                before[v * 3 + 2]
            );
            if (Math.abs(before[v * 3]) >= 0.04) {
                expect(seat.positions[v * 3 + 2]).toBe(before[v * 3 + 2]);
                expect(eased[v]).toBe(0);
            }
        }
    });

    it("goes part of the way for part of the amount", () => {
        const [whole, half] = [grooved(), grooved()];
        const eased = new Float32Array(half.positions.length / 3);
        easeSeat(whole, SEAT, FORWARD, 1);
        easeSeat(half, SEAT, FORWARD, 0.5, eased);
        const v = half.at(6, 17);
        expect(half.positions[v * 3 + 2]).toBeCloseTo(0.065, 6);
        expect(eased[v]).toBeCloseTo(0.5, 6);
        // Half way to where the whole of it goes, everywhere.
        for (let at = 2; at < half.positions.length; at += 3)
            expect(half.positions[at]).toBeCloseTo(
                (whole.positions[at] + grooved().positions[at]) / 2,
                6
            );
    });

    it("leaves the legs below the seat and the back above it as they are", () => {
        const seat = grooved();
        const before = seat.positions.slice();
        easeSeat(seat, SEAT, FORWARD, 1);
        // Under where the legs part (0.878 here) each leg is its own,
        // and above the small of the back (1.035) is no seat.
        for (let v = 0; v < before.length / 3; v++) {
            const y = before[v * 3 + 1];
            if (y < 0.84 || y > 1.035)
                expect(seat.positions[v * 3 + 2]).toBe(before[v * 3 + 2]);
        }
        // It comes in gradually at either end.
        const depth = (j: number) => seat.positions[seat.at(6, j) * 3 + 2];
        expect(depth(14)).toBeGreaterThan(depth(13));
        expect(depth(14)).toBeLessThan(depth(16));
        expect(depth(21)).toBeLessThan(depth(19));
    });

    it("does nothing at 0, and nothing to what faces forwards", () => {
        const seat = grooved();
        const before = seat.positions.slice();
        expect(easeSeat(seat, SEAT, FORWARD, 0)).toBe(0);
        expect(seat.positions).toEqual(before);
        // The same sheet, on a figure that faces the other way: it is
        // that figure's front.
        expect(easeSeat(seat, SEAT, 1, 1)).toBe(0);
        expect(seat.positions).toEqual(before);
    });
});
