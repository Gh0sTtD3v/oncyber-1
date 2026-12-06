// `oncyber look`, for real: the starter's own things and a set of shapes
// with one known fault each, drawn in Chromium by the starter's own Vite
// and three, and what the look measures of each.
//
//   pnpm games:look:test
//
// It needs what a look needs: Playwright with Chromium on the machine, and
// the starter's packages (`npm ci --prefix games/lantern-tag`, which the
// script runs first). Without them the tests are skipped on a person's
// machine and fail in CI.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
    copyFileSync,
    existsSync,
    mkdirSync,
    readFileSync,
    rmSync,
    statSync,
    writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { LookProblem, look } from "../../look.mjs";
import { browserForTests, inCi } from "../browser.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const game = join(repo, "games/lantern-tag");
const FIXTURES = ".oncyber/look-test";
const SHAPES = `${FIXTURES}/shapes.js`;
const MODEL = `${FIXTURES}/square.vrm`;
const WELL = `${FIXTURES}/well.js`;
const STYLED = `${FIXTURES}/styled.js`;
const SYNTAX = `${FIXTURES}/syntax.js`;
const SYNTAX_TYPED = `${FIXTURES}/syntax.ts`;
const IMPORTS = `${FIXTURES}/imports.js`;
const PACKAGE = `${FIXTURES}/package.js`;
const EAGER = `${FIXTURES}/eager.js`;

// The guide page's own example and its sample of what the command prints
// (docs/games/shapes.md): looked at here, so the page stays true.
const page = readFileSync(join(repo, "docs/games/shapes.md"), "utf8");
const blocks = [...page.matchAll(/^```(\w*)\n([\s\S]*?)^```$/gm)].map(
    ([, language, text]) => ({ language, text })
);
const example = blocks.find(
    ({ language, text }) =>
        language === "js" && text.includes("export function createWell")
)?.text;
const sample = blocks.find(({ text }) =>
    text.startsWith("createLantern()  src/world.js")
)?.text;

// Shapes with one known fault each. They sit in the game's folder so they
// load as its own modules do, with its three.
const shapes = `import * as THREE from "three";

const wood = () => new THREE.MeshLambertMaterial({ color: 0xb07a45 });

/** A can with no lid and one-sided walls: its inside shows from above. */
export function openCan() {
    return new THREE.Mesh(
        new THREE.CylinderGeometry(0.5, 0.5, 1, 20, 1, true).translate(0, 0.5, 0),
        wood()
    );
}

/** A box turned inside out. */
export function insideOut() {
    const geometry = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    geometry.scale(-1, 1, 1);
    return new THREE.Mesh(geometry, wood());
}

/** A post whose hat hangs a hand above it. */
export function floatingHat() {
    const group = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2, 8), wood());
    pole.position.y = 1;
    const hat = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.25, 8), wood());
    hat.name = "hat";
    hat.position.y = 2.24;
    group.add(pole, hat);
    return group;
}

/** A ball around its origin, off to one side: sunk, and off its middle. */
export function sunkBall() {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), wood());
    ball.position.x = 1.2;
    return { root: ball };
}

/** A bead: smaller than a hand. */
export function bead() {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), wood());
    ball.position.y = 0.05;
    return ball;
}

/** Forty thin pickets, each a mesh of its own, and a lamp. */
export function fence() {
    const group = new THREE.Group();
    const geometry = new THREE.BoxGeometry(0.08, 1, 0.04);
    const material = wood();
    for (let i = 0; i < 40; i++) {
        const picket = new THREE.Mesh(geometry, material);
        picket.position.set(i * 0.12 - 2.4, 0.5, 0);
        group.add(picket);
    }
    group.add(new THREE.PointLight(0xffffff, 2));
    return group;
}

/** A class is made with \`new\`. */
export class Crate extends THREE.Group {
    constructor(size = 1) {
        super();
        const box = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), wood());
        box.name = "box";
        box.position.y = size / 2;
        this.add(box);
    }
}

/** One part whose positions are not numbers. */
export function broken() {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), wood()));
    const bad = new THREE.BufferGeometry();
    bad.setAttribute(
        "position",
        new THREE.Float32BufferAttribute([0, 0, 0, NaN, 1, 0, 1, 1, 0], 3)
    );
    const mesh = new THREE.Mesh(bad, wood());
    mesh.name = "shard";
    group.add(mesh);
    return group;
}

export function throws() {
    const nothing = undefined;
    return nothing.geometry.clone(); // THROWS HERE
}

export const nothingToDraw = () => ({ speed: 3, name: "x" });
export const emptyGroup = () => new THREE.Group();
export const LIMIT = 4;

/** Made after a wait, and a list. */
export async function later() {
    await new Promise((done) => setTimeout(done, 50));
    return [new Crate(0.5), new Crate(0.3)];
}

/** A metal pole with nothing around it to show. */
export function steelPole() {
    const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.05, 2, 10),
        new THREE.MeshStandardMaterial({ color: 0x8d99ae, metalness: 0.9 })
    );
    pole.position.y = 1;
    return pole;
}

/** A sign whose picture is a file that is not there, and which says so. */
export function sign() {
    console.error("sign: no words were given");
    return new THREE.Mesh(
        new THREE.BoxGeometry(1.2, 0.8, 0.05).translate(0, 0.4, 0),
        new THREE.MeshLambertMaterial({
            map: new THREE.TextureLoader().load("/textures/no-such-sign.png"),
        })
    );
}

/** A pole as tall as it is told: with no height, no numbers. */
export function pole(height) {
    return new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.05, height, 8).translate(0, height / 2, 0),
        wood()
    );
}

/** A node material: drawn by the WebGPU renderer's WebGL 2 backend. */
export async function nodeBall() {
    const { MeshStandardNodeMaterial } = await import("three/webgpu");
    const { color, positionLocal, sin, mix } = await import("three/tsl");
    const material = new MeshStandardNodeMaterial();
    material.colorNode = mix(
        color(0x2255ff),
        color(0xffaa33),
        sin(positionLocal.y.mul(8)).mul(0.5).add(0.5)
    );
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.5, 24, 16), material);
    ball.position.y = 0.5;
    return ball;
}
`;

// Files the dev server cannot serve, or that fail as they load, and one
// that brings the dev server's own client into the page.
const files = {
    [STYLED]: `import * as THREE from "three";
import "./styled.css";

export const crate = () =>
    new THREE.Mesh(
        new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
        new THREE.MeshLambertMaterial({ color: 0xb07a45 })
    );
`,
    [`${FIXTURES}/styled.css`]: "body { margin: 0; }\n",
    [SYNTAX]: `import * as THREE from "three";

export function crate() {
    return new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1); // BREAKS HERE
}
`,
    [SYNTAX_TYPED]: `import * as THREE from "three";

export function crate(size: number): THREE.Mesh {
    return new THREE.Mesh(new THREE.BoxGeometry(size, size, size); // BREAKS HERE
}
`,
    [IMPORTS]: `import * as THREE from "three";
import { wobble } from "./nowhere.js";

export const crate = () => wobble(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)));
`,
    [PACKAGE]: `import * as THREE from "three";
import { noise } from "a-package-nobody-installed/fast";

export const crate = () => new THREE.Mesh(new THREE.BoxGeometry(noise(), 1, 1));
`,
    [EAGER]: `import * as THREE from "three";

document.querySelector("#no-such-hud").textContent = "ready"; // THROWS AS IT LOADS

export const crate = () => new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
`,
};
/** The line of a fixture that carries a mark, counted from 1. */
const lineOf = (source, mark) =>
    source.split("\n").findIndex((text) => text.includes(mark)) + 1;

const { skip: noBrowser } = browserForTests();
const installed =
    existsSync(join(game, "node_modules/vite")) &&
    existsSync(join(game, "node_modules/three"));
const NOT_INSTALLED =
    "the starter's packages are not installed (npm ci --prefix games/lantern-tag; `pnpm games:look:test` runs it first)";
if (!installed && inCi())
    test("the starter's packages are installed", () =>
        assert.fail(`${NOT_INSTALLED}. In CI these tests must run.`));
const skip = noBrowser || (installed ? false : NOT_INSTALLED);

/** Every look these tests read, asked once. */
const asked = {
    lantern: { file: "src/world.js", exportName: "createLantern" },
    lit: {
        file: "src/world.js",
        exportName: "createLantern",
        args: [{ level: 1 }],
        paper: "dark",
    },
    bearer: { file: "src/world.js", exportName: "createBearer", args: [1.75] },
    yard: { file: "src/world.js", exportName: "createWorld", span: 30 },
    openCan: { file: SHAPES, exportName: "openCan" },
    insideOut: { file: SHAPES, exportName: "insideOut" },
    floatingHat: { file: SHAPES, exportName: "floatingHat" },
    hat: { file: SHAPES, exportName: "floatingHat", part: "hat" },
    sunkBall: { file: SHAPES, exportName: "sunkBall" },
    bead: { file: SHAPES, exportName: "bead" },
    fence: { file: SHAPES, exportName: "fence" },
    fenceLit: { file: SHAPES, exportName: "fence", ownLight: true },
    crate: { file: SHAPES, exportName: "Crate", args: [2] },
    broken: { file: SHAPES, exportName: "broken" },
    later: { file: SHAPES, exportName: "later" },
    steelPole: { file: SHAPES, exportName: "steelPole" },
    nodeBall: { file: SHAPES, exportName: "nodeBall" },
    model: { file: MODEL },
    well: { file: WELL },
    sign: { file: SHAPES, exportName: "sign" },
    styled: { file: STYLED },
    // What cannot be looked at.
    bare: { file: SHAPES, exportName: "pole" },
    syntax: { file: SYNTAX },
    syntaxTyped: { file: SYNTAX_TYPED },
    imports: { file: IMPORTS },
    package: { file: PACKAGE },
    eager: { file: EAGER },
    throws: { file: SHAPES, exportName: "throws" },
    unnamed: { file: SHAPES },
    missing: { file: SHAPES, exportName: "barrel" },
    number: { file: SHAPES, exportName: "LIMIT" },
    nothingToDraw: { file: SHAPES, exportName: "nothingToDraw" },
    emptyGroup: { file: SHAPES, exportName: "emptyGroup" },
    noPart: { file: SHAPES, exportName: "Crate", part: "lid" },
    farSpan: { file: SHAPES, exportName: "sunkBall", span: 0.5 },
};

/** The results, by name: what `look` gave, or the problem it said. */
const got = {};
if (!skip) {
    mkdirSync(join(game, FIXTURES), { recursive: true });
    writeFileSync(join(game, SHAPES), shapes);
    writeFileSync(join(game, WELL), example ?? "");
    for (const [file, source] of Object.entries(files))
        writeFileSync(join(game, file), source);
    copyFileSync(
        join(repo, "games/kits/avatar/test/fixtures/square.vrm"),
        join(game, MODEL)
    );
    const run = async (name) => {
        try {
            got[name] = await look({
                dir: game,
                cwd: game,
                command: "npx oncyber look",
                ...asked[name],
            });
        } catch (error) {
            if (!(error instanceof LookProblem)) throw error;
            got[name] = { problem: error.message };
        }
    };
    // The first alone: it is the one that has the dev server bundle three.
    const [first, ...rest] = Object.keys(asked);
    await run(first);
    // Then a few at a time: each is its own dev server and browser.
    const waiting = [...rest];
    await Promise.all(
        Array.from({ length: 3 }, async () => {
            for (let name = waiting.shift(); name; name = waiting.shift())
                await run(name);
        })
    );
    test.after(() => {
        rmSync(join(game, FIXTURES), { recursive: true, force: true });
        // The sheets the fixtures made; the starter's own stay, as a
        // person's would.
        for (const name of Object.keys(asked)) {
            const { report, picture, reportPath } = got[name] ?? {};
            if (!report || asked[name].file === "src/world.js") continue;
            rmSync(picture, { force: true });
            rmSync(reportPath, { force: true });
        }
    });
}

const near = (actual, expected, by = 0.01) =>
    assert.ok(
        Math.abs(actual - expected) <= by,
        `${actual} is not within ${by} of ${expected}`
    );
/** The share of one view that is the back of one-sided faces. */
const behind = (facts, view) =>
    facts.behind.find((one) => one.view === view).share;
/** A PNG's size, from its header. */
function pngSize(path) {
    const data = readFileSync(path);
    assert.equal(data.subarray(1, 4).toString("latin1"), "PNG");
    return [data.readUInt32BE(16), data.readUInt32BE(20)];
}

test("the starter's lantern: a sheet, and what it is made of", { skip }, () => {
    const { facts, picture, report, reportPath, lines } = got.lantern;
    assert.deepEqual(pngSize(picture), [1544, 1094]);
    assert.ok(statSync(picture).size > 20_000, "the sheet is not blank");
    assert.equal(picture, join(game, ".oncyber/look/createLantern.png"));
    // Its surfaces: the pole and the hat, not the glow around the lamp.
    near(facts.size[0], 0.59);
    near(facts.size[1], 2.52);
    near(facts.size[2], 0.68);
    near(facts.min[1], 0);
    assert.equal(facts.triangles, 74);
    assert.equal(facts.drawCalls, 5);
    assert.equal(facts.meshes, 4);
    assert.equal(facts.sprites, 1);
    assert.equal(facts.materials, 4);
    assert.equal(facts.textures.count, 1);
    assert.deepEqual(facts.textures.largest, { width: 128, height: 128 });
    assert.equal(facts.figure, true);
    assert.equal(facts.grid, 0.5);
    assert.equal(facts.renderer, "webgl");
    assert.deepEqual(report.faults, []);
    // Its halo and its pool of light add to what is behind them.
    assert.equal(facts.glows, 2);
    assert.equal(report.notes.length, 1);
    assert.match(report.notes[0], /--paper dark draws it as at night/);
    assert.equal(lines[0], "createLantern()  src/world.js");
    assert.equal(lines[1], "  picture    .oncyber/look/createLantern.png");
    assert.ok(lines.includes("  faults     none measured"));
    assert.equal(report.picture, ".oncyber/look/createLantern.png");
    assert.equal(reportPath, join(game, ".oncyber/look/createLantern.json"));
});

test(
    "the guide page shows what the command prints for the starter's lantern",
    { skip },
    () => {
        assert.ok(sample, "docs/games/shapes.md has no sample of the lines");
        assert.equal(
            sample.trimEnd(),
            got.lantern.lines.join("\n"),
            "docs/games/shapes.md: paste what `npx oncyber look src/world.js createLantern` prints in games/lantern-tag"
        );
    }
);

test(
    "the guide page's example draws as the page says, with no fault",
    { skip },
    () => {
        assert.ok(example, "docs/games/shapes.md has no createWell example");
        const { facts, report, lines } = got.well;
        assert.equal(lines[0], `createWell()  ${WELL}`);
        // "2.3 m wide, 2.4 m tall, 208 triangles in 3 draw calls, no faults."
        near(facts.size[0], 2.3);
        near(facts.size[1], 2.4);
        assert.equal(facts.triangles, 208);
        assert.equal(facts.drawCalls, 3);
        assert.match(
            page,
            /2\.3 m wide, 2\.4 m tall, 208\s+triangles in 3 draw calls, no faults/
        );
        assert.deepEqual(report.faults, []);
        assert.deepEqual(report.notes, []);
        // Its merged woodwork is named by its part, not as "Mesh".
        assert.ok(facts.heaviest.some(({ name }) => name === '"wood"'));
    }
);

test("called with arguments, on dark paper", { skip }, () => {
    const { facts, report, lines } = got.lit;
    assert.equal(lines[0], 'createLantern({"level":1})  src/world.js');
    assert.equal(facts.paper, "dark");
    assert.match(lines[2], /six views on dark paper;/);
    assert.deepEqual(report.notes, []);
});

test(
    "the starter's figure is one piece: its head sits on its cloak",
    { skip },
    () => {
        const { facts, report } = got.bearer;
        near(facts.size[1], 1.75);
        near(facts.min[1], 0);
        assert.equal(facts.meshes, 5);
        assert.deepEqual(report.faults, []);
        // A head that floated a hand over the cloak was a note here.
        assert.deepEqual(facts.apart, { groups: 0, gaps: null, found: [] });
        assert.deepEqual(report.notes, []);
        // The report beside the sheet is what was returned.
        assert.deepEqual(
            JSON.parse(readFileSync(got.bearer.reportPath, "utf8")),
            report
        );
    }
);

test("the starter's yard, framed by --span", { skip }, () => {
    const { facts, report } = got.yard;
    assert.deepEqual(facts.framed.span, 30);
    near(facts.framed.whole[0], 180, 1);
    assert.equal(facts.lights, 2);
    assert.equal(facts.points, 1);
    assert.equal(facts.sprites, 12);
    assert.equal(facts.grid, 5);
    assert.deepEqual(report.faults, []);
    assert.match(report.notes[0], /^the picture frames 30 m around its origin/);
    assert.ok(
        report.notes.some((note) =>
            /it carries 2 lights of its own, switched off/.test(note)
        )
    );
});

test(
    "an open can shows its inside from above, and not from the side",
    { skip },
    () => {
        const { facts, report } = got.openCan;
        assert.ok(behind(facts, "three-quarter") > 0.15);
        assert.ok(behind(facts, "three-quarter from behind") > 0.15);
        // Level with it, and straight down its walls, there is no inside to see.
        for (const view of ["front", "right", "back", "top"])
            assert.equal(behind(facts, view), 0, view);
        assert.deepEqual(facts.behindParts, ["CylinderGeometry"]);
        assert.equal(report.faults.length, 1);
        assert.match(
            report.faults[0],
            /^in the three-quarter and three-quarter from behind views, up to \d+% of it is the back of one-sided faces \(CylinderGeometry\)/
        );
    }
);

test(
    "a box turned inside out is seen from behind in every view",
    { skip },
    () => {
        const { facts, report } = got.insideOut;
        for (const { view, share } of facts.behind)
            assert.ok(share > 0.95, `${view}: ${share}`);
        assert.match(
            report.faults[0],
            /100% of it is the back of one-sided faces/
        );
    }
);

test(
    "thin parts are not holes: forty pickets, and what they cost",
    { skip },
    () => {
        const { facts, report } = got.fence;
        // The measure once read a tenth of a fence as holes, along its edges.
        for (const { view, share } of facts.behind)
            assert.equal(share, 0, view);
        assert.deepEqual(report.faults, []);
        assert.equal(facts.drawCalls, 40);
        assert.deepEqual(facts.repeats, [{ name: "BoxGeometry", count: 40 }]);
        assert.equal(facts.lights, 1);
        assert.deepEqual(report.notes, [
            "40 meshes share one geometry and one material (BoxGeometry): as one InstancedMesh they are 1 draw call, not 40.",
            "it carries 1 light of its own, switched off for this picture (--own-light draws it by them instead).",
        ]);
        // By its own light, the light is not a note.
        assert.equal(got.fenceLit.facts.ownLight, true);
        assert.equal(got.fenceLit.report.notes.length, 1);
    }
);

test("a part that touches nothing is told with the gap", { skip }, () => {
    const { facts, report } = got.floatingHat;
    assert.equal(facts.apart.groups, 1);
    const [found] = facts.apart.found;
    assert.equal(found.name, '"hat" (ConeGeometry) at 0, 2.24, 0');
    assert.equal(found.nearest, "CylinderGeometry at 0, 1, 0");
    near(found.gap, 0.115, 0.005);
    assert.deepEqual(report.faults, []);
    assert.match(
        report.notes[0],
        /^"hat" \(ConeGeometry\) at 0, 2\.24, 0 touches no other part: the nearest, CylinderGeometry at 0, 1, 0, is 0\.1[12] m away\./
    );
});

test("--part looks at one named part, at its own origin", { skip }, () => {
    const { facts, lines, picture } = got.hat;
    assert.equal(lines[0], `floatingHat() > hat  ${SHAPES}`);
    assert.equal(picture, join(game, ".oncyber/look/floatingHat-hat.png"));
    assert.equal(facts.meshes, 1);
    near(facts.size[1], 0.25);
});

test(
    "a bead has no visitor beside it, and a grid in millimetres",
    { skip },
    () => {
        const { facts, lines } = got.bead;
        assert.equal(facts.figure, false);
        assert.equal(facts.grid, 0.005);
        assert.match(lines[2], /^ {13}six views; grid squares are 0\.005 m;/);
        assert.ok(
            lines.includes("  size       0.1 m wide, 0.1 m tall, 0.1 m deep")
        );
    }
);

test("where it stands and where its origin is", { skip }, () => {
    const { facts, lines } = got.sunkBall;
    near(facts.min[1], -0.5);
    assert.ok(
        lines.includes(
            "  stands     0.5 m of it is below y = 0: placed on the ground that much is under it"
        )
    );
    assert.ok(
        lines.includes(
            "  origin     its middle is 1.2 m to +x of its origin, the point it is placed and turned by"
        )
    );
});

test(
    "a class is made with new, and a promise of a list is waited for",
    { skip },
    () => {
        assert.equal(got.crate.lines[0], `Crate(2)  ${SHAPES}`);
        assert.deepEqual(
            got.crate.facts.size.map((side) => Math.round(side)),
            [2, 2, 2]
        );
        assert.equal(got.crate.facts.triangles, 12);
        assert.equal(got.later.facts.meshes, 2);
        assert.equal(got.later.facts.triangles, 24);
    }
);

test(
    "a part with positions that are not numbers is the fault, not a blank sheet",
    { skip },
    () => {
        const { facts, report } = got.broken;
        assert.deepEqual(facts.broken, [{ name: '"shard"' }]);
        assert.equal(
            report.faults[0],
            '"shard" has positions that are not numbers (NaN), so it cannot be drawn.'
        );
        // The rest of it is still measured.
        assert.deepEqual(
            facts.size.map((side) => Math.round(side)),
            [1, 1, 1]
        );
    }
);

test("metal with nothing around it is said", { skip }, () => {
    assert.equal(got.steelPole.facts.metal, 1);
    assert.match(
        got.steelPole.report.notes[0],
        /^1 material is metal \(metalness 0\.5 or more\) with no envMap/
    );
});

test("a node material is drawn by the WebGPU renderer", { skip }, () => {
    const { facts, report } = got.nodeBall;
    assert.equal(facts.renderer, "webgl, node materials");
    assert.equal(facts.meshes, 1);
    near(facts.size[1], 1);
    assert.ok(facts.triangles > 500);
    assert.deepEqual(report.faults, []);
});

test("a model file is opened as it is", { skip }, () => {
    const { facts, lines, picture } = got.model;
    assert.equal(lines[0], `square  ${MODEL}`);
    assert.equal(picture, join(game, ".oncyber/look/square.png"));
    assert.equal(facts.triangles, 2480);
    assert.equal(facts.meshes, 2);
    assert.deepEqual(facts.file, {
        bytes: statSync(join(game, MODEL)).size,
        files: 1,
    });
    near(facts.size[1], 1.94);
    assert.ok(
        lines.some((line) => /^ {2}file {7}0\.14 MiB to download$/.test(line))
    );
});

test(
    "an error the game's code throws is said with its place in the source",
    { skip },
    () => {
        const line =
            shapes
                .split("\n")
                .findIndex((text) => text.includes("THROWS HERE")) + 1;
        const { problem } = got.throws;
        assert.match(
            problem,
            /^throws\(\) threw: Cannot read properties of undefined/
        );
        assert.match(
            problem,
            /If it takes arguments, pass them: npx oncyber look \.oncyber\/look-test\/shapes\.js throws --args "\[\.\.\.\]"/
        );
        assert.ok(
            problem.includes(`at throws (${SHAPES}:${line}:`),
            `no frame at ${SHAPES}:${line} in:\n${problem}`
        );
    }
);

test(
    "a file it asks for that does not come, and an error it logs, are faults",
    { skip },
    () => {
        const { report, lines } = got.sign;
        assert.deepEqual(report.missing, [
            { url: "/textures/no-such-sign.png", why: 404 },
        ]);
        assert.deepEqual(report.logged, ["sign: no words were given"]);
        assert.deepEqual(report.faults, [
            "1 file it asked for did not come: /textures/no-such-sign.png (404). What it carries is not in the picture.",
            "1 error was logged while it was made: sign: no words were given",
        ]);
        assert.ok(
            lines.includes("  materials  1; 1 texture, with no picture in it")
        );
        // A sound thing misses nothing and logs nothing. One that imports a
        // stylesheet brings the dev server's own client into the page, which
        // looks for a socket this server does not keep: not the thing's error.
        for (const name of ["lantern", "well", "styled"]) {
            assert.deepEqual(got[name].report.missing, [], name);
            assert.deepEqual(got[name].report.logged, [], name);
        }
        assert.deepEqual(got.styled.report.faults, []);
    }
);

test(
    "a file with a mistake in it is said by the place of the mistake, with no stack",
    { skip },
    () => {
        // A .js file: the dev server points at line 1, the look at the line.
        const [first, source, caret, ...more] = got.syntax.problem.split("\n");
        assert.match(
            first,
            new RegExp(`^${SYNTAX}:${lineOf(files[SYNTAX], "BREAKS HERE")}: .+`)
        );
        assert.match(
            source,
            /new THREE\.BoxGeometry\(1, 1, 1\); \/\/ BREAKS HERE$/
        );
        assert.match(caret, /^\s+\^+$/);
        assert.deepEqual(more, []);
        // A .ts file: the builder's words, with the line and the column.
        assert.match(
            got.syntaxTyped.problem,
            new RegExp(
                `^${SYNTAX_TYPED}:${lineOf(
                    files[SYNTAX_TYPED],
                    "BREAKS HERE"
                )}:\\d+: Expected "\\)"`
            )
        );
        // An import of a file that is not there, and of a package that is not.
        assert.match(
            got.imports.problem,
            new RegExp(
                `^${IMPORTS}:2:\\d+: Failed to resolve import "\\./nowhere\\.js"\\. Does the file exist\\?\\n`
            )
        );
        assert.match(
            got.package.problem,
            /Does the file exist\? It reads as a package: is it in package\.json and installed \(`npm install a-package-nobody-installed`\)\?\n/
        );
        for (const name of ["syntax", "syntaxTyped", "imports", "package"])
            assert.doesNotMatch(
                got[name].problem,
                /Internal server error|Plugin:|node_modules|^\s+at /m,
                name
            );
    }
);

test(
    "a module that throws as it loads is said as that, with its place",
    { skip },
    () => {
        const [first, frame] = got.eager.problem.split("\n");
        assert.match(
            first,
            new RegExp(
                `^${EAGER} threw as it loaded, before an export could be called: Cannot set properties of null \\(setting 'textContent'\\)\\. What it does as it loads \\(reading the page, starting the game\\) belongs in a function\\.$`
            )
        );
        assert.match(
            frame,
            new RegExp(
                `^ {2}at ${EAGER}:${lineOf(
                    files[EAGER],
                    "THROWS AS IT LOADS"
                )}:`
            )
        );
    }
);

test(
    "a thing with no numbers, called with no arguments, is told to pass them",
    { skip },
    () => {
        assert.equal(
            got.bare.problem,
            `pole() cannot be drawn: its positions are not numbers (NaN). It was called with no arguments: if it takes some, pass them, as in npx oncyber look ${SHAPES} pole --args "[1.75]"`
        );
    }
);

test("what cannot be looked at is said with what can", { skip }, () => {
    // A module's exports come in the order of their names.
    assert.match(
        got.unnamed.problem,
        /shapes\.js exports Crate, bead, broken, .* and throws\. Name the one to look at: `npx oncyber look \.oncyber\/look-test\/shapes\.js Crate`\./
    );
    assert.match(
        got.missing.problem,
        /has no export named barrel\. It exports Crate,/
    );
    assert.match(
        got.number.problem,
        /exports LIMIT, which is neither a function nor a three\.js object/
    );
    assert.match(
        got.nothingToDraw.problem,
        /^nothingToDraw\(\): it gave an object with speed and name, not a three\.js object/
    );
    assert.match(
        got.emptyGroup.problem,
        /^emptyGroup\(\) has nothing to draw: no mesh, line, points or sprite in it\.$/
    );
    assert.match(
        got.noPart.problem,
        /^Crate\(\) has nothing named "lid"\. Its named parts: box\.$/
    );
    assert.match(
        got.farSpan.problem,
        /^nothing of sunkBall\(\) is within 0\.5 m of its origin: it reaches from x 0\.7 to 1\.7/
    );
});

test("the command: `oncyber look` in the game's folder", { skip }, async () => {
    const cli = join(repo, "games/cli/bin/oncyber.mjs");
    const run = (...args) =>
        new Promise((done) =>
            execFile(
                process.execPath,
                [cli, "look", ...args],
                { cwd: game },
                (error, stdout, stderr) =>
                    done({ code: error?.code ?? 0, stdout, stderr })
            )
        );
    const looked = await run("src/world.js", "createLantern", "--json");
    assert.equal(looked.code, 0, looked.stderr);
    const report = JSON.parse(looked.stdout);
    assert.equal(report.picture, ".oncyber/look/createLantern.png");
    assert.equal(report.triangles, 74);
    assert.deepEqual(report.faults, []);
    // A mistake in what was asked: one line, exit 1, no stack.
    const wrong = await run("src/world.js", "createLamp");
    assert.equal(wrong.code, 1);
    assert.equal(
        wrong.stderr.trim(),
        "oncyber: src/world.js has no export named createLamp. It exports createBearer, createLantern and createWorld: `npx oncyber look src/world.js createBearer`."
    );
});
