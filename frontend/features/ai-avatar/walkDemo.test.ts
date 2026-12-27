import { Group, Object3D } from "three";

const mockApplyMove = jest.fn((..._: any[]) => Promise.resolve(true));
jest.mock("./avatarMoves", () => ({
    applyMove: (...args: any[]) => mockApplyMove(...args),
}));

import { demoRoute, findAvatars, walkDemo } from "./walkDemo";

function scene() {
    const root = new Group();
    for (const name of ["Lemon", "Jane"]) {
        const avatar = new Object3D() as any;
        avatar.isAvatarModel = true;
        avatar.userData = { name };
        root.add(avatar);
    }
    root.add(new Object3D());
    return root;
}

beforeEach(() => mockApplyMove.mockClear());

it("walks ahead right, ahead left, then home", async () => {
    expect(demoRoute({ x: 1, z: 2 })).toEqual([
        { x: 4, z: -1 },
        { x: -2, z: -1 },
    ]);
    await expect(walkDemo(scene(), { x: 0, z: 0 }, "Lemon")).resolves.toBe(
        true
    );
    expect(mockApplyMove.mock.calls.map(([, plan]) => plan)).toEqual([
        { type: "walk", x: 3, y: 0, z: -3, face: null },
        { type: "walk", x: -3, y: 0, z: -3, face: null },
        { type: "home" },
    ]);
});

it("walks every placed avatar, or none when the name matches none", async () => {
    expect(findAvatars(scene())).toHaveLength(2);
    await expect(walkDemo(scene(), { x: 0, z: 0 }, "Nobody")).resolves.toBe(
        false
    );
    expect(mockApplyMove).not.toHaveBeenCalled();
});
