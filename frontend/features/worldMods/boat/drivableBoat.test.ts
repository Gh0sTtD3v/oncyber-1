/** @jest-environment node */
import {
    AnimationMixer,
    BoxGeometry,
    Group,
    Mesh,
    MeshBasicMaterial,
    PerspectiveCamera,
    Vector3,
} from "three/webgpu";
import { setupDrivableBoat, type BoatHost } from "./drivableBoat";
import { HARBOUR_SWELL } from "./waves";

/** A dock along z = 14, a boat moored beyond it, and the wall between. */
function harbour() {
    const space = new Group();
    const model = new Group();
    space.add(model);
    const material = new MeshBasicMaterial();
    const boat = new Mesh(new BoxGeometry(20, 4, 8), material);
    boat.name = "Boat";
    boat.position.set(0, 0, 23);
    const gate = new Mesh(new BoxGeometry(60, 20, 0.02), material);
    gate.name = "Gate";
    gate.position.set(0, 5, 14);
    const floor = new Mesh(new BoxGeometry(60, 1, 28), material);
    floor.name = "Floor";
    floor.position.set(0, -0.8, 0);
    model.add(boat, gate, floor);
    return { space, model, boat, gate, colliders: [floor, gate] };
}

function fakeHost() {
    const frames: ((delta: number) => void)[] = [];
    const keyDowns: ((event: KeyboardEvent) => void)[] = [];
    const listen = <T>(list: T[], callback: T) => {
        list.push(callback);
        return () => void list.splice(list.indexOf(callback), 1);
    };
    const state = {
        held: false,
        keys: {} as Record<string, boolean>,
        player: new Vector3(0, -0.3, 0),
        camera: new PerspectiveCamera(),
        turned: 0,
        continuous: false,
    };
    const host: BoatHost = {
        playerPosition: () => state.player,
        keys: () => state.keys,
        camera: () => state.camera,
        onFrame: (callback) => listen(frames, callback),
        onLateFrame: (callback) => listen(frames, callback),
        onKeyDown: (callback) => listen(keyDowns, callback),
        hold: (held) => void (state.held = held),
        isHeld: () => state.held,
        place: (position) => void state.player.copy(position),
        standAt: (position) => void state.player.copy(position),
        turnCamera(radians) {
            state.turned += radians;
            state.camera.rotateY(radians);
            return true;
        },
        setContinuous: (active) => void (state.continuous = active),
    };
    return {
        host,
        state,
        listeners: () => frames.length + keyDowns.length,
        run(seconds: number) {
            for (let t = 0; t < seconds; t += 1 / 60)
                for (const frame of [...frames]) frame(1 / 60);
        },
        press(code: string, extra: Partial<KeyboardEvent> = {}) {
            for (const down of [...keyDowns])
                down({ code, ...extra } as KeyboardEvent);
        },
    };
}

function setup(scene = harbour(), fake = fakeHost()) {
    const undo = setupDrivableBoat({
        host: fake.host,
        space: scene.space,
        model: scene.model,
        colliders: scene.colliders,
        mixer: new AnimationMixer(scene.model),
        animations: [],
        boatName: "Boat",
        gateName: "Gate",
        waterLevel: -2,
        waves: HARBOUR_SWELL,
        rideHeight: 2,
        helm: [3, 0, 0],
        gangway: { minX: -4, maxX: 4, y: -0.3 },
        berthMargin: 1.5,
        limit: { x: 0, z: 0, radius: 400 },
        chase: { distance: 30, height: 5 },
    });
    return { ...scene, fake, undo };
}

test("leaves a room without the boat or its wall alone", () => {
    const scene = harbour();
    scene.colliders.pop();
    const children = scene.space.children.length;
    const { undo, fake } = setup(scene);
    expect(undo).toBeNull();
    expect(scene.space.children).toHaveLength(children);
    expect(fake.listeners()).toBe(0);

    const other = harbour();
    other.boat.name = "Raft";
    expect(setup(other).undo).toBeNull();
    expect(other.colliders).toContain(other.gate);
});

test("opens the wall and lays a walkable gangway to the boat", () => {
    const { colliders, gate, space, undo } = setup();
    expect(colliders).not.toContain(gate);
    const names = colliders.map((collider) => collider.name);
    expect(names).toContain("Floor");
    // the hull where it rests, the gangway and the rails, none of them drawn
    expect(colliders.length).toBeGreaterThan(8);
    for (const collider of colliders.slice(1))
        expect(collider.visible).toBe(false);
    expect(space.getObjectByName("boatHelpers")).toBeTruthy();

    undo!();
    expect(space.getObjectByName("boatHelpers")).toBeUndefined();
});

test("G takes the wheel only beside the boat", () => {
    const { fake } = setup();
    fake.run(0.1);
    fake.press("KeyG");
    expect(fake.state.held).toBe(false);

    fake.state.player.set(0, -0.3, 16);
    fake.run(0.1);
    fake.press("KeyG", { ctrlKey: true });
    fake.press("KeyG", { repeat: true });
    expect(fake.state.held).toBe(false);
    fake.press("KeyG");
    expect(fake.state.held).toBe(true);
    expect(fake.state.continuous).toBe(true);
});

test("drives, carries the visitor and comes back to its berth", () => {
    const { fake, boat } = setup();
    fake.state.player.set(0, -0.3, 16);
    fake.run(0.1);
    fake.press("KeyG");
    fake.run(0.1);
    // the view comes round behind the boat (it started looking along -z)
    expect(fake.state.turned).toBeCloseTo(-Math.PI / 2, 5);

    fake.state.keys.KeyW = true;
    fake.run(4);
    expect(boat.position.x).toBeGreaterThan(15);
    expect(Math.abs(boat.position.z - 23)).toBeLessThan(1);
    // at the helm, three units ahead of the boat's origin
    expect(fake.state.player.x).toBeCloseTo(boat.position.x + 3, 0);
    // the chase camera sits behind the stern, above the water
    expect(fake.state.camera.position.x).toBeLessThan(boat.position.x - 20);
    expect(fake.state.camera.position.y).toBeGreaterThan(-1);

    fake.state.keys.KeyA = true;
    fake.run(2);
    // turning to port swings the bow towards -z, and the view with it
    expect(boat.position.z).toBeLessThan(23);
    expect(fake.state.turned).toBeGreaterThan(-Math.PI / 2 + 0.3);

    fake.press("KeyG");
    expect(fake.state.held).toBe(false);
    expect(fake.state.continuous).toBe(false);
    // back on the gangway, between the dock and the hull
    expect(fake.state.player.x).toBeCloseTo(0, 5);
    expect(fake.state.player.y).toBeCloseTo(-0.3, 5);
    expect(fake.state.player.z).toBeGreaterThan(14);
    expect(fake.state.player.z).toBeLessThan(19);
    fake.state.keys = {};
    fake.run(0.1);
    expect(boat.position.x).toBeCloseTo(0, 5);
    expect(boat.position.z).toBeCloseTo(23, 5);
});

test("lets go of the visitor when the engine or the world does", () => {
    const { fake, undo } = setup();
    fake.state.player.set(0, -0.3, 16);
    fake.run(0.1);
    fake.press("KeyG");
    // the engine freed the avatar itself
    fake.state.held = false;
    fake.run(0.1);
    expect(fake.state.continuous).toBe(false);
    expect(fake.state.player.z).toBeLessThan(19);

    fake.press("KeyG");
    expect(fake.state.held).toBe(true);
    undo!();
    expect(fake.state.held).toBe(false);
    expect(fake.listeners()).toBe(0);
});
