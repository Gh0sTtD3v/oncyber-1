import { PerspectiveCamera } from "three";
import { PlayerState } from "./playerstate";

jest.mock(
    "@3constants",
    () => ({
        IS_FIRST_PERSON: false,
        IS_MOBILE: true,
        ORIENTATION: "portrait",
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

test("an upright phone walks at the same pace as the keyboard, not a run", () => {
    const state = new PlayerState({});
    state.setFloorContact(true);
    state.speed = 100;
    state.keyStates.KeyW = true;
    state.joystickStates.ANGLE = 90;
    state.keyControls(1 / 60, new PerspectiveCamera());
    expect(state.currentSpeed).toBeCloseTo(50);
});
