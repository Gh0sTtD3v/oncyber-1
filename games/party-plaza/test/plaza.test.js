// The plaza's pure plan: ground heights, colliders that keep the path and
// stages clear, screens that face their stages, and seeded placement.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
    ARENA_RADIUS,
    BOOTHS,
    BOUNDS,
    PATH,
    PLAZA,
    SPAWN,
    STAGE_HEIGHT,
} from "../src/layout.js";
import {
    STAGE_OUTER,
    STAGE_TIERS,
    colliderPlan,
    groundAt,
    propPlan,
    screenPlan,
    stagePlan,
} from "../src/plaza/plan.js";

test("groundAt: stage tops, terraced rims, flat grass", () => {
    for (const b of BOOTHS) {
        assert.equal(groundAt(b.arena.x, b.arena.z), STAGE_HEIGHT);
        assert.equal(
            groundAt(b.arena.x + ARENA_RADIUS - 0.01, b.arena.z),
            STAGE_HEIGHT
        );
        assert.equal(
            groundAt(b.arena.x + ARENA_RADIUS + 0.2, b.arena.z),
            STAGE_TIERS[1].y
        );
        assert.equal(
            groundAt(b.arena.x, b.arena.z + STAGE_OUTER - 0.05),
            STAGE_TIERS[2].y
        );
        assert.equal(groundAt(b.arena.x + STAGE_OUTER + 0.05, b.arena.z), 0);
    }
    assert.equal(groundAt(PLAZA.x, PLAZA.z), 0);
    assert.equal(groundAt(SPAWN.x, SPAWN.z), 0);
    // Each tier is a small step.
    for (let i = 1; i < STAGE_TIERS.length; i++)
        assert.ok(STAGE_TIERS[i - 1].y - STAGE_TIERS[i].y <= 0.16);
    assert.ok(STAGE_TIERS[STAGE_TIERS.length - 1].y <= 0.16);
    // Neighbouring stages' rims don't touch.
    for (let i = 1; i < BOOTHS.length; i++) {
        const a = BOOTHS[i - 1].arena,
            b = BOOTHS[i].arena;
        assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > STAGE_OUTER * 2 + 0.3);
    }
});

test("colliders keep the path, the plaza's middle and the stages clear", () => {
    const props = propPlan("plaza");
    const colliders = colliderPlan(props);
    assert.ok(colliders.length > 20);
    for (const c of colliders) {
        assert.ok(Number.isFinite(c.x) && Number.isFinite(c.z) && c.r > 0);
        // Path corridor.
        if (c.z > PATH.toZ && c.z < PATH.fromZ)
            assert.ok(
                Math.abs(c.x) - c.r >= PATH.width / 2,
                `on the path: ${JSON.stringify(c)}`
            );
        // Stages and their rims.
        for (const b of BOOTHS)
            assert.ok(
                Math.hypot(c.x - b.arena.x, c.z - b.arena.z) - c.r >=
                    STAGE_OUTER,
                `on stage ${b.index}: ${JSON.stringify(c)}`
            );
        // The plaza's open middle.
        assert.ok(Math.hypot(c.x - PLAZA.x, c.z - PLAZA.z) - c.r > 12);
    }
    // The spawn is free.
    for (const c of colliders)
        assert.ok(Math.hypot(c.x - SPAWN.x, c.z - SPAWN.z) > c.r + 1);
});

test("everything the player can bump stands inside the bounds", () => {
    const colliders = colliderPlan(propPlan("plaza"));
    for (const c of colliders)
        assert.ok(
            Math.hypot(c.x - BOUNDS.centerX, c.z - BOUNDS.centerZ) <
                BOUNDS.radius + 1
        );
});

test("screens face their stages; stages sit at the arenas", () => {
    const screens = screenPlan();
    const stages = stagePlan();
    assert.equal(screens.length, 6);
    for (const s of screens) {
        const b = BOOTHS[s.index];
        const tx = b.arena.x - s.x;
        const tz = b.arena.z - s.z;
        const len = Math.hypot(tx, tz);
        const dot = (s.normal.x * tx + s.normal.z * tz) / len;
        assert.ok(dot > 0.999, `screen ${s.index} faces away`);
        assert.equal(s.width, 8);
        assert.equal(s.height, 4.5);
    }
    for (const st of stages) {
        assert.equal(st.y, STAGE_HEIGHT);
        assert.equal(st.r, ARENA_RADIUS);
        assert.equal(st.x, BOOTHS[st.index].arena.x);
    }
});

test("placement is seeded: same seed, same plaza", () => {
    const a = JSON.stringify(propPlan("plaza"));
    const b = JSON.stringify(propPlan("plaza"));
    const c = JSON.stringify(propPlan("other"));
    assert.equal(a, b);
    assert.notEqual(a, c);
    const low = propPlan("plaza", "low");
    assert.ok(low.trees.length < propPlan("plaza").trees.length);
});
