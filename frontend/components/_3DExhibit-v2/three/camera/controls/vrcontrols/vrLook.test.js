import {
    BODY,
    bodyFit,
    scaleFor,
    EYE_METRES,
    FLOOR_DWELL,
    FLOOR_DWELL_START,
    followHead,
    ringArcIndices,
    stepFloorDwell,
    vrWorldScale,
    VR_SCALE_MAX,
} from "./vrLook";

const DOWN_20 = { x: 0, y: -Math.sin(0.35), z: -Math.cos(0.35) };
const turned = (degrees) => {
    const a = (degrees * Math.PI) / 180;
    return {
        x: -Math.sin(a) * DOWN_20.z * -1,
        y: DOWN_20.y,
        z: Math.cos(a) * DOWN_20.z,
    };
};

/** Looks for `seconds` in steps of `dt`; returns the moves and the last step. */
function look(state, direction, seconds, { onFloor = true, dt = 0.1 } = {}) {
    let moves = 0;
    let step = { state, progress: 0, move: false };
    for (let t = 0; t < seconds - 1e-9; t += dt) {
        step = stepFloorDwell(step.state, { look: direction, onFloor, dt });
        if (step.move) moves += 1;
    }
    return { ...step, moves };
}

describe("stepFloorDwell", () => {
    test("a steady look at the floor moves there once the hold is up", () => {
        const early = look(FLOOR_DWELL_START, DOWN_20, FLOOR_DWELL.HOLD - 0.2);
        expect(early.moves).toBe(0);
        expect(early.progress).toBeGreaterThan(0.7);
        const done = look(FLOOR_DWELL_START, DOWN_20, FLOOR_DWELL.HOLD + 0.2);
        expect(done.moves).toBe(1);
    });

    test("a look held on after a move does not carry you on", () => {
        expect(look(FLOOR_DWELL_START, DOWN_20, 10).moves).toBe(1);
    });

    test("turning the head counts again after a move", () => {
        const first = look(FLOOR_DWELL_START, DOWN_20, FLOOR_DWELL.HOLD + 0.2);
        const second = look(first.state, turned(20), FLOOR_DWELL.HOLD + 0.3);
        expect(second.moves).toBe(1);
    });

    test("looking around, or away from the floor, starts the count again", () => {
        let state = look(FLOOR_DWELL_START, DOWN_20, 1).state;
        state = look(state, turned(10), 1).state;
        expect(look(state, turned(10), 0.3).moves).toBe(0);
        const away = look(FLOOR_DWELL_START, DOWN_20, 1);
        const off = look(away.state, DOWN_20, 0.1, { onFloor: false });
        expect(off.progress).toBe(0);
        expect(look(off.state, DOWN_20, 1).moves).toBe(0);
    });
});

describe("vrWorldScale", () => {
    test("a space in metres stays as it is, an older one is sized to a person", () => {
        expect(vrWorldScale(EYE_METRES)).toBeCloseTo(1);
        expect(vrWorldScale(2.8)).toBeCloseTo(2.8 / EYE_METRES);
    });

    test("odd heights stay within reason", () => {
        expect(vrWorldScale(0)).toBe(1);
        expect(vrWorldScale(undefined)).toBe(1);
        expect(vrWorldScale(100)).toBe(VR_SCALE_MAX);
        expect(vrWorldScale(0.1)).toBe(0.5);
    });

    test("the older spaces' eye heights (11 to 22 units) are all sized to a person", () => {
        for (const eye of [11, 12, 15, 17, 18, 22]) {
            expect(vrWorldScale(eye) * EYE_METRES).toBeCloseTo(eye);
        }
    });
});

describe("followHead", () => {
    test("the body stays while the head turns a little", () => {
        expect(followHead(0, BODY.TWIST * 0.9)).toBe(0);
    });

    test("then keeps up, either way and across a half turn", () => {
        expect(followHead(0, BODY.TWIST + 0.5)).toBeCloseTo(0.5);
        expect(followHead(0, -BODY.TWIST - 0.5)).toBeCloseTo(-0.5);
        // Across the half turn: from just under +180 degrees to just past it.
        const head = -Math.PI + 0.1 + BODY.TWIST + 0.2;
        const body = followHead(Math.PI - 0.1, head);
        expect(Math.cos(body - head)).toBeCloseTo(Math.cos(BODY.TWIST));
    });
});

describe("bodyFit", () => {
    test("an avatar whose eyes are already at the camera is left alone", () => {
        expect(bodyFit({ eye: 1.65, head: 1.65 / BODY.EYES + 0.02 })).toBe(1);
    });

    test("otherwise drawn so its eyes, under the top of its head, are at the camera", () => {
        // A space in metres: the camera at the top of the head; drawn taller.
        expect(bodyFit({ eye: 1.8, head: 1.8 }) * 1.8 * BODY.EYES).toBeCloseTo(
            1.8
        );
        // Older spaces, eyes of their own.
        expect(bodyFit({ eye: 2.3, head: 3.34 })).toBeCloseTo(
            2.3 / BODY.EYES / 3.34
        );
        expect(bodyFit({ eye: 2.8, head: 1.8 })).toBeCloseTo(
            2.8 / BODY.EYES / 1.8
        );
    });

    test("without heights, or far off, within reason", () => {
        expect(bodyFit({ eye: 0, head: 2 })).toBe(1);
        expect(bodyFit({ eye: 2, head: undefined })).toBe(1);
        expect(bodyFit({ eye: 10, head: 1 })).toBe(3);
    });
});

describe("scaleFor", () => {
    test("draws the avatar the given times as big", () => {
        const minimum = 1 / 4.5;
        const drawn = (scale) => minimum + (1 - minimum) * scale;
        for (const [scale, factor] of [
            [0.18, 0.69],
            [1, 1.5],
            [0, 2],
        ]) {
            expect(drawn(scaleFor(scale, factor, minimum))).toBeCloseTo(
                drawn(scale) * factor
            );
        }
    });
});

describe("ringArcIndices", () => {
    it("draws nothing at the start and the whole ring at the end", () => {
        expect(ringArcIndices(0, 64)).toBe(0);
        expect(ringArcIndices(1, 64)).toBe(64 * 6);
    });

    it("draws whole segments in proportion", () => {
        expect(ringArcIndices(0.5, 64)).toBe(32 * 6);
        expect(ringArcIndices(1.4 / 1.5, 64)).toBe(60 * 6);
    });

    it("keeps out-of-range progress inside the ring", () => {
        expect(ringArcIndices(-1, 64)).toBe(0);
        expect(ringArcIndices(2, 64)).toBe(64 * 6);
        expect(ringArcIndices(undefined, 64)).toBe(0);
    });
});
