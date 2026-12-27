import { collisionMeshes, worldTriangles } from "./worldNavmesh";

jest.mock("@components/_3DExhibit-v2/three/constants", () => ({
    CURRENT_SPACE: null,
}));
jest.mock("@components/_3DExhibit-v2/three/camera", () => ({
    __esModule: true,
    default: {},
}));

const mesh = (name: string, children: any[] = []) => ({
    name,
    isMesh: true,
    geometry: {},
    children,
});

it("builds from the space's colliders, leaving avatars out", () => {
    const avatar = { isAvatarModel: true, children: [mesh("body")] };
    const ai = { userData: { ai: { enabled: true } }, children: [mesh("bot")] };
    const group = {
        updateWorldMatrix: jest.fn(),
        children: [mesh("floor"), avatar, ai, { children: [mesh("wall")] }],
    };
    const names = collisionMeshes({ colliders: [group] }).map(
        (m: any) => m.name
    );
    expect(names).toEqual(["floor", "wall"]);
    expect(group.updateWorldMatrix).toHaveBeenCalledWith(true, true);
});

it("uses the whole scene when the space has no colliders", () => {
    const scene = { children: [mesh("ground")] };
    const names = collisionMeshes({
        colliders: [],
        scene: { spaceScene: scene },
    }).map((m: any) => m.name);
    expect(names).toEqual(["ground"]);
    expect(collisionMeshes(null)).toEqual([]);
});

it("reads triangles in world space, each also turned the other way", () => {
    const { BufferGeometry, Float32BufferAttribute, Matrix4 } =
        jest.requireActual("three");
    const geometry = new BufferGeometry();
    geometry.setAttribute(
        "position",
        new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 0, 1], 3)
    );
    const floor = {
        geometry,
        matrixWorld: new Matrix4().makeTranslation(10, 2, 0),
        updateWorldMatrix: jest.fn(),
    };
    const { positions, indices } = worldTriangles([floor, { geometry: {} }]);
    expect(Array.from(positions)).toEqual([10, 2, 0, 11, 2, 0, 10, 2, 1]);
    // Both windings: whichever way the floor faces, one faces up.
    expect(Array.from(indices)).toEqual([0, 1, 2, 0, 2, 1]);
});
