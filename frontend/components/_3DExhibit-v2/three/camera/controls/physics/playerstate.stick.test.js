import { PerspectiveCamera } from "three";
import { PlayerState } from "./playerstate";

jest.mock(
    "@3constants",
    () => ({
        IS_FIRST_PERSON: true,
        IS_MOBILE: false,
        ORIENTATION: "landscape",
        PORTRAIT: "portrait",
    }),
    { virtual: true }
);
jest.mock("@3emitter", () => ({ on: jest.fn(), off: jest.fn() }), {
    virtual: true,
});
jest.mock("@3events", () => ({}), { virtual: true });
jest.mock("../../constants", () => {
    const { Vector3 } = require("three");
    return {
        DIRECTION: {
            FORWARD: new Vector3(0, 0, 1),
            BACKWARD: new Vector3(0, 0, -1),
            LEFT: new Vector3(1, 0, 0),
            RIGHT: new Vector3(-1, 0, 0),
        },
    };
});
jest.mock("@components/_3DExhibit-v2/three/factory/player", () => ({
    main: { deactivated: false },
}));

/** A head turned `degrees` to the left, looking a little down. */
function head(degrees) {
    const camera = new PerspectiveCamera();
    camera.rotation.set(-0.3, (degrees * Math.PI) / 180, 0, "YXZ");
    camera.updateMatrixWorld();
    return camera;
}

function push(stick, camera) {
    const state = new PlayerState({});
    state.setFloorContact(true);
    state.speed = 100;
    state.stick = stick;
    state.keyControls(1 / 60, camera);
    return state.veclocity;
}

describe("a VR thumbstick", () => {
    test("walks where the head faces, as far as it is pushed", () => {
        const ahead = push({ x: 0, z: 1 }, head(0));
        expect(ahead.x).toBeCloseTo(0);
        expect(ahead.z).toBeCloseTo((-100 * 1) / 60);

        // the head turned a quarter left: ahead is -x
        const turned = push({ x: 0, z: 0.5 }, head(90));
        expect(turned.x).toBeCloseTo((-100 * 0.5) / 60);
        expect(turned.z).toBeCloseTo(0);
    });

    test("walks sideways when pushed sideways", () => {
        const right = push({ x: 1, z: 0 }, head(0));
        expect(right.x).toBeCloseTo(100 / 60);
        expect(right.z).toBeCloseTo(0);
    });

    test("at rest, does nothing", () => {
        const still = push({ x: 0, z: 0 }, head(30));
        expect(still.length()).toBe(0);
        expect(push(null, head(30)).length()).toBe(0);
    });
});
