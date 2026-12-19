import { BoxGeometry, Group, Mesh, Object3D } from "three";

const mockListeners = new Set<(dt: number) => void>();
jest.mock("@components/_3DExhibit-v2/three/events/emitter", () => ({
    __esModule: true,
    default: {
        on: (_: string, fn: any) => mockListeners.add(fn),
        off: (_: string, fn: any) => mockListeners.delete(fn),
    },
}));
jest.mock("@components/_3DExhibit-v2/three/events/events", () => ({
    __esModule: true,
    default: { UPDATE: "update" },
}));
const mockContinuous = jest.fn();
jest.mock("@components/_3DExhibit-v2/three/utils/renderDemand", () => ({
    RenderDemand: { setContinuous: (...a: any[]) => mockContinuous(...a) },
}));

import { AvatarWalker, footOffset } from "./AvatarWalker";

/** An avatar 2 m tall, centred on its origin like placed avatars. */
function avatar() {
    const root = new Group() as Object3D & Record<string, any>;
    const body = new Mesh(new BoxGeometry(0.6, 2, 0.4));
    root.add(body);
    root.renderMesh = body;
    root.position.set(0, 1, 0);
    root.userData = { id: "pup" };
    root.isAvatarModel = true;
    root.activeAnimations = { "avatar:idle": true };
    root.prepareAnimations = jest.fn(() => Promise.resolve());
    root.playAnimation = jest.fn(
        (n: string) => (root.activeAnimations[n] = true)
    );
    root.stopAnimation = jest.fn(
        (n: string) => delete root.activeAnimations[n]
    );
    const scene = new Group();
    scene.add(root);
    return root;
}

function run(seconds: number) {
    for (let t = 0; t < seconds; t += 0.05) {
        mockListeners.forEach((fn) => fn(0.05));
    }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
    mockListeners.clear();
    mockContinuous.mockClear();
});

it("measures how far the origin sits above the feet", () => {
    expect(footOffset(avatar())).toBeCloseTo(1);
});

it("walks on the floor with its walk clip, then turns and restores its clips", async () => {
    const pup = avatar();
    const walker = new AvatarWalker(pup);
    expect(walker.position.y).toBeCloseTo(0);

    const arrived = walker.walkTo({ x: 0, y: 0, z: 2 }, Math.PI / 2);
    await flush();
    run(0.2);
    expect(pup.activeAnimations).toEqual({ "avatar:walk": true });
    expect(mockContinuous).toHaveBeenLastCalledWith("ai-avatar-pup", true);

    run(3);
    await expect(arrived).resolves.toBe(true);
    // Feet on the floor, origin back at mid-body.
    expect(pup.position.z).toBeCloseTo(2);
    expect(pup.position.y).toBeCloseTo(1);
    expect(pup.rotation.y).toBeCloseTo(Math.PI / 2);
    expect(pup.activeAnimations).toEqual({ "avatar:idle": true });
    expect(mockContinuous).toHaveBeenLastCalledWith("ai-avatar-pup", false);
});

it("goes home, and dispose puts it back where it was placed", async () => {
    const pup = avatar();
    const walker = new AvatarWalker(pup);
    walker.walkTo({ x: 3, y: 0, z: 0 });
    await flush();
    run(1);
    walker.dispose();
    expect(pup.position.toArray()).toEqual([0, 1, 0]);
    expect(pup.rotation.y).toBe(0);
    expect(mockListeners.size).toBe(0);
});
