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
