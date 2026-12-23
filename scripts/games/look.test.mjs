// `oncyber look`, the half that needs no browser: what it asks the game's
// three for, how a thrown error reads as places in the game's source, the
// flags, and what it says before it starts anything. One real look, in a
// browser, is scripts/games/test/e2e/look.test.mjs (`pnpm games:look:test`).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
    LookProblem,
    extrasSource,
    look,
    lookOptions,
    modelBytes,
    serverWords,
    sourceFrames,
    syntaxProblem,
} from "./look.mjs";

/** A folder laid out like a three package, with these files and exports. */
function fakeThree(t, { files = [], exported = {} } = {}) {
    const dir = mkdtempSync(join(tmpdir(), "look-three-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    for (const file of files) {
        mkdirSync(join(dir, "examples/jsm", file, ".."), { recursive: true });
        writeFileSync(join(dir, "examples/jsm", file), "");
    }
    return { dir, manifest: { name: "three", exports: exported } };
}

test("the page asks a current three for all it has", (t) => {
    const source = extrasSource(
        fakeThree(t, {
            files: [
                "loaders/GLTFLoader.js",
                "loaders/DRACOLoader.js",
                "loaders/KTX2Loader.js",
                "libs/meshopt_decoder.module.js",
            ],
            exported: { ".": {}, "./webgpu": {}, "./addons/*": {} },
        })
    );
    assert.match(
        source,
        /export const webgpu = \(\) => import\("three\/webgpu"\);/
    );
    assert.match(
        source,
        /export const gltf = \(\) => import\("three\/addons\/loaders\/GLTFLoader\.js"\);/
    );
    assert.match(
        source,
        /export const draco = \(\) => import\("three\/addons\//
    );
    assert.match(
        source,
        /export const ktx2 = \(\) => import\("three\/addons\//
    );
    assert.match(
        source,
        /export const meshopt = \(\) => import\("three\/addons\/libs\/meshopt_decoder\.module\.js"\);/
    );
});

test("a three too old for a part gets null in its place, not a page that fails", (t) => {
    const source = extrasSource(
        fakeThree(t, { files: ["loaders/GLTFLoader.js"] })
    );
    // No "./webgpu" export, no "./addons/*": the old path, and nulls.
    assert.match(source, /export const webgpu = null;/);
    assert.match(
        source,
        /export const gltf = \(\) => import\("three\/examples\/jsm\/loaders\/GLTFLoader\.js"\);/
    );
    assert.match(source, /export const draco = null;/);
    assert.match(source, /export const ktx2 = null;/);
    assert.match(source, /export const meshopt = null;/);
    // Every name the page reads is there either way.
    for (const name of ["webgpu", "gltf", "draco", "ktx2", "meshopt", "thing"])
        assert.match(source, new RegExp(`export const ${name} = `));
    // A model file is no module to import.
    assert.match(source, /export const thing = null;/);
});

test("the module to look at is imported by its address, written out", (t) => {
    // Written out, the dev server reads it as one of the game's own
    // imports; an address in a variable makes it add its own client.
    const source = extrasSource(fakeThree(t), "/src/props/bench.js");
    assert.match(
        source,
        /^export const thing = \(\) => import\("\/src\/props\/bench\.js"\);$/m
    );
});

// What a Vite 6 dev server logs for a file it cannot serve, as it logs it.
const STACK = [
    "      at TransformPluginContext._formatLog (file:///work/moss-well/node_modules/vite/dist/node/chunks/dep-Cohbwjf9.js:42852:41)",
    "      at TransformPluginContext.error (file:///work/moss-well/node_modules/vite/dist/node/chunks/dep-Cohbwjf9.js:42849:16)",
    "      at async loadAndTransform (file:///work/moss-well/node_modules/vite/dist/node/chunks/dep-Cohbwjf9.js:36059:27)",
];
const UNRESOLVED = [
    'Internal server error: Failed to resolve import "./wobble.js" from "src/props/bench.js". Does the file exist?',
    "  Plugin: vite:import-analysis",
    "  File: /work/moss-well/src/props/bench.js:2:25",
    '  1  |  import * as THREE from "three";',
    '  2  |  import { wobble } from "./wobble.js";',
    "     |                          ^",
    "  3  |  ",
    ...STACK,
].join("\n");
const NO_PACKAGE = [
    'Internal server error: Failed to resolve import "@scope/noise/fast" from "src/props/bench.js". Does the file exist?',
    "  Plugin: vite:import-analysis",
    "  File: /work/moss-well/src/props/bench.js:2:32",
    '  2  |  import { createNoise2D } from "@scope/noise/fast";',
    "     |                                 ^",
    ...STACK,
].join("\n");
const TYPED = [
    "Internal server error: Transform failed with 1 error:",
    '/work/moss-well/src/props/crate.ts:4:72: ERROR: Expected ")" but found ";"',
    "  Plugin: vite:esbuild",
    "  File: /work/moss-well/src/props/crate.ts:4:72",
    "  ",
    '  Expected ")" but found ";"',
    "  3  |  export function createCrate(size: number): THREE.Mesh {",
    "  4  |      const crate = new THREE.Mesh(new THREE.BoxGeometry(size, size, size);",
    "     |                                                                          ^",
    "  5  |      return crate;",
    "  ",
    "      at failureErrorWithLog (/work/moss-well/node_modules/esbuild/lib/main.js:1467:15)",
    "      at Socket.emit (node:events:519:28)",
].join("\n");

test("what the dev server says of a file: the place and the words, not its stack", () => {
    assert.equal(
        serverWords([UNRESOLVED], "/work/moss-well"),
        [
            'src/props/bench.js:2:25: Failed to resolve import "./wobble.js". Does the file exist?',
            '  1  |  import * as THREE from "three";',
            '  2  |  import { wobble } from "./wobble.js";',
            "     |                          ^",
            "  3  |  ",
        ].join("\n")
    );
    // A package, not a file beside it: what to install is named.
    assert.match(
        serverWords([NO_PACKAGE], "/work/moss-well"),
        /^src\/props\/bench\.js:2:32: Failed to resolve import "@scope\/noise\/fast"\. Does the file exist\? It reads as a package: is it in package\.json and installed \(`npm install @scope\/noise`\)\?\n {2}2 {2}\|/
    );
    // A TypeScript file: the builder's words once, with its place.
    assert.equal(
        serverWords([TYPED], "/work/moss-well"),
        [
            'src/props/crate.ts:4:72: Expected ")" but found ";"',
            "  3  |  export function createCrate(size: number): THREE.Mesh {",
            "  4  |      const crate = new THREE.Mesh(new THREE.BoxGeometry(size, size, size);",
            "     |                                                                          ^",
            "  5  |      return crate;",
        ].join("\n")
    );
    // The same thing said twice is said once; nothing said is nothing.
    assert.equal(
        serverWords([UNRESOLVED, UNRESOLVED], "/work/moss-well"),
        serverWords([UNRESOLVED], "/work/moss-well")
    );
    assert.equal(serverWords([], "/work/moss-well"), "");
    // Said first as the server read ahead, with no place: the one with
    // its place stands for both.
    assert.equal(
        serverWords(
            [
                'Pre-transform error: Failed to resolve import "./wobble.js" from "src/props/bench.js". Does the file exist?',
                UNRESOLVED,
            ],
            "/work/moss-well"
        ),
        serverWords([UNRESOLVED], "/work/moss-well")
    );
    // Words of another kind are kept as they are, less the server's label.
    assert.equal(
        serverWords(
            ["Internal server error: the disk is full"],
            "/work/moss-well"
        ),
        "the disk is full"
    );
    for (const words of [UNRESOLVED, NO_PACKAGE, TYPED])
        assert.doesNotMatch(
            serverWords([words], "/work/moss-well"),
            /Internal server error|Plugin:|node_modules|\/work\//
        );
});

test("a syntax error in a .js file is said where it is, not at line 1", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "look-syntax-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const file = join(dir, "crate.js");
    writeFileSync(
        file,
        [
            'import * as THREE from "three";',
            "",
            "export function createCrate() {",
            "    return new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1);",
            "}",
            "",
        ].join("\n")
    );
    const found = syntaxProblem(file);
    assert.equal(found.line, 4);
    assert.match(found.message, /missing \) after argument list/);
    assert.match(found.frame[0], /return new THREE\.Mesh\(/);
    assert.match(found.frame[1], /^\s*\^+$/);
    // A file that reads well has no such problem, though it imports what
    // Node could not find: only its syntax is read.
    const sound = join(dir, "sound.js");
    writeFileSync(sound, 'import "./nowhere.js";\nexport const a = 1;\n');
    assert.equal(syntaxProblem(sound), null);
    assert.equal(syntaxProblem(join(dir, "none.js")), null);

    // The dev server's words for it point at line 1: the real place is
    // put in their stead.
    const said = [
        "Internal server error: Failed to parse source for import analysis because the content contains invalid JS syntax. If you are using JSX, make sure to name the file with the .jsx or .tsx extension.",
        "  Plugin: vite:import-analysis",
        `  File: ${file}:1:1`,
        '  1  |  import * as THREE from "three";',
        "     |  ^",
        ...STACK,
    ].join("\n");
    assert.equal(
        serverWords([said], dir),
        [
            "crate.js:4: missing ) after argument list",
            ...found.frame.map((line) => `  ${line}`),
        ].join("\n")
    );
    // Where Node finds nothing wrong, the server's own words stand.
    assert.match(
        serverWords([said], dir, { syntax: () => null }),
        /^crate\.js:1:1: Failed to parse source for import analysis/
    );
});

test("a thrown error reads as places in the game's source", () => {
    const origin = "http://127.0.0.1:41234";
    const stack = [
        "Error: no such wood",
        `    at plank (${origin}/src/props.js?t=1733500000000:76:20)`,
        `    at crate (${origin}/src/props.js?t=1733500000000:12:5)`,
        `    at loadExport (${origin}/__oncyber_look__/look-page.js:262:19)`,
        `    at ${origin}/node_modules/.vite-oncyber-look/deps/three.js?v=1a2b3c4d:100:1`,
        `    at async main (${origin}/__oncyber_look__/look-page.js:534:20)`,
        "    at <anonymous>",
    ].join("\n");
    assert.deepEqual(sourceFrames(stack, origin), [
        "  at plank (src/props.js:76:20)",
        "  at crate (src/props.js:12:5)",
    ]);
    // A frame with no function name, and no more than four of them.
    assert.deepEqual(
        sourceFrames(`Error\n    at ${origin}/src/world.js:3:1`, origin),
        ["  at src/world.js:3:1"]
    );
    const deep = Array.from(
        { length: 9 },
        (_, i) => `    at f${i} (${origin}/src/deep.js:${i + 1}:1)`
    ).join("\n");
    assert.equal(sourceFrames(deep, origin).length, 4);
    assert.deepEqual(sourceFrames("", origin), []);
    assert.deepEqual(sourceFrames(undefined, origin), []);
});

test("a model's bytes: the file, and what a .gltf keeps beside it", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "look-model-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(join(dir, "crate.glb"), Buffer.alloc(1000));
    assert.deepEqual(modelBytes(join(dir, "crate.glb")), {
        bytes: 1000,
        files: 1,
    });
    writeFileSync(join(dir, "crate.bin"), Buffer.alloc(4000));
    writeFileSync(join(dir, "wood grain.png"), Buffer.alloc(9000));
    const gltf = JSON.stringify({
        buffers: [
            { uri: "crate.bin" },
            // In the file itself, and on another host: not beside it.
            { uri: "data:application/octet-stream;base64,AAAA" },
            { uri: "https://example.com/far.bin" },
        ],
        images: [
            { uri: "wood%20grain.png" },
            // Named twice, sent once; named and not there.
            { uri: "wood%20grain.png" },
            { uri: "lost.png" },
            { bufferView: 2 },
        ],
    });
    writeFileSync(join(dir, "crate.gltf"), gltf);
    assert.deepEqual(modelBytes(join(dir, "crate.gltf")), {
        bytes: gltf.length + 4000 + 9000,
        files: 3,
    });
    // A .gltf that is not JSON is its own size: the page says the rest.
    writeFileSync(join(dir, "bad.gltf"), "not json");
    assert.deepEqual(modelBytes(join(dir, "bad.gltf")), {
        bytes: 8,
        files: 1,
    });
});

test("the flags, as the look takes them", () => {
    assert.deepEqual(lookOptions({}), {
        args: [],
        span: undefined,
        part: undefined,
        paper: "light",
        ownLight: false,
    });
    assert.deepEqual(
        lookOptions({
            args: '[1.75, { "lit": true }]',
            span: "30",
            part: "head",
            paper: "dark",
            "own-light": true,
            json: true,
        }),
        {
            args: [1.75, { lit: true }],
            span: 30,
            part: "head",
            paper: "dark",
            ownLight: true,
        }
    );
});

test("a flag that cannot be used is said with what it takes", () => {
    const problem = (flags) => {
        try {
            lookOptions(flags);
        } catch (error) {
            assert.ok(error instanceof LookProblem);
            return error.message;
        }
        return assert.fail(`took ${JSON.stringify(flags)}`);
    };
    assert.match(problem({ args: "{ lit }" }), /--args is JSON/);
    for (const span of ["wide", "0", "-4"])
        assert.match(
            problem({ span }),
            /--span is a width in metres, as in --span 40/
        );
    assert.match(problem({ paper: "blue" }), /--paper is light or dark/);
});

test("what is wrong with the file is said before anything starts", async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "look-game-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(join(dir, "src"));
    writeFileSync(join(dir, "src/world.js"), "export const crate = () => 1;\n");
    writeFileSync(join(dir, "src/notes.md"), "");
    writeFileSync(join(dir, "src/crate.glb"), "");
    const problem = async (asked) => {
        try {
            await look({ dir, cwd: dir, ...asked });
        } catch (error) {
            assert.ok(error instanceof LookProblem, String(error?.stack));
            return error.message;
        }
        return assert.fail(`looked at ${JSON.stringify(asked)}`);
    };
    assert.match(
        await problem({ file: "src/wrld.js" }),
        /^src\/wrld\.js is not a file in this folder\. Give the module that builds the thing, from the game's folder: npx oncyber look src\/world\.js$/
    );
    // A folder is not a file either.
    assert.match(await problem({ file: "src" }), /^src is not a file/);
    assert.match(
        await problem({ file: "src/notes.md" }),
        /neither a module \(\.js, \.ts\) nor a model \(\.glb, \.gltf, \.vrm\)/
    );
    assert.match(
        await problem({ file: "src/crate.glb", exportName: "lid" }),
        /is a model file: it is opened as it is, with no export to name\. --part "lid" looks at one named part of it/
    );
    // A game whose packages are not installed: what to run, not a stack.
    assert.match(
        await problem({ file: "src/world.js" }),
        /packages are not installed: run `npm install` in its folder first/
    );
});
