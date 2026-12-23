import assert from "node:assert/strict";
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    realpathSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { build } from "vite";
import { convertWebGL } from "../lib/webgpu.mjs";

function fixture(t, game) {
    const dir = mkdtempSync(join(tmpdir(), "gpu-conversion-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(join(dir, "src"));
    const write = (path, text) => writeFileSync(join(dir, path), text);
    const read = (path = "src/game.js") =>
        readFileSync(join(dir, path), "utf8");
    write("src/game.js", game);
    return { dir, read, write };
}

const old = `import * as THREE from "three";
export default function createGame(canvas) {
    // new THREE.WebGLRenderer() stays in a comment.
    const label = 'ShaderMaterial';
    const renderer = new THREE.WebGLRenderer({canvas, antialias: true});
    async function prepare() {
        renderer.compile(scene, camera);
        renderer.render(scene, camera);
    }
    return { prepare };
}`;

test("old starter initializes and compiles before drawing, with a byte-for-byte backup", async (t) => {
    const project = fixture(t, old);
    const dry = await convertWebGL(project, { write: false });
    assert.deepEqual(dry.changed, ["src/game.js"]);
    assert.equal(project.read(), old);
    assert.ok(!existsSync(join(project.dir, ".oncyber")));
    const { backup, changed, blockers } = await convertWebGL(project);
    assert.deepEqual(blockers, []);
    assert.deepEqual(changed, dry.changed);
    assert.equal(project.read(join(backup, "src/game.js")), old);
    const converted = project.read();
    assert.match(converted, /import \* as THREE from "three\/webgpu"/);
    assert.match(
        converted,
        /new THREE\.WebGPURenderer\(\{canvas, antialias: true\}\)/
    );
    assert.match(
        converted,
        /async function prepare\(\) \{\s*await renderer\.init\(\);\s*await renderer\.compileAsync\(scene, camera\);/
    );
    assert.match(converted, /\/\/ new THREE.WebGLRenderer\(\) stays/);
    assert.deepEqual((await convertWebGL(project)).changed, []);
    assert.equal(project.read(), converted);
});

test("standalone renderer startup builds with Vite's default target", async (t) => {
    const project = fixture(
        t,
        `import { WebGLRenderer } from "three";
const renderer = new WebGLRenderer();
renderer.render(scene, camera);`
    );
    project.write(
        "index.html",
        '<script type="module" src="./src/game.js"></script>'
    );
    assert.deepEqual((await convertWebGL(project)).changed, ["src/game.js"]);
    assert.match(project.read(), /await renderer.init\(\);\s*renderer.render/);
    await build({
        root: realpathSync(project.dir),
        configFile: false,
        logLevel: "silent",
        build: { write: false, rollupOptions: { external: ["three/webgpu"] } },
    });
});

test("named and aliased constructors in async TypeScript", async (t) => {
    const project = fixture(t, "");
    project.write(
        "src/setup.ts",
        `import { Scene, WebGLRenderer as Draw } from "three";
export async function setup(canvas: HTMLCanvasElement) {
    const output = new Draw({canvas});
    output.setSize(64, 64);
}`
    );
    assert.deepEqual((await convertWebGL(project)).changed, ["src/setup.ts"]);
    const result = project.read("src/setup.ts");
    assert.match(result, /Scene, WebGPURenderer as Draw/);
    assert.match(result, /new Draw\(\{canvas\}\);\s*await output.init\(\);/);
    assert.match(result, /canvas: HTMLCanvasElement/);
});

test("the separate renderer helper and starter avatar loader travel together", async (t) => {
    const project = fixture(
        t,
        `import { createRenderer } from "./renderer.js";
import { loadVRM, createAvatarKit } from "@oncyber/avatar-kit";
export default function createGame(graphics) {
    const renderer = createRenderer(graphics);
    async function prepare() {
        createAvatarKit({ services });
        await loadVRM(bytes, { ktx2 });
    }
    return { prepare };
}`
    );
    project.write(
        "src/renderer.js",
        `import * as T from 'three';
export function createRenderer(graphics) {
    return new T.WebGLRenderer({ canvas: graphics.canvas });
}`
    );
    const result = await convertWebGL(project);
    assert.deepEqual(result.changed.sort(), ["src/game.js", "src/renderer.js"]);
    assert.match(project.read("src/renderer.js"), /new T.WebGPURenderer/);
    assert.match(project.read(), /mtoonMaterialType: MToonNodeMaterial/);
    assert.match(project.read(), /nameTagMode: "sprite"/);
    assert.match(project.read(), /await renderer.init\(\);/);
});

test("shader hooks, raw GL, and unrecognized creation never cause a partial rewrite", async (t) => {
    for (const [other, why] of [
        ["new T.ShaderMaterial({})", /GLSL/],
        ["material.onBeforeCompile = patch", /GLSL/],
        ["stage.getContext('webgl2')", /WebGL/],
        ["function draw() { return new WebGLRenderer() }", /WebGPURenderer/],
    ]) {
        const project = fixture(t, old);
        project.write("src/effects.js", other);
        const result = await convertWebGL(project);
        assert.deepEqual(result.changed, []);
        assert.match(result.blockers.join("\n"), why);
        assert.equal(project.read(), old);
        assert.equal(project.read("src/effects.js"), other);
        assert.ok(!existsSync(join(project.dir, ".oncyber")));
    }
});

test("the agent sees each file without a warning for every shader", async (t) => {
    const project = fixture(t, old);
    project.write("src/lighting.js", "new T.ShaderMaterial();\n".repeat(10));
    project.write("src/water.js", "stage.getContext('webgl2')");
    const { blockers } = await convertWebGL(project, { write: false });
    assert.equal(blockers.length, 2);
    assert.ok(blockers.some((line) => line.startsWith("src/lighting.js:1 ")));
    assert.ok(blockers.some((line) => line.startsWith("src/water.js:1 ")));
});

test("an authored WebGPU path can retain a WebGL fallback", async (t) => {
    const project = fixture(t, old);
    project.write("src/preferred.js", "new THREE.WebGPURenderer({canvas})");
    const result = await convertWebGL(project);
    assert.deepEqual(result.changed, []);
    assert.deepEqual(result.blockers, []);
    assert.equal(project.read(), old);
});

test("never rewrite through a source symlink", async (t) => {
    const project = fixture(t, "");
    project.write("outside.js", old);
    symlinkSync("../outside.js", join(project.dir, "src/linked.js"));
    assert.deepEqual((await convertWebGL(project)).changed, []);
    assert.equal(project.read("outside.js"), old);
});

test("live drafts share the new renderer, and unrelated JSON and host code survive", async (t) => {
    const project = fixture(t, old);
    const before =
        '{"keep":123,"live":{"shared":["three", "@pixiv/three-vrm"]}}';
    project.write("game.json", before);
    project.write(
        "src/host.js",
        `import * as THREE from "three";
shareModules({three: THREE});
host.start();`
    );
    const result = await convertWebGL(project);
    assert.deepEqual(result.changed.sort(), [
        "game.json",
        "src/game.js",
        "src/host.js",
    ]);
    assert.equal(project.read(join(result.backup, "game.json")), before);
    assert.equal(
        project.read("game.json"),
        before.replace('"three"', '"three", "three/webgpu"')
    );
    assert.match(project.read("src/host.js"), /"three\/webgpu": OncyberGPU/);
    assert.match(project.read("src/host.js"), /host.start\(\);/);
});

test("no automatic rewrite when options or startup are unsafe", async (t) => {
    for (const source of [
        old.replace("async function prepare()", "function start()"),
        old.replace("antialias: true", "context: gl"),
        old.replace("antialias: true", "...params"),
        old.replace("renderer.render(scene, camera);", "renderer.render("),
        'import {WebGLRenderer} from "three"; const renderer = new WebGLRenderer(); export { renderer };',
    ]) {
        const project = fixture(t, source);
        const result = await convertWebGL(project);
        assert.ok(result.blockers.length);
        assert.equal(project.read(), source);
        assert.ok(!existsSync(join(project.dir, ".oncyber")));
    }
});

test("a nested host can use its parent's lazy WebGPU renderer and keep an explicit GL fallback", async (t) => {
    const root = fixture(
        t,
        "export const graphics = () => import('./gpu.ts');"
    );
    root.write("package.json", "{}");
    root.write(
        "src/gpu.ts",
        'export const attach = (canvas: HTMLCanvasElement) => canvas.getContext("webgpu");'
    );
    const dir = join(root.dir, "host");
    mkdirSync(join(dir, "src"), { recursive: true });
    root.write("host/src/game.js", old);
    assert.deepEqual((await convertWebGL({ dir }, { write: false })).changed, [
        "src/game.js",
    ]);
    root.write(
        "host/src/renderer.js",
        'export {graphics} from "../../src/game.js";'
    );
    assert.deepEqual(await convertWebGL({ dir }), {
        changed: [],
        blockers: [],
    });
    assert.equal(root.read("host/src/game.js"), old);
});
