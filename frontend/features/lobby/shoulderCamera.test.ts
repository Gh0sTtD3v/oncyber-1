import {
    advanceShoulderCamera,
    createShoulderCameraState,
    facingAmount,
    readShoulderCameraSettings,
    shoulderLeft,
    SHOULDER_CAMERA_DEFAULTS,
} from "./shoulderCamera";

const on = { ...SHOULDER_CAMERA_DEFAULTS, enabled: true };

function settle(
    heading: number,
    cameraYaw: number,
    settings = on,
    seconds = 6
) {
    const state = createShoulderCameraState();
    let frame = advanceShoulderCamera(
        state,
        { heading, cameraYaw, dt: 0 },
        settings,
        5
    );
    for (let t = 0; t < seconds; t += 1 / 60) {
        frame = advanceShoulderCamera(
            state,
            { heading, cameraYaw, dt: 1 / 60 },
            settings,
            5
        );
    }
    return { state, frame };
}

describe("shoulder camera", () => {
    it("is on unless the address asks for the classic camera", () => {
        expect(readShoulderCameraSettings("").enabled).toBe(true);
        expect(readShoulderCameraSettings("?camera=classic").enabled).toBe(
            false
        );
        const { frame } = settle(0, 0, {
            ...SHOULDER_CAMERA_DEFAULTS,
            enabled: false,
        });
        expect(frame.distanceScale).toBe(1);
        expect(frame.side).toBe(0);
    });

    it("reads and clamps the tuning parameters", () => {
        const s = readShoulderCameraSettings(
            "?camera=shoulder&camside=0.2&camnear=0.4&camfar=9"
        );
        expect(s).toEqual({ enabled: true, side: 0.2, near: 0.4, far: 1.5 });
        expect(readShoulderCameraSettings("?camnear=1.2&camfar=0.5").far).toBe(
            1.2
        );
        expect(readShoulderCameraSettings("?camside=abc").side).toBe(
            SHOULDER_CAMERA_DEFAULTS.side
        );
    });

    it("measures how much the avatar faces the camera", () => {
        expect(facingAmount(0, 0)).toBeCloseTo(0);
        expect(facingAmount(Math.PI, 0)).toBeCloseTo(1);
        expect(facingAmount(Math.PI / 2, 0)).toBeCloseTo(0.5);
        expect(facingAmount(0.1, 0.1 + 2 * Math.PI)).toBeCloseTo(0);
    });

    it("stays close behind and slightly to the right with the avatar's back to the camera", () => {
        const { frame } = settle(1, 1);
        expect(frame.distanceScale).toBeCloseTo(on.near, 3);
        expect(frame.side).toBeCloseTo(on.side * 5, 3);
    });

    it("pulls back as the avatar turns to face the camera", () => {
        const back = settle(0, 0).frame.distanceScale;
        const side = settle(Math.PI / 2, 0).frame.distanceScale;
        const front = settle(Math.PI, 0).frame.distanceScale;
        expect(back).toBeLessThan(side);
        expect(side).toBeLessThan(front);
        expect(front).toBeCloseTo(on.far, 3);
    });

    it("follows the turn exactly, with no lag of its own", () => {
        const { state } = settle(0, 0);
        const half = advanceShoulderCamera(
            state,
            { heading: Math.PI / 2, cameraYaw: 0, dt: 1 / 60 },
            on,
            5
        );
        expect(half.distanceScale).toBeCloseTo((on.near + on.far) / 2, 3);
        const front = advanceShoulderCamera(
            state,
            { heading: Math.PI, cameraYaw: 0, dt: 1 / 60 },
            on,
            5
        );
        expect(front.distanceScale).toBeCloseTo(on.far, 3);
    });

    it("fades out when inactive", () => {
        const { state } = settle(0, 0);
        let frame = advanceShoulderCamera(
            state,
            { heading: 0, cameraYaw: 0, dt: 1 / 60, active: false },
            on,
            5
        );
        expect(Math.abs(frame.side)).toBeGreaterThan(0);
        for (let i = 0; i < 600; i++) {
            frame = advanceShoulderCamera(
                state,
                { heading: 0, cameraYaw: 0, dt: 1 / 60, active: false },
                on,
                5
            );
        }
        expect(frame.side).toBeCloseTo(0, 3);
        expect(frame.distanceScale).toBeCloseTo(1, 3);
    });

    it("points to the camera's left", () => {
        // yaw 0: camera on +z looking toward -z, so its left is -x
        expect(shoulderLeft(0).x).toBeCloseTo(-1);
        expect(shoulderLeft(0).z).toBeCloseTo(0);
        // yaw 90°: camera on +x looking toward -x, so its left is +z
        expect(shoulderLeft(Math.PI / 2).x).toBeCloseTo(0);
        expect(shoulderLeft(Math.PI / 2).z).toBeCloseTo(1);
    });
});
