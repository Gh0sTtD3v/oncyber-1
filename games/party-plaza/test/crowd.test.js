// Party folk: looks are deterministic, in range and packed losslessly; the
// part geometry stays inside its triangle budget per level of detail.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
    FIGURE,
    PIECES,
    SKINS,
    FUN_SKINS,
    STATES,
    headHeight,
    lookFromSeed,
    lookFlags,
    normalizeLook,
    packLook,
    stateFor,
    cadence,
    unpackFlags,
} from "../src/crowd/look.js";
import { buildPartGeometry, LODS, PART } from "../src/crowd/geometry.js";
import { ACCENTS } from "../src/palette.js";

test("lookFromSeed is deterministic", () => {
    for (const seed of ["a", "player-17", "Zoë", ""]) {
        assert.deepEqual(lookFromSeed(seed), lookFromSeed(seed));
    }
    assert.notDeepEqual(lookFromSeed("one"), lookFromSeed("two"));
});

test("looks stay in range and vary", () => {
    const pieces = new Set();
    const skins = new Set();
    const outfits = new Set();
    let fun = 0;
    for (let i = 0; i < 600; i++) {
        const l = lookFromSeed(`p${i}`);
        assert.ok(PIECES.includes(l.piece), l.piece);
        assert.ok(ACCENTS.includes(l.outfit));
        assert.notEqual(l.accent, l.outfit, "outfit and accent differ");
        assert.ok(l.height >= 0.92 && l.height <= 1.08, `height ${l.height}`);
        assert.ok([0, 1, 2].includes(l.head));
        assert.ok([0, 1].includes(l.body));
        assert.ok([0, 1].includes(l.eyes));
        assert.ok(SKINS.includes(l.skin) || FUN_SKINS.includes(l.skin));
        if (FUN_SKINS.includes(l.skin)) fun++;
        for (const c of [
            l.skin,
            l.outfit,
            l.accent,
            l.pieceColor,
            l.pieceAlt,
            l.shoe,
        ])
            assert.ok(Number.isInteger(c) && c >= 0 && c <= 0xffffff);
        pieces.add(l.piece);
        skins.add(l.skin);
        outfits.add(l.outfit);
    }
    assert.equal(pieces.size, PIECES.length, "every piece appears");
    assert.ok(skins.size >= 12, "skin variety");
    assert.equal(outfits.size, ACCENTS.length);
    assert.ok(fun > 20 && fun < 140, `a few fun skins (${fun})`);
});

test("flags and looks pack losslessly into float32", () => {
    for (let i = 0; i < 200; i++) {
        const l = lookFromSeed(`pack${i}`);
        const f = lookFlags(l);
        assert.deepEqual(unpackFlags(f), {
            piece: l.piece,
            head: l.head,
            body: l.body,
            eyes: l.eyes,
            blush: l.blush,
        });
        const p = packLook(l);
        assert.equal(p[0], l.skin);
        assert.equal(p[1], l.outfit);
        assert.equal(p[2], l.accent);
        assert.equal(p[3], l.pieceColor);
        assert.equal(p[4], f);
        assert.equal(Math.fround(l.height), p[5]);
        assert.equal(p[6], l.pieceAlt);
        assert.equal(p[7], l.shoe);
    }
    // White is the largest colour and must survive float32.
    assert.equal(packLook({ skin: 0xffffff })[0], 0xffffff);
});

test("normalizeLook fills and clamps explicit looks", () => {
    const l = normalizeLook({ piece: "crown", head: 9, height: 3 });
    assert.equal(l.piece, "none");
    assert.equal(l.head, 2);
    assert.equal(l.height, 1.2);
});

test("headHeight is about a metre and grows with tall pieces", () => {
    const base = { ...lookFromSeed("h"), height: 1, head: 0 };
    const none = headHeight({ ...base, piece: "none" });
    assert.ok(none > 0.95 && none < 1.1, `${none}`);
    assert.ok(headHeight({ ...base, piece: "cone" }) > none + 0.15);
    assert.ok(headHeight({ ...base, piece: "bunny", height: 1.08 }) < 1.4);
});

test("states from movement", () => {
    assert.equal(stateFor({ speed: 0, grounded: true }), STATES.idle);
    assert.equal(stateFor({ speed: 1.2, grounded: true }), STATES.walk);
    assert.equal(stateFor({ speed: 4, grounded: true }), STATES.run);
    assert.equal(stateFor({ speed: 4, grounded: false }), STATES.jump);
    assert.ok(cadence(STATES.run, 4) > cadence(STATES.walk, 1.2));
    assert.equal(cadence(STATES.idle, 0), 0);
});

test("part geometry: budgets, every part present, indices valid", () => {
    const budgets = [900, 300, 120];
    let last = Infinity;
    LODS.forEach((_, lod) => {
        const g = buildPartGeometry(lod);
        assert.ok(g.triangles <= budgets[lod], `lod ${lod}: ${g.triangles}`);
        assert.ok(g.triangles < last);
        last = g.triangles;
        const ids = new Set();
        for (let i = 3; i < g.aPart.length; i += 4) ids.add(g.aPart[i]);
        for (const id of Object.values(PART))
            assert.ok(ids.has(id), `part ${id}`);
        for (const i of g.index) assert.ok(i < g.vertices);
        assert.equal(g.position.length, g.vertices * 3);
        assert.equal(g.aLocal.length, g.vertices * 4);
    });
});

test("rest pose: feet on the ground, head on top", () => {
    const g = buildPartGeometry(0);
    let minY = Infinity;
    let maxY = -Infinity;
    for (let v = 0; v < g.vertices; v++) {
        const id = g.aPart[v * 4 + 3];
        if (id >= PART.shell) continue; // hats are placed by the shader
        minY = Math.min(minY, g.position[v * 3 + 1]);
        maxY = Math.max(maxY, g.position[v * 3 + 1]);
    }
    assert.ok(Math.abs(minY) < 0.005, `feet at ${minY}`);
    assert.ok(Math.abs(maxY - (FIGURE.head.y + FIGURE.head.r)) < 1e-6);
});
