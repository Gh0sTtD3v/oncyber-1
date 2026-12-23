import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createNameTag, createCharacterTag } from "../src/index.ts";
import {
    fitLetters,
    KIND_CHIP,
    KIND_KEY,
    KIND_PHOTO,
    KIND_WAVE,
} from "../src/labels/index.ts";

// Exercise the actual instanced geometry without a browser or GPU.
function browser(t) {
    const previous = globalThis.document;
    t.after(() => {
        if (previous) globalThis.document = previous;
        else delete globalThis.document;
    });
    globalThis.document = {
        createElement() {
            const context = {
                measureText(text) {
                    const width = text.length * 20;
                    return {
                        width,
                        actualBoundingBoxLeft: 0,
                        actualBoundingBoxRight: width,
                        actualBoundingBoxAscent: 26,
                        actualBoundingBoxDescent: 4,
                    };
                },
                getImageData(x, y, w, h) {
                    return { data: new Uint8ClampedArray(w * h * 4) };
                },
                drawImage() {},
                fillRect() {},
                clearRect() {},
                fillText() {},
            };
            return { getContext: () => context };
        },
    };
}
const camera = new THREE.PerspectiveCamera(55, 2, 0.05, 100);
const viewport = {
    getViewport(out) {
        out.set(0, 0, 800, 400);
    },
};
function project(world, lens = camera) {
    world.updateMatrixWorld();
    lens.updateMatrixWorld();
    world.onBeforeRender(viewport, world, lens, null);
    return world.getObjectByName("name-tags");
}
function instances(mesh, kind) {
    const g = mesh.geometry;
    const list = [];
    for (let i = 0; i < g.instanceCount; i++)
        if (g.attributes.kindAlpha.getX(i) === kind) list.push(i);
    return list;
}
const image = { width: 72, height: 72 };

test("one scene batch follows a moving rig, speech, touch, visibility and teardown", (t) => {
    browser(t);
    const world = new THREE.Scene();
    let calls = 0;
    const original = (world.onBeforeRender = () => calls++);
    const rig = new THREE.Group();
    const player = createNameTag("Pip", { portrait: image });
    const staff = createCharacterTag("Lotte", { portrait: image });
    rig.add(player.object, staff.object);
    rig.position.z = -2;
    player.object.position.x = -0.25;
    staff.object.position.x = 0.25;
    staff.update(true, 0, true);
    world.add(rig);
    const mesh = project(world);
    assert.equal(calls, 1);
    assert.equal(world.children.filter((child) => child.isMesh).length, 1);
    assert.equal(
        player.object.children.length + staff.object.children.length,
        0
    );
    assert.equal(instances(mesh, KIND_CHIP).length, 2);
    assert.equal(instances(mesh, KIND_PHOTO).length, 2);
    const [key] = instances(mesh, KIND_KEY);
    const { anchor, quad, rect } = mesh.geometry.attributes;
    const chip = instances(mesh, KIND_CHIP).find((i) => anchor.getX(i) > 0);
    const gap =
        quad.getX(key) -
        rect.getX(key) / 2 -
        quad.getX(chip) -
        rect.getX(chip) / 2;
    assert.ok(Math.abs(gap * anchor.getW(key) - 4) < 1e-4);
    const versions = () =>
        ["field", "pictures"].map(
            (k) => mesh.material.uniforms[k].value.version
        );
    const initial = versions();
    player.setTalking(true);
    for (let i = 0; i < 30; i++) {
        rig.position.y = i * 0.001;
        player.update(1 / 60);
        assert.equal(project(world), mesh);
        assert.ok(
            Math.abs(
                anchor.getY(0) -
                    (rig.position.y * camera.projectionMatrix.elements[5]) / 2
            ) < 1e-6
        );
    }
    assert.deepEqual(versions(), initial);
    assert.equal(instances(mesh, KIND_WAVE).length, 3);
    staff.place(0.5, 0.2, 800, 100, true);
    player.setName("P");
    const before = mesh.geometry.instanceCount;
    project(world);
    assert.equal(instances(mesh, KIND_KEY).length, 0);
    assert.equal(mesh.geometry.instanceCount, before - 3);
    rig.visible = false;
    assert.equal(project(world).visible, false);
    rig.visible = true;
    const other = new THREE.Scene();
    other.add(rig);
    assert.equal(world.onBeforeRender, original);
    assert.equal(world.getObjectByName("name-tags"), undefined);
    assert.equal(instances(project(other), KIND_CHIP).length, 2);
    player.dispose();
    player.dispose();
    assert.equal(instances(project(other), KIND_CHIP).length, 1);
    staff.dispose();
    assert.equal(other.getObjectByName("name-tags"), undefined);
});

test("growing a live room keeps portraits, long shaped names and anonymous labels", (t) => {
    browser(t);
    const world = new THREE.Scene();
    const tags = [];
    for (let i = 0; i < 65; i++) {
        const tag = createNameTag("مرحبا بالعالم " + i, {
            portrait: i ? image : undefined,
        });
        tag.object.position.z = -4;
        world.add(tag.object);
        tags.push(tag);
        if (i === 7)
            assert.equal(instances(project(world), KIND_CHIP).length, 8);
    }
    const mesh = project(world);
    assert.equal(instances(mesh, KIND_CHIP).length, 65);
    assert.equal(instances(mesh, KIND_PHOTO).length, 64);
    assert.ok(mesh.material.uniforms.field.value.image.width > 1024);
    const version = mesh.material.uniforms.field.value.version;
    project(world);
    assert.equal(mesh.material.uniforms.field.value.version, version);
    tags[1].object.layers.set(2);
    tags[2].object.position.z = 4;
    assert.equal(instances(project(world), KIND_CHIP).length, 63);
    for (const tag of tags) tag.dispose();
});

test("separate atlas glyphs use full letter advances for Lotte", () => {
    const text = fitLetters("Lotte", (s) =>
        s === "tt" ? 0.5 : s.length * 0.4
    );
    assert.ok(text.positions[3] - text.positions[2] > 0.4);
    assert.ok(text.positions[4] - text.positions[3] > 0.4);
});
