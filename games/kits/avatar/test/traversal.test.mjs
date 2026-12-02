import assert from "node:assert/strict";
import { test } from "node:test";
import { createWalker } from "../../locomotion/src/motion.ts";
import { createTraversal, findLedge, walkTraversal } from "../src/traversal.ts";

// A world of boxes, [minX, minY, minZ, maxX, maxY, maxZ], and a ray caster
// shaped like the physics kit's.
function boxWorld(boxes) {
    return {
        ray(o, d, length) {
            let best = null;
            boxes.forEach((b, handle) => {
                let t0 = 0,
                    t1 = length;
                for (let i = 0; i < 3; i++) {
                    if (Math.abs(d[i]) < 1e-12) {
                        if (o[i] < b[i] || o[i] > b[i + 3]) return;
                        continue;
                    }
                    let a = (b[i] - o[i]) / d[i],
                        c = (b[i + 3] - o[i]) / d[i];
                    if (a > c) [a, c] = [c, a];
                    t0 = Math.max(t0, a);
                    t1 = Math.min(t1, c);
                    if (t0 > t1) return;
                }
                if (!best || t0 < best.distance)
                    best = {
                        handle,
                        distance: t0,
                        point: [
                            o[0] + d[0] * t0,
                            o[1] + d[1] * t0,
                            o[2] + d[2] * t0,
                        ],
                    };
            });
            return best;
        },
    };
}
const FLOOR = [-50, -1, -50, 50, 0, 50];

// The visitor heads toward -z (the walker's forward with the camera at 0).
function run(boxes, { start = [0, 0], frames = 240, input, setup } = {}) {
    const world = boxWorld([FLOOR, ...boxes]);
    const traversal = createTraversal({ world, height: 1.75 });
    const walker = createWalker(
        { x: start[0], z: start[1] },
        { scale: 1.75 / 1.8, constrain: (s) => traversal.constrain(s) }
    );
    traversal.place(start[0], start[1]);
    const update = walkTraversal(walker, traversal);
    const modes = new Set();
    let out;
    for (let i = 0; i < frames; i++) {
        const given = input?.(i, out) ?? {};
        out = update(1 / 60, {
            strafe: 0,
            forward: -1,
            yaw: 0,
            running: false,
            jump: false,
            ...given,
        });
        modes.add(out.mode);
        setup?.(i, out, traversal, walker);
    }
    return { out, modes, walker, traversal };
}

test("walks up stairs without leaving the ground, and the body ends on top", () => {
    const stairs = [];
    for (let i = 0; i < 6; i++)
        stairs.push([
            -1,
            0,
            -2 - i * 0.3 - 10,
            1,
            0.17 * (i + 1),
            -2 - i * 0.3,
        ]);
    let lowest = Infinity;
    const { out, modes } = run(stairs, {
        frames: 200,
        setup: (i, o) => {
            // The drawn body never drops below the ground under it.
            if (i > 0) lowest = Math.min(lowest, o.position.y - o.base);
        },
    });
    assert.ok(!modes.has("air"), [...modes].join());
    assert.ok(Math.abs(out.base - 1.02) < 1e-6, `base ${out.base}`);
    assert.ok(Math.abs(out.position.y - 1.02) < 1e-3);
    assert.ok(lowest > -0.25, `lowest ${lowest}`);
});

test("a tall wall stops the body at its radius", () => {
    const { out } = run([[-3, 0, -3, 3, 3, -2.5]], { frames: 200 });
    assert.ok(out.position.z > -2.5 + 0.2, `z ${out.position.z}`);
    assert.ok(out.position.z < -2.5 + 0.4, `z ${out.position.z}`);
    assert.equal(out.mode, "walk");
});

test("walking off a platform falls and lands on the ground below", () => {
    const { modes, out } = run([[-2, 0, -2, 2, 1.5, 2]], {
        start: [0, 0],
        frames: 240,
    });
    assert.ok(modes.has("air"));
    assert.equal(out.mode, "walk");
    assert.equal(out.base, 0);
    assert.ok(out.position.z < -2.2);
});

test("finds a ledge: height, depth, a face toward the body, room on top", () => {
    const world = boxWorld([FLOOR, [-2, 0, -3, 2, 1, -2]]);
    const ray = (o, d, l) => {
        const hit = world.ray([o.x, o.y, o.z], [d.x, d.y, d.z], l);
        return hit && { x: hit.point[0], y: hit.point[1], z: hit.point[2] };
    };
    const l = findLedge(
        ray,
        { x: 0, y: 0, z: -1.5 },
        { x: 0, y: 0, z: -1 },
        {
            min: 0.4,
            max: 2.3,
        }
    );
    assert.ok(l);
    assert.ok(Math.abs(l.height - 1) < 1e-6);
    assert.ok(Math.abs(l.normal.z - 1) < 1e-6, JSON.stringify(l.normal));
    assert.ok(l.depth >= 0.85 && l.depth <= 1.25, `depth ${l.depth}`);
    assert.ok(l.beyond && l.beyond.y === 0);
    assert.ok(l.room > 2);
});

test("running at a low fence and jumping vaults it, landing beyond", () => {
    let overFence = Infinity,
        hipsOver = Infinity,
        hands = 0,
        sided = true,
        apart = 0;
    const over = (z) => z < -2.95 && z > -3.2;
    const { modes, out } = run([[-3, 0, -3.15, 3, 0.95, -3]], {
        frames: 220,
        setup: (i, o) => {
            if (o.mode !== "vault") return;
            // The legs go over first, in front of the body, then the hips.
            for (const foot of [o.feet.left, o.feet.right])
                if (foot && over(foot.z))
                    overFence = Math.min(overFence, foot.y - 0.09);
            if (over(o.position.z)) {
                hipsOver = Math.min(hipsOver, o.position.y + 0.95);
                if (o.hands.left || o.hands.right) hands++;
                // Both legs to the same side, together: knees apart over
                // the bar reads as a frog.
                if (o.feet.left && o.feet.right) {
                    const l = o.feet.left.x - o.position.x,
                        r = o.feet.right.x - o.position.x;
                    if (Math.abs(l) > 0.3) {
                        sided = sided && l * r > 0;
                        apart = Math.max(apart, Math.abs(l - r));
                    }
                }
            }
        },
        input: (i, last) => ({
            running: true,
            jump: !!last && last.mode === "walk" && last.position.z < -2.0,
        }),
    });
    assert.ok(modes.has("vault"), [...modes].join());
    assert.ok(out.position.z < -3.4, `z ${out.position.z}`);
    // The feet clear the fence's top on the way over.
    assert.ok(Number.isFinite(overFence), "crossed during the vault");
    assert.ok(overFence >= 0.95, `over ${overFence}`);
    // On the hands, hips a hand over the top: not the whole body lifted
    // over standing, which reads as a hop.
    assert.ok(hipsOver >= 0.95 + 0.1, `hips ${hipsOver}`);
    assert.ok(hipsOver < 0.95 + 0.35, `hips ${hipsOver}`);
    assert.ok(hands > 0, "a hand on the top");
    assert.ok(sided, "both legs swing to one side");
    assert.ok(apart < 0.2, `feet ${apart} apart`);
    assert.equal(out.base, 0);
});

test("walking off a high edge falls for as long as gravity takes, not faster", () => {
    let air = 0,
        top = 0,
        gave = 0;
    run([[-2, 0, -3, 2, 2.1, 2]], {
        frames: 200,
        setup: (i, o) => {
            top = Math.max(top, o.base);
            if (o.mode === "air") air++;
            else if (air) gave = Math.max(gave, o.crouch);
        },
    });
    assert.ok(top > 2, `started on top (${top})`);
    // Coming down from over head height, the knees give on landing.
    assert.ok(gave > 0.25, `the landing gave ${gave}`);
    // 2.1 m at the walker's gravity (18 m/s², for a 1.75 m avatar):
    // 0.49 s. Counting gravity twice whenever the ground under the fall
    // changed made every drop a quarter shorter.
    const real = Math.sqrt((2 * 2.1) / (18 * (1.75 / 1.8)));
    assert.ok(
        Math.abs(air / 60 - real) < 0.06,
        `fell for ${air / 60} s, real is ${real.toFixed(2)} s`
    );
});

test("ground changing under a fall leaves the walker's own speed alone", () => {
    // The frame draws a little ahead of the walker's last whole step.
    // Handing that drawn speed back as the walker's, each time the ground
    // under a fall changed, counted gravity again: drops ran at 1.2 g.
    const make = () => {
        const w = createWalker({ x: 0, z: 0 });
        w.state.y = 5;
        w.state.floor = false;
        return w;
    };
    const alone = make(),
        over = make();
    const changing = {
        mode: "air",
        step: (dt, i) => ({
            mode: "air",
            heading: i.heading,
            release: {
                x: i.x,
                z: i.z,
                lift: i.lift,
                vx: i.vx,
                vy: i.vy,
                vz: i.vz,
                rebase: 0,
            },
        }),
    };
    const update = walkTraversal(over, changing);
    const input = {
        strafe: 0,
        forward: 0,
        yaw: 0,
        running: false,
        jump: false,
    };
    for (let i = 0; i < 30; i++) {
        alone.advance(1 / 90, input);
        update(1 / 90, input);
    }
    assert.ok(alone.state.vy < -3);
    assert.ok(
        Math.abs(over.state.vy - alone.state.vy) < 1e-9,
        `${over.state.vy} against ${alone.state.vy}`
    );
});

test("pushing against a waist-high crate climbs onto it", () => {
    let inside = 0,
        took = 0;
    const { modes, out } = run([[-3, 0, -6, 3, 1.1, -2.5]], {
        frames: 185,
        setup: (i, o) => {
            if (o.mode !== "mantle") return;
            took++;
            // A foot below the top is this side of the face, with room
            // for its toes: never through the crate on its way up.
            for (const foot of [o.feet.left, o.feet.right])
                if (foot && foot.y - 0.09 < 1.1 - 0.01 && foot.z < -2.5 + 0.08)
                    inside++;
        },
    });
    assert.equal(inside, 0, "a foot went through the crate");
    // From the ground onto a waist-high crate takes over a second.
    assert.ok(took / 60 > 1.05 && took / 60 < 1.7, `took ${took / 60} s`);
    assert.ok(modes.has("mantle"), [...modes].join());
    assert.equal(out.mode, "walk");
    assert.ok(Math.abs(out.base - 1.1) < 1e-6, `base ${out.base}`);
    assert.ok(out.position.z < -2.7);
});

test("jumping at a high ledge hangs from it; jump again climbs up", () => {
    let hung = null;
    const { modes, out } = run([[-3, 0, -8, 3, 2.1, -2.5]], {
        frames: 200,
        input: (i, last) => {
            if (last?.mode === "hang" && hung === null) hung = i;
            const climb = hung !== null && i === hung + 20;
            return {
                forward: hung !== null && i < hung + 20 ? 0 : -1,
                jump:
                    (hung === null && !!last && last.position.z < -1.7) ||
                    climb,
            };
        },
    });
    assert.ok(modes.has("leap") && modes.has("hang"), [...modes].join());
    assert.ok(modes.has("climb"));
    assert.ok(Math.abs(out.base - 2.1) < 1e-6, `base ${out.base}`);
});

test("hanging: hands on the edge, feet against the wall, shimmy stops where the ledge ends", () => {
    let hangOut = null;
    let hung = null;
    const { out } = run([[-1.5, 0, -8, 1.5, 2.1, -2.5]], {
        frames: 600,
        input: (i, last) => {
            if (last?.mode === "hang" && hung === null) hung = i;
            if (hung === null)
                return { jump: !!last && last.position.z < -1.7 };
            if (i === hung + 5) hangOut = structuredClone(last);
            return { strafe: 1, forward: 0 };
        },
    });
    assert.ok(hangOut, "hung");
    assert.ok(Math.abs(hangOut.hands.left.y - 2.12) < 0.08);
    // Facing -z, the left hand is toward -x.
    assert.ok(hangOut.hands.left.x < hangOut.hands.right.x);
    assert.ok(hangOut.feet.left.z > -2.5 && hangOut.feet.left.z < -2.3);
    assert.equal(out.mode, "hang");
    // Shimmied right until the hands neared the corner, not past it.
    assert.ok(
        out.position.x > 0.8 && out.position.x < 1.5,
        `x ${out.position.x}`
    );
});

test("letting go of a ledge drops to the ground", () => {
    let hung = null;
    const { out, modes } = run([[-3, 0, -8, 3, 2.1, -2.5]], {
        frames: 400,
        input: (i, last) => {
            if (last?.mode === "hang" && hung === null) hung = i;
            if (hung === null)
                return { jump: !!last && last.position.z < -1.7 };
            return { forward: i > hung + 10 ? 1 : 0 };
        },
    });
    assert.ok(modes.has("hang") && modes.has("air"));
    assert.equal(out.mode, "walk");
    assert.equal(out.base, 0);
});

test("jumpTo arcs over a gap onto a higher platform", () => {
    let started = false;
    const { out, modes } = run(
        [
            [-1, 0, -1, 1, 1, 1],
            [-1, 0, -5, 1, 1.5, -3.5],
        ],
        {
            start: [0, 0],
            frames: 160,
            input: () => ({ forward: 0 }),
            setup: (i, last, traversal) => {
                if (!started && i === 5) {
                    started = true;
                    traversal.jumpTo({ x: 0, y: 1.5, z: -4.2 }, last.position);
                }
            },
        }
    );
    assert.ok(modes.has("jump"));
    assert.equal(out.mode, "walk");
    assert.ok(Math.abs(out.base - 1.5) < 1e-6, `base ${out.base}`);
});

// The IK lab's stairs: eight 0.17 m steps up to a landing, 2.4 m wide.
const box = (s, c) => [
    c[0] - s[0] / 2,
    c[1] - s[1] / 2,
    c[2] - s[2] / 2,
    c[0] + s[0] / 2,
    c[1] + s[1] / 2,
    c[2] + s[2] / 2,
];
const STAIRS = [];
for (let i = 0; i < 8; i++)
    STAIRS.push(
        box(
            [2.4, 0.17 * (i + 1), 0.32],
            [0, (0.17 * (i + 1)) / 2, -2 - i * 0.32]
        )
    );
STAIRS.push(box([2.4, 1.36, 2.4], [0, 0.68, -2 - 8 * 0.32 - 1.04 + 0.16]));

test("stop-and-go up stairs: always walking, the body rises without jolts", () => {
    const ys = [];
    const { modes } = run(STAIRS, {
        frames: 400,
        input: (i) => ({ forward: Math.floor(i / 20) % 2 ? 0 : -1 }),
        setup: (i, o) => {
            if (o.position.z < -1.8 && o.position.z > -4.4)
                ys.push(o.position.y);
        },
    });
    assert.deepEqual([...modes], ["walk"]);
    let jolt = 0;
    for (let i = 2; i < ys.length; i++)
        jolt = Math.max(
            jolt,
            Math.abs(ys[i] - 2 * ys[i - 1] + ys[i - 2]) * 3600
        );
    // A step taken in one frame would be about 600 m/s².
    assert.ok(jolt < 60, `jolt ${jolt}`);
});

test("running up stairs, the body keeps up with the steps instead of trailing a step behind", () => {
    let behind = 0;
    run(STAIRS, {
        frames: 200,
        input: () => ({ forward: -1, running: true }),
        setup: (i, o) => {
            if (o.mode === "walk")
                behind = Math.max(behind, o.base - o.position.y);
        },
    });
    // A step is 0.17 m: trailing by one puts the feet inside the tread.
    assert.ok(behind < 0.12, `the body trails the steps by ${behind} m`);
});

test("wandering on and off the stairs without jumping never leaps or hangs", () => {
    // Random walks over the lab's stairs: off the sides, back toward them
    // while falling (where Rayan found the body hanging in the floor).
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let walk = 0; walk < 400; walk++) {
        let given = {};
        const { modes, out } = run(STAIRS, {
            start: [(random() - 0.5) * 4, 1 + random() * 2],
            frames: 600,
            input: (i) => {
                if (i % 30 === 0)
                    given = {
                        strafe: Math.round(random() * 2 - 1),
                        forward: random() < 0.8 ? -1 : 0,
                        yaw: (given.yaw ?? 0) + (random() - 0.5) * 0.8,
                        running: random() < 0.4,
                    };
                return given;
            },
        });
        for (const m of ["leap", "hang"])
            assert.ok(!modes.has(m), `walk ${walk}: ${[...modes].join()}`);
        assert.ok(out.position.y >= out.base - 0.31, `y ${out.position.y}`);
    }
});

test("jumping up the stairs lands on the steps instead of climbing them", () => {
    const { modes, out } = run(STAIRS, {
        frames: 400,
        input: (i, last) => ({
            forward: -1,
            jump: !!last && last.mode === "walk" && i % 25 === 0,
        }),
    });
    assert.ok(modes.has("air"), [...modes].join());
    for (const m of ["mantle", "vault", "leap", "hang"])
        assert.ok(!modes.has(m), [...modes].join());
    assert.ok(out.base > 1.3 || out.position.z < -4.5, `base ${out.base}`);
});

test("climbing up from a hang and onto a crate, the feet never go into the box", () => {
    // Wall face at z = -2.5, top at 2.1 (hang) and 1.1 (crate).
    for (const [top, hang] of [
        [2.1, true],
        [1.1, false],
    ]) {
        let hung = null,
            inside = 0;
        const { modes } = run([[-3, 0, -8, 3, top, -2.5]], {
            frames: 300,
            input: (i, last) => {
                if (!hang) return {};
                if (last?.mode === "hang" && hung === null) hung = i;
                const climb = hung !== null && i === hung + 20;
                return {
                    forward: hung !== null && i < hung + 20 ? 0 : -1,
                    jump:
                        (hung === null && !!last && last.position.z < -1.7) ||
                        climb,
                };
            },
            setup: (i, o) => {
                // The body is where its feet would stand: under the top it
                // may only be over the box with both feet given a place on
                // it (the squat it stands up from); until then its legs
                // hang clear of the wall.
                const over = o.position.z < -2.5 + 0.12 && o.position.z > -7.98;
                const placed = o.feet.left && o.feet.right;
                if (o.position.y < top - 0.02 && over && !placed) inside++;
                // And the feet the IK is given.
                for (const f of [o.feet.left, o.feet.right])
                    if (f && f.y < top - 0.02 && f.z < -2.52 && f.z > -7.98)
                        inside++;
            },
        });
        assert.ok(modes.has(hang ? "climb" : "mantle"), [...modes].join());
        assert.equal(inside, 0, `top ${top}: ${inside} frames inside`);
    }
});

test("walking into a crate slows the legs to a stand before the mantle", () => {
    const crate = [-1, 0, -2.3, 1, 1.0, -1.3];
    let slowest = Infinity,
        pressed = false,
        mantled = false;
    const { modes } = run([crate], {
        frames: 200,
        setup: (i, last, traversal, walker) => {
            if (last.mode === "mantle") mantled = true;
            const gap = last.position.z - crate[5];
            if (!mantled && last.mode === "walk" && gap < 0.3) {
                pressed = true;
                const s = walker.state;
                slowest = Math.min(slowest, Math.hypot(s.vx, s.vz));
            }
        },
    });
    assert.ok(pressed, "reached the crate");
    // Walking speed is about 1.6; treading on the spot used to keep it.
    assert.ok(slowest < 0.3, `speed ${slowest.toFixed(2)}`);
    assert.ok(modes.has("mantle"));
});
