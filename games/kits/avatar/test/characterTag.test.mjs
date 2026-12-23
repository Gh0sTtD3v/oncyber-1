import { test } from "node:test";
import assert from "node:assert/strict";
import { createCharacterTag } from "../src/index.ts";

test("a single centred chat target spans the name, portrait and desktop T", () => {
    for (const compact of [false, true]) {
        const tag = createCharacterTag("Fritzi", {
            nameTagMode: "custom",
            compact,
        });
        assert.equal(tag.object.children.length, 0);
        for (const touch of [false, true, false]) {
            tag.place(0.5, 0.25, 390, 100, touch);
            const controls = tag.controls;
            assert.deepEqual(
                controls.icons.map((icon) => icon.kind),
                touch ? [] : ["key"]
            );
            assert.equal(controls.width, 0);
            if (!touch) {
                const icon = controls.icons[0];
                assert.equal(icon.diameter, 1.87 * 0.8);
                assert.equal(icon.gapPx, 4);
                assert.equal(icon.inset, icon.diameter / 2);
            }
            const width = 5.25;
            tag.setPillWidth(width);
            for (const ppm of [45, 80, 116, 400]) {
                for (const x of [0.05, 0.5, 0.95]) {
                    const hit = tag.place(x, 0.25, 390, ppm, touch);
                    assert.equal(hit.x, x);
                    assert.equal(hit.y, 0.25);
                    const extra = touch ? 0 : 1.87 * 0.8 + 4 / hit.em;
                    assert.equal(hit.talkWidth, width + extra);
                    assert.equal(hit.em, tag.size(ppm));
                    assert.ok(
                        Math.abs(hit.pixelsPerMetre * 0.081 - hit.em) < 1e-6
                    );
                    assert.ok(
                        hit.em >= (compact ? 12 : 13) &&
                            hit.em <= (compact ? (touch ? 14 : 13) : 17)
                    );
                    assert.equal(tag.controls, controls);
                }
            }
        }
        tag.dispose();
    }
});

test("a tag fades on approach, reverses and can hide immediately for reply bubbles", () => {
    const tag = createCharacterTag("Guide", { nameTagMode: "custom" });
    assert.equal(tag.object.visible, false);
    assert.equal(tag.update(true, 1 / 60), true);
    const initial = tag.alpha;
    assert.ok(initial > 0 && initial < 1);
    tag.update(false, 1 / 60);
    assert.ok(tag.alpha > 0 && tag.alpha < initial);
    tag.update(true, 0, true);
    assert.equal(tag.alpha, 1);
    assert.equal(tag.update(false, 0, true), false);
    assert.equal(tag.alpha, 0);
    tag.dispose();
    assert.equal(tag.update(true, 0, true), false);
});

test("stock sprite reuses its texture and reports the complete width for short and long names", () => {
    let portraits = 0;
    const canvas = (width, height) => ({
        width,
        height,
        getContext() {
            return new Proxy(
                {
                    measureText: (s) => ({ width: s.length * 26 }),
                    drawImage() {
                        portraits++;
                    },
                },
                { get: (t, k) => t[k] ?? (() => {}) }
            );
        },
    });
    for (const name of ["Jo", "An unusually long name"]) {
        const tag = createCharacterTag(name, { canvas, portrait: {} });
        const [sprite] = tag.object.children;
        tag.update(true, 0, true);
        let disposed = 0;
        tag.place(0.5, 0.3, 390, 100, true);
        assert.equal(tag.object.children.length, 1);
        const map = sprite.material.map;
        map.addEventListener("dispose", () => disposed++);
        for (const touch of [false, true, false]) {
            for (const ppm of [45, 100, 140, 400]) {
                const hit = tag.place(0.5, 0.3, 390, ppm, touch);
                const key = tag.object.children[1];
                assert.equal(key.visible, !touch);
                assert.equal(sprite.material.map, map);
                assert.equal(tag.controls.icons.length, touch ? 0 : 1);
                const left = -sprite.center.x * sprite.scale.x * ppm;
                const right = (1 - sprite.center.x) * sprite.scale.x * ppm;
                assert.ok(Math.abs(-2 * left - hit.talkWidth * hit.em) < 1e-6);
                if (touch) assert.ok(Math.abs(left + right) < 1e-6);
                else {
                    const start = -key.center.x * key.scale.x * ppm;
                    assert.ok(Math.abs(start - right - 4) < 1e-6);
                    assert.ok(
                        Math.abs(key.scale.y / sprite.scale.y - 0.8) < 1e-6
                    );
                    assert.ok(
                        Math.abs(start + key.scale.x * ppm + left) < 1e-6
                    );
                }
            }
        }
        const key = tag.object.children[1];
        const full = key.scale.x;
        const centre = (0.5 - key.center.x) * full;
        key.material.map.addEventListener("dispose", () => disposed++);
        tag.update(false, 1 / 30);
        assert.ok(key.scale.x < full && key.material.opacity < tag.alpha);
        assert.ok(Math.abs((0.5 - key.center.x) * key.scale.x - centre) < 1e-6);
        tag.update(true, 0, true);
        assert.equal(key.scale.x, full);
        assert.equal(disposed, 0);
        tag.dispose();
        tag.dispose();
        assert.equal(disposed, 2);
    }
    assert.equal(portraits, 2);
});
