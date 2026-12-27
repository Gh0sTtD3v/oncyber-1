import { Bone, BoxGeometry, Group, Mesh, Object3D } from "three";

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

import {
    AvatarWalker,
    WALK_CLIP_PACE,
    footOffset,
    modelYawOffset,
    walkClipRate,
    walkUnitsPerSecond,
    yawOf,
} from "./AvatarWalker";

const turn = (a: number) => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
import { UNITS_PER_METRE } from "./navmesh/navmeshConfig";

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

/** Shoulder bones, left at +X: the body faces +Z at the model's yaw 0. */
function withShoulders(root: any, turned = 0) {
    const rig = new Group();
    rig.rotation.y = turned;
    for (const [name, x] of [
        ["leftShoulder", 0.2],
        ["rightShoulder", -0.2],
    ] as const) {
        const bone = new Bone();
        bone.name = name;
        bone.position.set(x, 0.8, 0);
        rig.add(bone);
    }
    root.add(rig);
    return root;
}

it("measures which way a model faces from its shoulders", () => {
    expect(modelYawOffset(withShoulders(avatar()))).toBeCloseTo(0);
    // A model built facing -Z needs half a turn more.
    expect(
        Math.abs(modelYawOffset(withShoulders(avatar(), Math.PI)))
    ).toBeCloseTo(Math.PI);
    // Its placed rotation doesn't change the answer.
    const placed = withShoulders(avatar(), Math.PI);
    placed.rotation.y = 1;
    expect(Math.abs(modelYawOffset(placed))).toBeCloseTo(Math.PI);
    expect(modelYawOffset(avatar())).toBe(0);
});

it("a model built facing -Z faces where it walks and keeps its placed rotation", async () => {
    const pup = withShoulders(avatar(), Math.PI);
    pup.rotation.y = 0.5;
    const walker = new AvatarWalker(pup);
    const arrived = walker.walkTo({ x: 2, y: 0, z: 0 });
    await flush();
    run(0.5);
    // Heading +X is world yaw PI/2; the model needs half a turn more.
    expect(turn(pup.rotation.y)).toBeCloseTo(turn(Math.PI / 2 + Math.PI));
    run(3);
    await expect(arrived).resolves.toBe(true);
    walker.dispose();
    expect(pup.rotation.y).toBeCloseTo(0.5);
});

it("walks at its speed setting, faster when it's bigger", () => {
    const person = 1.8 * UNITS_PER_METRE;
    expect(walkUnitsPerSecond(1.4, person)).toBeCloseTo(1.4 * UNITS_PER_METRE);
    expect(walkUnitsPerSecond(1.4, person * 2)).toBeCloseTo(
        2.8 * UNITS_PER_METRE
    );
    // Unmeasurable: as a person.
    expect(walkUnitsPerSecond(1, 0)).toBeCloseTo(UNITS_PER_METRE);
});

it("plays the walk clip in step with the speed, times the stride", () => {
    expect(walkClipRate(WALK_CLIP_PACE, 1)).toBeCloseTo(1);
    expect(walkClipRate(WALK_CLIP_PACE * 2, 1)).toBeCloseTo(2);
    expect(walkClipRate(WALK_CLIP_PACE, 1.5)).toBeCloseTo(1.5);
});

it("sets the walk clip's rate while walking and puts it back after", async () => {
    const pup = avatar();
    const action = { timeScale: 1 };
    pup.actions = { "avatar:walk": action };
    pup.userData.ai = { enabled: true, walkSpeed: 2.8, stride: 1 };
    const walker = new AvatarWalker(pup);
    const arrived = walker.walkTo({ x: 0, y: 0, z: 2 });
    await flush();
    run(0.1);
    expect(action.timeScale).toBeCloseTo(2.8 / WALK_CLIP_PACE);
    run(3);
    await expect(arrived).resolves.toBe(true);
    expect(action.timeScale).toBe(1);
});

it("reads the turn of a rotation saved as X and Z of 180°", () => {
    const placed = new Object3D();
    // The same as a plain turn of 180° - 1.2.
    placed.rotation.set(Math.PI, 1.2, Math.PI);
    expect(turn(yawOf(placed))).toBeCloseTo(turn(Math.PI - 1.2));
});

it("faces where it walks when its rotation was saved as X and Z of 180°", async () => {
    const pup = avatar();
    pup.rotation.set(Math.PI, 0.3, Math.PI);
    const walker = new AvatarWalker(pup);
    const arrived = walker.walkTo({ x: 3, y: 0, z: 0 });
    await flush();
    run(5);
    await expect(arrived).resolves.toBe(true);
    // Facing +X, where it went.
    expect(turn(yawOf(pup))).toBeCloseTo(turn(Math.PI / 2));
    walker.dispose();
    // Back to how it was placed.
    expect(turn(yawOf(pup))).toBeCloseTo(turn(Math.PI - 0.3));
});
