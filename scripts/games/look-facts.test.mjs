// What `oncyber look` says of a thing: which export it draws, how the
// numbers read as lines, and which of them are faults.
import assert from "node:assert/strict";
import test from "node:test";
import {
    APART_TOLD,
    BEHIND_SHARE,
    GRID_SQUARES,
    HOLDERS,
    MODEL_FILE,
    MODULE_FILE,
    PHONE_TRIANGLES,
    VISITOR,
    bytes,
    factLines,
    faults,
    fileName,
    gridStep,
    gridStrong,
    metres,
    notes,
    parseCallArgs,
    pickExport,
    pickObject,
    standing,
} from "./look-facts.mjs";
import { SCENE_BUDGETS } from "./scene-profile.mjs";

const object = (extra = {}) => ({ isObject3D: true, ...extra });

/** A sound thing: a crate of one mesh, standing on the ground. */
const crate = (extra = {}) => ({
    name: "crate",
    title: "crate()  src/props.js",
    size: [1, 1, 1],
    min: [-0.5, 0, -0.5],
    max: [0.5, 1, 0.5],
    framed: null,
    triangles: 12,
    drawCalls: 1,
    meshes: 1,
    lines: 0,
    points: 0,
    sprites: 0,
    hidden: 0,
    materials: 1,
    metal: 0,
    geometries: 1,
    textures: { count: 0, bytes: 0, largest: { width: 0, height: 0 } },
    heaviest: [{ name: "BoxGeometry", detail: "", count: 1, triangles: 12 }],
    repeats: [],
    behind: [],
    behindParts: [],
    cards: null,
    apart: { groups: 0, gaps: null, found: [] },
    broken: [],
    lights: 0,
    ownLight: false,
    glows: 0,
    paper: "light",
    figure: true,
    grid: 0.1,
    ...extra,
});

test("the numbers the look shares with the rest of the SDK agree", () => {
    // The triangles a phone's frame carries: the scene profile's budget.
    assert.equal(PHONE_TRIANGLES, SCENE_BUDGETS.phoneTriangles);
    // The avatar kit's default height.
    assert.equal(VISITOR, 1.75);
});

test("the export to look at: the one asked for, the default, or the only one", () => {
    const from = (names, usable, asked) =>
        pickExport({
            names,
            usable,
            asked,
            file: "src/props.js",
            command: "npx oncyber look",
        });
    assert.deepEqual(from(["crate", "SIZE"], ["crate"]), { name: "crate" });
    assert.deepEqual(from(["crate", "barrel"], ["crate", "barrel"], "barrel"), {
        name: "barrel",
    });
    assert.deepEqual(
        from(["default", "crate"], ["default", "crate"]),
        { name: "default" },
        "the default export wins when none is named"
    );
});

test("an export that cannot be looked at is said with the one that can", () => {
    const from = (names, usable, asked) =>
        pickExport({
            names,
            usable,
            asked,
            file: "src/props.js",
            command: "npx oncyber look",
        }).problem;
    // Two to choose from: the command to type is in the message.
    assert.match(
        from(["crate", "barrel"], ["crate", "barrel"]),
        /exports crate and barrel\. Name the one to look at: `npx oncyber look src\/props\.js crate`/
    );
    // A name that is not there.
    assert.match(
        from(["crate"], ["crate"], "crat"),
        /no export named crat\. It exports crate: `npx oncyber look src\/props\.js crate`/
    );
    // A name that is there and is a number.
    assert.match(
        from(["crate", "SIZE"], ["crate"], "SIZE"),
        /exports SIZE, which is neither a function nor a three\.js object.*It can look at crate/
    );
    // Nothing to draw at all: how to export one.
    assert.match(
        from(["SIZE"], []),
        /exports no function and no three\.js object.*export function crate\(\)/
    );
});

test("the object in what an export gave", () => {
    const thing = object();
    assert.deepEqual(pickObject(thing), { object: thing, under: "" });
    // A list of them is drawn together.
    assert.deepEqual(pickObject([thing, thing]), { objects: [thing, thing] });
    // Kept under a usual name, as the starter's world keeps its group.
    for (const key of HOLDERS)
        assert.deepEqual(pickObject({ [key]: thing, update() {} }), {
            object: thing,
            under: key,
        });
    // `root` before any other name; the only one under an unusual name.
    assert.equal(pickObject({ mesh: object(), root: thing }).object, thing);
    assert.deepEqual(pickObject({ lamp: thing, level: 0 }), {
        object: thing,
        under: "lamp",
    });
});

test("what is not a three.js object is said as what it is", () => {
    assert.match(pickObject(undefined).problem, /nothing \(undefined\)/);
    assert.match(pickObject(null).problem, /gave null/);
    assert.match(pickObject(3).problem, /gave a number/);
    assert.match(pickObject([]).problem, /a list of 0/);
    assert.match(pickObject({}).problem, /an empty object/);
    assert.match(
        pickObject({ speed: 1, update() {} }).problem,
        /an object with speed and update, not a three\.js object\. Return the Group or Mesh/
    );
    // Two objects and no usual name: which one is not a guess to make.
    assert.match(
        pickObject({ lamp: object(), pole: object() }).problem,
        /holding 2 three\.js objects \(lamp and pole\).*keep it under `root`/
    );
});

test("--args is JSON, and one value stands for a list of one", () => {
    assert.deepEqual(parseCallArgs(undefined), { args: [] });
    assert.deepEqual(parseCallArgs(""), { args: [] });
    assert.deepEqual(parseCallArgs("[1.75]"), { args: [1.75] });
    assert.deepEqual(parseCallArgs("1.75"), { args: [1.75] });
    assert.deepEqual(parseCallArgs('{ "lit": true }'), {
        args: [{ lit: true }],
    });
    assert.deepEqual(parseCallArgs('[2, "oak", { "lit": true }]'), {
        args: [2, "oak", { lit: true }],
    });
    // Keys with no quotes are the usual slip: said, with what was typed.
    assert.equal(
        parseCallArgs("{ lit: true }").problem,
        `--args is JSON: the function's arguments as a list, or its one argument alone, as in --args "[1.75, 2]" or --args '{ "lit": true }'. JSON wants each key in double quotes. Got: { lit: true }`
    );
    assert.doesNotMatch(parseCallArgs("[1.75").problem, /double quotes/);
});

test("grid squares are 1 or 5 of a unit, and never a mesh across the picture", () => {
    for (const [span, step] of [
        [0.02, 0.001],
        [0.2, 0.01],
        [1, 0.05],
        [1.75, 0.1],
        [2.4, 0.1],
        [3.5, 0.5],
        [12, 0.5],
        [13, 1],
        [24, 1],
        [53, 5],
        [185, 10],
        [351, 50],
        [5000, 500],
    ])
        assert.equal(gridStep(span), step, `a picture ${span} m wide`);
    for (let span = 0.03; span < 40_000; span *= 1.37) {
        const squares = span / gridStep(span);
        assert.ok(
            squares <= GRID_SQUARES && squares >= GRID_SQUARES / 5 - 1e-9,
            `${span} m is ${squares} squares`
        );
    }
    // Nothing to measure by is a metre.
    for (const span of [0, -1, NaN, Infinity]) assert.equal(gridStep(span), 1);
    // The stronger lines fall on the next round number.
    assert.equal(gridStrong(0.1), 10);
    assert.equal(gridStrong(0.5), 2);
    assert.equal(gridStrong(5), 2);
    assert.equal(gridStrong(10), 10);
});

test("lengths and file names", () => {
    assert.equal(metres(0.684), "0.68 m");
    assert.equal(metres(0.1), "0.1 m");
    assert.equal(metres(0.005), "0.005 m");
    assert.equal(metres(0.0124), "0.012 m");
    assert.equal(metres(0.0004), "0.0004 m");
    assert.equal(metres(0), "0 m");
    assert.equal(metres(46), "46 m");
    assert.equal(metres(185.12), "185 m");
    assert.equal(metres(1234.5), "1,235 m");
    assert.equal(fileName("createLantern"), "createLantern");
    assert.equal(fileName("street lamp > head"), "street-lamp-head");
    assert.equal(fileName("../../etc/passwd"), "..-..-etc-passwd");
    assert.equal(fileName("///"), "thing");
    assert.ok(fileName("a".repeat(200)).length <= 60);
});

test("bytes, as they are said", () => {
    assert.equal(bytes(2_883_584), "2.75 MiB");
    assert.equal(bytes(89_478_485), "85.3 MiB");
    assert.equal(bytes(148_652), "0.14 MiB");
    assert.equal(bytes(87_381), "85 KiB");
    assert.equal(bytes(1024), "1 KiB");
    assert.equal(bytes(600), "600 bytes");
    // A .gltf with its buffer and its pictures beside it.
    assert.match(
        factLines(crate({ file: { bytes: 87_381, files: 3 } }), {
            picture: "p.png",
        }).join("\n"),
        /^ {2}file {7}85 KiB to download, in 3 files$/m
    );
});

test("the files it opens", () => {
    for (const file of ["a.glb", "a.gltf", "a.VRM"])
        assert.ok(MODEL_FILE.test(file), file);
    for (const file of ["a.js", "a.mjs", "a.ts", "a.tsx", "a.jsx", "a.mts"])
        assert.ok(MODULE_FILE.test(file), file);
    for (const file of ["a.json", "a.png", "a.fbx", "a.obj", "glb"])
        assert.ok(!MODEL_FILE.test(file) && !MODULE_FILE.test(file), file);
});

test("where it stands against the ground", () => {
    assert.match(standing([0, 0, 0], [1, 1, 1]), /^on the ground/);
    // A finger under on a tall thing is on the ground; half of it is not.
    assert.match(standing([0, -0.01, 0], [1, 1.94, 1]), /^on the ground/);
    assert.match(standing([0, -0.02, 0], [185, 91, 185]), /^on the ground/);
    assert.equal(
        standing([0, -0.5, 0], [1, 1, 1]),
        "0.5 m of it is below y = 0: placed on the ground that much is under it"
    );
    assert.equal(
        standing([0, 1.49, 0], [0.3, 0.3, 0.3]),
        "its lowest point is 1.49 m above y = 0: placed on the ground it floats that high"
    );
    // The allowance does not grow with a world: a metre under is under.
    assert.match(standing([0, -1, 0], [500, 300, 500]), /^1 m of it is below/);
});

test("a sound thing has no faults and no notes", () => {
    assert.deepEqual(faults(crate()), []);
    assert.deepEqual(notes(crate()), []);
    const lines = factLines(crate(), { picture: ".oncyber/look/crate.png" });
    assert.equal(lines[0], "crate()  src/props.js");
    assert.equal(lines[1], "  picture    .oncyber/look/crate.png");
    assert.match(
        lines[2],
        /six views; the orange figure is a 1\.75 m visitor; grid squares are 0\.1 m; the two boldest lines cross at its origin; the arrow points to its front \(\+z\)/
    );
    assert.deepEqual(lines.slice(3), [
        "  size       1 m wide, 1 m tall, 1 m deep",
        "  stands     on the ground (its lowest point is at y = 0)",
        "  origin     under its middle",
        "  triangles  12 in 1 mesh, 1 draw call (under 0.1% of the 100,000 a phone's frame carries)",
        "  materials  1; no textures",
        "  faults     none measured",
    ]);
});

test("the lines say what is drawn, how heavy, and from where it is placed", () => {
    const lines = factLines(
        crate({
            size: [1, 1, 1],
            min: [0.7, 0, -0.5],
            max: [1.7, 1, 0.5],
            triangles: 6144,
            drawCalls: 95,
            meshes: 82,
            points: 1,
            sprites: 12,
            materials: 45,
            textures: {
                count: 2,
                bytes: 349_525,
                largest: { width: 256, height: 256 },
            },
            file: { bytes: 2_883_584 },
            heaviest: [
                {
                    name: "SphereGeometry",
                    detail: "widthSegments 64, heightSegments 48",
                    count: 1,
                    triangles: 5952,
                },
                {
                    name: "CylinderGeometry",
                    detail: "radialSegments 8",
                    count: 12,
                    triangles: 192,
                },
            ],
            figure: false,
            paper: "dark",
            grid: 5,
        }),
        { picture: "look.png" }
    ).join("\n");
    assert.match(lines, /six views on dark paper; grid squares are 5 m;/);
    assert.match(
        lines,
        /origin     its middle is 1\.2 m to \+x of its origin, the point it is placed and turned by/
    );
    assert.match(
        lines,
        /triangles  6,144 in 82 meshes, 1 point cloud, 12 sprites, 95 draw calls \(6\.1% of the 100,000/
    );
    assert.match(
        lines,
        /materials  45; 2 textures, the largest 256 x 256, about 0\.33 MiB on the card/
    );
    assert.match(lines, /file       2\.75 MiB to download$/m);
    assert.match(
        lines,
        /heaviest   SphereGeometry \(widthSegments 64, heightSegments 48\): 5,952 triangles; 12 CylinderGeometry \(radialSegments 8\): 192$/m
    );
});

test("faults: a part that cannot be drawn, a hole, more than a phone carries", () => {
    const found = faults(
        crate({
            broken: [{ name: '"blade" (BoxGeometry)' }],
            behind: [
                { view: "three-quarter", share: 0.27 },
                { view: "front", share: 0 },
                { view: "top", share: 0.26 },
                // Under the share that counts: an edge, not a hole.
                { view: "back", share: BEHIND_SHARE / 2 },
            ],
            behindParts: ["CylinderGeometry"],
            triangles: PHONE_TRIANGLES + 1,
        })
    );
    assert.equal(found.length, 3);
    assert.equal(
        found[0],
        '"blade" (BoxGeometry) has positions that are not numbers (NaN), so it cannot be drawn.'
    );
    assert.match(
        found[1],
        /^in the three-quarter and top views, up to 27% of it is the back of one-sided faces \(CylinderGeometry\)\. A game draws nothing there, so a solid thing shows a hole: turn those faces round, close the shape, or give that material `side: THREE\.DoubleSide`\./
    );
    assert.match(found[2], /more than a phone's whole frame should draw/);
    // One view: no "up to", no plural.
    assert.match(
        faults(crate({ behind: [{ view: "top", share: 1 }] }))[0],
        /^in the top view, 100% of it is the back/
    );
    // The lines carry each fault, the first beside the label.
    const lines = factLines(
        crate({ behind: [{ view: "top", share: 1 }], triangles: 200_000 }),
        { picture: "p.png" }
    );
    const at = lines.findIndex((line) =>
        line.startsWith("  faults     in the top view")
    );
    assert.ok(at > 0);
    assert.match(lines[at + 1], /^ {13}it alone is more than a phone's/);
});

test("faults: a file that did not come, an error it logged", () => {
    const found = faults(
        crate({
            missing: [{ url: "/textures/sign.png", why: 404 }],
            logged: [
                "THREE.WebGLProgram: Shader Error 0 - VALIDATE_STATUS false",
            ],
        })
    );
    assert.deepEqual(found, [
        "1 file it asked for did not come: /textures/sign.png (404). What it carries is not in the picture.",
        "1 error was logged while it was made: THREE.WebGLProgram: Shader Error 0 - VALIDATE_STATUS false",
    ]);
    // More than three of either: the first three, and how many more.
    const many = faults(
        crate({
            missing: ["a", "b", "c", "d", "e"].map((name) => ({
                url: `/${name}.png`,
                why: name === "a" ? "net::ERR_FAILED" : 404,
            })),
            logged: ["one", "two", "three", "four"],
        })
    );
    assert.deepEqual(many, [
        "5 files it asked for did not come: /a.png (net::ERR_FAILED), /b.png (404), /c.png (404), and 2 more. What they carry is not in the picture.",
        "4 errors were logged while it was made: one | two | three | and 1 more",
    ]);
    // Neither, as a look with nothing wrong gives them: no fault.
    assert.deepEqual(faults(crate({ missing: [], logged: [] })), []);
});

test("a texture with no picture is said as that, not as 0 x 0", () => {
    const materials = (textures) =>
        factLines(crate({ textures }), { picture: "p.png" }).find((line) =>
            line.startsWith("  materials")
        );
    const none = { width: 0, height: 0 };
    assert.equal(
        materials({ count: 1, empty: 1, bytes: 0, largest: none }),
        "  materials  1; 1 texture, with no picture in it"
    );
    assert.equal(
        materials({ count: 2, empty: 2, bytes: 0, largest: none }),
        "  materials  1; 2 textures, with no picture in them"
    );
    assert.equal(
        materials({
            count: 3,
            empty: 1,
            bytes: 349_525,
            largest: { width: 256, height: 256 },
        }),
        "  materials  1; 3 textures (1 with no picture), the largest 256 x 256, about 0.33 MiB on the card"
    );
    assert.equal(
        materials({ count: 0, bytes: 0, largest: none }),
        "  materials  1; no textures"
    );
});

test("notes: facts that are right in one thing and a mistake in another", () => {
    const said = notes(
        crate({
            framed: { span: 30, whole: [185, 91, 185] },
            cards: {
                views: [{ view: "back", share: 0.08 }],
                parts: ["CircleGeometry"],
            },
            apart: {
                groups: 1,
                gaps: [0.12, 0.12],
                found: [
                    {
                        name: '"hat" (ConeGeometry) at 0, 2.24, 0',
                        parts: 1,
                        nearest: "CylinderGeometry at 0, 1, 0",
                        gap: 0.12,
                    },
                ],
            },
            metal: 1,
            glows: 2,
            repeats: [{ name: "BoxGeometry", count: 40 }],
            lights: 2,
            hidden: 1,
        })
    );
    assert.deepEqual(said, [
        "the picture frames 30 m around its origin; all of it is 185 m wide and 185 m deep.",
        "in the back view its flat one-sided parts (CircleGeometry) are seen from behind, where they are not drawn: right for a backdrop or a decal, a hole in a sign or a wall.",
        '"hat" (ConeGeometry) at 0, 2.24, 0 touches no other part: the nearest, CylinderGeometry at 0, 1, 0, is 0.12 m away. Right for a part that floats, a gap in a thing that should be one piece.',
        "1 material is metal (metalness 0.5 or more) with no envMap. Metal shows what is around it: in a scene with no `scene.environment` it draws near black, as here.",
        "2 parts add light to what is behind (AdditiveBlending), which this light paper washes out: --paper dark draws it as at night.",
        "40 meshes share one geometry and one material (BoxGeometry): as one InstancedMesh they are 1 draw call, not 40.",
        "it carries 2 lights of its own, switched off for this picture (--own-light draws it by them instead).",
        "1 part set invisible is left out.",
    ]);
});

test("notes that depend on how it was drawn", () => {
    // On dark paper a glow reads: nothing to say.
    assert.deepEqual(notes(crate({ glows: 2, paper: "dark" })), []);
    // By its own lights, they are not switched off.
    assert.deepEqual(notes(crate({ lights: 2, ownLight: true })), []);
    // A group of parts that floats is told with how many they are.
    assert.match(
        notes(
            crate({
                apart: {
                    groups: 1,
                    gaps: [0.06, 0.06],
                    found: [
                        {
                            name: "SphereGeometry and 2 more at 0, 1.55, 0",
                            parts: 3,
                            nearest:
                                "CylinderGeometry and 1 more at 0, 0.65, 0",
                            gap: 0.06,
                        },
                    ],
                },
            })
        )[0],
        /^SphereGeometry and 2 more at 0, 1\.55, 0 touch no other part: the nearest, CylinderGeometry and 1 more at 0, 0\.65, 0, is 0\.06 m away\./
    );
});

test("many parts standing apart are a scene, said once", () => {
    const one = {
        name: '"sign" at 0, 3, 0',
        parts: 1,
        nearest: '"wall" at 4, 3, 0',
        gap: 5.27,
    };
    const said = notes(
        crate({
            apart: {
                groups: APART_TOLD + 10,
                gaps: [5.27, 25.54],
                found: [one, one, one],
            },
        })
    );
    assert.deepEqual(said, [
        `${
            APART_TOLD + 10
        } parts or groups of parts touch no other part, by 5.27 m to 25.54 m: right for a scene of separate things, gaps in a thing that should be one piece.`,
    ]);
    // Up to that many are each told.
    assert.equal(
        notes(
            crate({
                apart: {
                    groups: APART_TOLD,
                    gaps: [5.27, 5.27],
                    found: [one, one, one],
                },
            })
        ).length,
        APART_TOLD
    );
});
