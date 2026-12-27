jest.mock("@components/_3DExhibit-v2/three/utils/renderDemand", () => ({
    RenderDemand: { invalidate: jest.fn() },
}));
const mockNavmesh = {
    outline: () => ({
        positions: [0, 0, 0, 1, 0, 0, 0, 0, 1],
        indices: [0, 1, 2],
    }),
};
let mockSpace: any;
let mockReset: (() => void) | null = null;
jest.mock("./worldNavmesh", () => ({
    currentSpace: () => mockSpace,
    worldNavmesh: async () => mockNavmesh,
    onNavmeshReset: (listener: () => void) => {
        mockReset = listener;
        return () => (mockReset = null);
    },
}));

import { Object3D } from "three";
import { outlineObject, showWalkableArea } from "./navmeshOverlay";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

it("draws the walkable area's triangles, lifted off the floor", () => {
    const object = outlineObject(mockNavmesh.outline());
    expect(object.userData.navmeshOverlay).toBe(true);
    expect(object.position.y).toBeGreaterThan(0);
    const mesh: any = object.children[0];
    expect(mesh.geometry.index.count).toBe(3);
});

it("shows it at the scene's root, redraws on a rebuild, and hides it", async () => {
    const root = new Object3D();
    const spaceScene = new Object3D();
    root.add(spaceScene);
    mockSpace = { scene: { spaceScene } };

    showWalkableArea(true);
    await flush();
    const overlays = () =>
        root.children.filter((c) => c.userData.navmeshOverlay);
    expect(overlays()).toHaveLength(1);

    mockReset?.();
    await flush();
    expect(overlays()).toHaveLength(1);

    showWalkableArea(false);
    expect(overlays()).toHaveLength(0);
    expect(mockReset).toBeNull();
});
