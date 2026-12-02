import test from "node:test";
import assert from "node:assert/strict";
import {
    BLOOM,
    INK,
    LIGHT,
    PIXEL_BUDGET,
    intensityFor,
    linearRGB,
    lookSettings,
    luminance,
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
    const sun = luminance(linearRGB(LIGHT.sunColor)) * LIGHT.sunIntensity;
    const sky = luminance(linearRGB(LIGHT.skyColor)) * LIGHT.skyIntensity;
    // three.js divides by pi on a matte surface.
    assert.ok(Math.abs((sun + sky) / Math.PI - 1) < 1e-9);
    assert.ok(sky / Math.PI > 0.4 && sky / Math.PI < 0.7, "shadow side");
    assert.ok(Math.abs(intensityFor(0xffffff, 1) - Math.PI) < 1e-9);
});

test("settings: defaults, changes, and parts turned off", () => {
    const d = lookSettings();
    assert.deepEqual(d.ink, INK);
    assert.deepEqual(d.bloom, BLOOM);
    assert.equal(d.smaa, true);
    const s = lookSettings({ ink: { width: 2 }, bloom: false, smaa: false });
    assert.equal(s.ink.width, 2);
    assert.equal(s.ink.color, INK.color);
    assert.equal(s.bloom, null);
    assert.equal(s.smaa, false);
});
