import { BoxGeometry, Group, Mesh, SphereGeometry } from "three";
import { bodyShape, createScriptPhysics, PLAYER_BODY } from "./physics";

type Vec3 = [number, number, number];

/** The kit's world as far as the script physics uses it, with no engine. */
function fakeWorld() {
    const bodies: any[] = [];
    const listeners: any[] = [];
    const calls: string[] = [];
    let gravity: Vec3 = [0, 0, 0];
    const world: any = {
        bodies,
        calls,
        get gravity() {
            return gravity;
        },
        contact(c: any) {
            listeners.forEach((l) => l(c));
        },
        add(spec: any) {
            bodies.push({
                spec,
                p: [...(spec.position ?? [0, 0, 0])],
                q: [...(spec.rotation ?? [0, 0, 0, 1])],
                v: spec.velocity ?? [0, 0, 0],
                live: true,
            });
            return bodies.length - 1;
        },
        remove(h: number) {
            bodies[h].live = false;
        },
        has: (h: number) => !!bodies[h]?.live,
        position: (h: number) => [...bodies[h].p],
        rotation: (h: number) => [...bodies[h].q],
        velocity: (h: number) => [...bodies[h].v],
        mass: () => 2,
        setVelocity(h: number, v: Vec3) {
            bodies[h].v = v;
            calls.push(`velocity ${h} ${v}`);
        },
        setSpin(h: number) {
            calls.push(`spin ${h}`);
        },
        teleport(h: number, p: Vec3) {
            bodies[h].p = p;
            calls.push(`teleport ${h} ${p}`);
        },
        moveTo(h: number, p: Vec3) {
            calls.push(
                `moveTo ${h} ${p.map((n) => Math.round(n * 100) / 100)}`
            );
        },
        push(h: number, impulse: Vec3) {
            calls.push(`push ${h} ${impulse}`);
        },
        setGravity(g: Vec3) {
            gravity = g;
        },
        // Each step drops every dynamic body 1 m.
        advance() {
            bodies.forEach((b) => {
                if (b.live && (b.spec.motion ?? "dynamic") === "dynamic")
                    b.p = [b.p[0], b.p[1] - 1, b.p[2]];
            });
            return 1;
        },
        // A floor at y = 0 under everything.
        ray(origin: Vec3) {
            return origin[1] < 0
                ? null
                : {
                      distance: origin[1],
                      point: [origin[0], 0, origin[2]] as Vec3,
                  };
        },
        onContact(l: any) {
            listeners.push(l);
            return () => {};
        },
        dispose() {
            calls.push("dispose");
        },
    };
    return world;
}

async function setup(extra: any = {}) {
    const world = fakeWorld();
    const physics = createScriptPhysics({
        load: async () => ({} as any),
        createWorld: (() => world) as any,
        ...extra,
    });
    return { world, physics };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

test("a body is sized from what is drawn", () => {
    const box = new Mesh(new BoxGeometry(2, 1, 3));
    box.scale.set(2, 1, 1);
    expect(bodyShape("box", box)).toEqual({ shape: "box", size: [4, 1, 3] });
    const ball = new Mesh(new SphereGeometry(0.5));
    expect(bodyShape("sphere", ball)).toMatchObject({
        shape: "sphere",
        radius: 0.5,
    });
    const group = new Group();
    group.add(new Mesh(new BoxGeometry(1, 2, 1)));
    expect(bodyShape("model", group)).toEqual({
        shape: "box",
        size: [1, 2, 1],
    });
});

test("nothing loads until a thing asks for a body, then physics moves it and says so", async () => {
    let loads = 0;
    const { world, physics } = await setup({
        load: async () => {
            loads++;
            return {} as any;
        },
    });
    const mesh = new Mesh(new BoxGeometry(1, 1, 1));
    mesh.position.set(0, 5, 0);
    physics.set("plain", new Mesh(new BoxGeometry()), { shape: "box" });
    await settle();
    expect(loads).toBe(0);
    physics.set("crate", mesh, {
        shape: "box",
        body: { type: "dynamic", mass: 3 },
    });
    expect(physics.active).toBe(true);
    await settle();
    expect(loads).toBe(1);
    expect(world.bodies[0].spec).toMatchObject({
        id: "crate",
        shape: "box",
        motion: "dynamic",
        mass: 3,
        position: [0, 5, 0],
    });
    physics.step(1 / 60);
    expect(mesh.position.y).toBe(4);
    expect(physics.frame()).toEqual({
        bodies: { crate: [0, 4, 0, 0, 0, 0] },
        hits: [],
    });
    expect(physics.frame()).toBe(null);
});

test("a thing the script moved is put there and stopped; a kinematic one sweeps there", async () => {
    const { world, physics } = await setup();
    const crate = new Mesh(new BoxGeometry());
    const paddle = new Mesh(new BoxGeometry());
    physics.set("crate", crate, { shape: "box", body: { type: "dynamic" } });
    physics.set("paddle", paddle, {
        shape: "box",
        body: { type: "kinematic" },
    });
    await settle();
    physics.step(1 / 60);
    crate.position.set(9, 9, 9);
    paddle.position.set(1, 0, 0);
    world.calls.length = 0;
    physics.step(1 / 60);
    expect(world.calls).toEqual(
        expect.arrayContaining([
            "teleport 0 9,9,9",
            "velocity 0 0,0,0",
            "spin 0",
            "moveTo 1 1,0,0",
        ])
    );
    expect(crate.position.y).toBe(8);
});

test("a push is capped at the fastest change a script may make", async () => {
    const { world, physics } = await setup();
    physics.set("ball", new Mesh(new SphereGeometry(0.2)), {
        shape: "sphere",
        body: "dynamic" as any,
    });
    physics.set("ball", new Mesh(new SphereGeometry(0.2)), {
        shape: "sphere",
        body: { type: "dynamic" },
    });
    await settle();
    physics.push("ball", [0, 1e6, 0]);
    physics.push("nobody", [0, 1, 0]);
    expect(world.calls.filter((c: string) => c.startsWith("push"))).toEqual([
        "push 0 0,120,0",
    ]);
    expect(world.bodies[0].spec.fast).toBe(true);
});

test("a part gets no body, a body taken away is removed, gravity goes back", async () => {
    const { world, physics } = await setup();
    const mesh = new Mesh(new BoxGeometry());
    physics.set("part", mesh, {
        shape: "box",
        parent: "crate",
        body: { type: "dynamic" },
    });
    physics.set("crate", mesh, { shape: "box", body: { type: "dynamic" } });
    await settle();
    expect(world.bodies.map((b: any) => b.spec.id)).toEqual(["crate"]);
    physics.setGravity([0, -1, 0]);
    expect(world.gravity).toEqual([0, -1, 0]);
    physics.setGravity(null);
    expect(world.gravity).toEqual([0, -9.81, 0]);
    physics.set("crate", mesh, { shape: "box", body: null });
    expect(world.bodies[0].live).toBe(false);
    expect(physics.active).toBe(false);
    physics.dispose();
    expect(world.calls).toContain("dispose");
});

test("the world's own floors, the visitor and what met", async () => {
    const floor = new Float32Array([-9, 0, -9, -9, 0, 9, 9, 0, 9]);
    const { world, physics } = await setup({
        worldTriangles: () => floor,
        player: () => ({ position: [1, 0, 2] as Vec3, height: 1.75 }),
    });
    physics.set("ball", new Mesh(new SphereGeometry(0.2)), {
        shape: "sphere",
        body: { type: "dynamic" },
    });
    await settle();
    physics.step(1 / 60);
    const ids = world.bodies.map((b: any) => b.spec.id);
    expect(ids).toEqual(["ball", "__world", PLAYER_BODY]);
    expect(world.bodies[1].spec).toMatchObject({
        shape: "mesh",
        motion: "static",
    });
    expect(world.bodies[2].spec).toMatchObject({
        shape: "capsule",
        motion: "kinematic",
        position: [1, 0.875, 2],
    });
    physics.step(1 / 60);
    expect(world.calls).toContain("moveTo 2 1,0.88,2");
    world.contact({ idA: "ball", idB: "__world", speed: 3.14159 });
    world.contact({ idA: PLAYER_BODY, idB: "ball", speed: 1 });
    expect(physics.frame()?.hits).toEqual([
        ["ball", "", 3.14],
        [PLAYER_BODY, "ball", 1],
    ]);
});

test("a falling body has a soft shadow on the floor, darker as it lands, gone with it", async () => {
    const holder = new Group();
    const { physics } = await setup({ holder: () => holder });
    const crate = new Mesh(new BoxGeometry(1, 1, 1));
    crate.position.set(2, 2.6, 0);
    physics.set("crate", crate, { shape: "box", body: { type: "dynamic" } });
    await settle();
    physics.step(1 / 60);
    const shadow = holder.getObjectByName("world-script:crate:shadow") as Mesh;
    expect(shadow).toBeTruthy();
    expect(shadow.position.x).toBeCloseTo(2);
    expect(shadow.position.y).toBeCloseTo(0.005);
    const high = (shadow.material as any).opacity;
    physics.step(1 / 60);
    expect((shadow.material as any).opacity).toBeGreaterThan(high);
    physics.set("crate", crate, { shape: "box" });
    expect(holder.getObjectByName("world-script:crate:shadow")).toBeFalsy();
});
