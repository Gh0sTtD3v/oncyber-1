import {
    TELEPORT_REACH,
    choosePointer,
    floorTarget,
    holdsController,
    pointsByItself,
} from "./vrPointer";

const controller = (targetRayMode, connected = true) => ({
    userData: { connected, targetRayMode },
});
const head = { head: true };

describe("choosePointer", () => {
    test("a controller points", () => {
        const right = controller("tracked-pointer");
        expect(choosePointer({ controllers: [right, null], head })).toBe(right);
    });

    test("the controller that clicked last keeps pointing", () => {
        const left = controller("tracked-pointer");
        const right = controller("tracked-pointer");
        expect(
            choosePointer({ controllers: [left, right], last: right, head })
        ).toBe(right);
        expect(choosePointer({ controllers: [left, right], head })).toBe(left);
    });

    test("a headset's gaze source, or none at all, points with the head", () => {
        expect(
            choosePointer({ controllers: [controller("gaze"), null], head })
        ).toBe(head);
        expect(choosePointer({ controllers: [null, null], head })).toBe(head);
        expect(
            choosePointer({
                controllers: [controller("tracked-pointer", false)],
                head,
            })
        ).toBe(head);
    });

    test("a controller put down hands back to the head", () => {
        const right = controller("tracked-pointer", false);
        expect(choosePointer({ controllers: [right], last: right, head })).toBe(
            head
        );
    });
});

test("transient pointers (look and pinch) point while held", () => {
    expect(pointsByItself(controller("transient-pointer"))).toBe(true);
    expect(pointsByItself(controller("screen"))).toBe(false);
    expect(pointsByItself(null)).toBe(false);
});

describe("floorTarget", () => {
    const at = { x: 1, y: 0, z: -3 };
    test.each([
        ["a floor ahead", { distance: 3, position: at, normalY: 1 }, at],
        ["a gentle ramp", { distance: 3, position: at, normalY: 0.8 }, at],
        ["a wall", { distance: 3, position: at, normalY: 0 }, null],
        ["a steep slope", { distance: 3, position: at, normalY: 0.5 }, null],
        ["a ceiling", { distance: 3, position: at, normalY: -1 }, null],
        [
            "a floor too far",
            { distance: TELEPORT_REACH + 1, position: at, normalY: 1 },
            null,
        ],
        ["nothing", null, null],
    ])("%s", (_, hit, target) => {
        expect(floorTarget(hit)).toBe(target);
    });
});

describe("holdsController", () => {
    const hand = () => ({
        userData: {
            connected: true,
            targetRayMode: "tracked-pointer",
            hand: true,
        },
    });

    test("a controller in hand", () => {
        expect(holdsController([controller("tracked-pointer"), null])).toBe(
            true
        );
        expect(holdsController([hand(), controller("tracked-pointer")])).toBe(
            true
        );
    });

    test("tracked hands, a gaze source or nothing: no controller", () => {
        expect(holdsController([hand(), hand()])).toBe(false);
        expect(holdsController([controller("gaze"), null])).toBe(false);
        expect(holdsController([null, null])).toBe(false);
        expect(
            holdsController([controller("tracked-pointer", false), null])
        ).toBe(false);
    });
});
