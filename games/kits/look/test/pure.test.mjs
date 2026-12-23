import test from "node:test";
import assert from "node:assert/strict";
import {
    BLOOM,
    INK,
    LIGHT,
    PIXEL_BUDGET,
    lightLevels,
    lookSettings,
    pixelRatioFor,
    avatarShadowFrame,
} from "../src/index.ts";

test("draws at the screen's density, up to 2 (1.75 on a phone)", () => {
    const w = 1440;
    const h = 900;
    assert.equal(
        pixelRatioFor({ devicePixelRatio: 1, width: w, height: h }),
        1
    );
    assert.equal(
        pixelRatioFor({ devicePixelRatio: 2, width: w, height: h }),
        2
    );
    assert.equal(
        pixelRatioFor({ devicePixelRatio: 3, width: w, height: h }),
        2
    );
    assert.equal(
        pixelRatioFor({
            devicePixelRatio: 3,
            width: 390,
            height: 844,
            phone: true,
        }),
        1.75
    );
});

test("lowers the ratio only past a 4K screen's pixels", () => {
    const r = pixelRatioFor({ devicePixelRatio: 2, width: 2560, height: 1440 });
    assert.ok(r < 2);
    const drawn = 2560 * r * 1440 * r;
    assert.ok(Math.abs(drawn - PIXEL_BUDGET) / PIXEL_BUDGET < 1e-9);
});

test("an optional pixel budget bounds dense panoramas without upscaling smaller screens", () => {
    const screen = { width: 1440, height: 900, devicePixelRatio: 2 };
    const pixelBudget = 2560 * 1440;
    const ratio = pixelRatioFor({ ...screen, pixelBudget });
    assert.equal(
        Math.round(screen.width * screen.height * ratio ** 2),
        pixelBudget
    );
    assert.equal(
        pixelRatioFor({ ...screen, pixelBudget, devicePixelRatio: 1 }),
        1
    );
    for (const invalid of [NaN, -1, 0, Infinity]) {
        assert.equal(pixelRatioFor({ ...screen, pixelBudget: invalid }), 2);
    }
    const wide = { ...screen, width: 3840, height: 2160 };
    assert.equal(pixelRatioFor({ ...wide, pixelBudget: 2 * PIXEL_BUDGET }), 1);
});

test("sun and sky give a lit surface its own colour", () => {
    for (let i = 0; i < 3; i++) {
        assert.ok(Math.abs(LIGHT.sun[i] + LIGHT.sky[i] - 1) < 1e-9);
        assert.ok(LIGHT.sky[i] <= 0.5 + 1e-9, "shadow never brighter");
    }
    // The shadow side leans blue-violet: blue is its strongest channel.
    assert.ok(LIGHT.sky[2] > LIGHT.sky[1] && LIGHT.sky[2] >= LIGHT.sky[0]);
    assert.equal(LIGHT.intensity, Math.PI);
    const soft = lightLevels({ shadow: 0.7 });
    assert.ok(soft.sky[2] > LIGHT.sky[2]);
});

test("settings: defaults, changes, and parts turned off", () => {
    const d = lookSettings();
    assert.deepEqual(d.ink, INK);
    assert.deepEqual(d.bloom, BLOOM);
    assert.equal(d.smaa, true);
    assert.equal(d.msaa, 4);
    const s = lookSettings({ ink: { width: 2 }, bloom: false, smaa: false });
    assert.equal(s.ink.width, 2);
    assert.equal(s.ink.color, INK.color);
    assert.equal(s.bloom, null);
    assert.equal(s.smaa, false);
});

test("local shadow has room for a tumbling rig and a bounded per-device budget", () => {
    const frame = avatarShadowFrame({ height: 1.75 });
    assert.equal(frame.resolution, 1024);
    assert.ok(frame.extent > 1.75 * Math.SQRT1_2);
    assert.ok((frame.extent * 2) / frame.resolution < 0.003);
    assert.ok(frame.far - frame.lightDistance > 15);
    assert.equal(avatarShadowFrame({ compact: true }).resolution, 512);
    assert.equal(avatarShadowFrame({ maxTextureSize: 256 }).resolution, 256);
    assert.equal(avatarShadowFrame({ height: 3.5 }).extent, frame.extent * 2);
});
