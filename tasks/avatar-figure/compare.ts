/**
 * Draws a figure in a style and sets it beside a picture of the character
 * it is meant to be, so the two can be told apart feature by feature.
 *
 *   cd tasks/avatar-figure && npm ci
 *   npm run compare -- --style stagehand
 *   npm run compare -- --style stagehand --reference sheet.png \
 *       --eyes 614.5,130.6,591.3,124.4,639.5,130.6,662.7,124.4
 *
 * It needs the frontend's packages installed (`pnpm install` at the root)
 * and a Chromium for Playwright (`npx playwright install chromium`, once).
 *
 * Without a reference it writes the fixed views of the style to
 * `out/<style>/`: `face`, `three-quarter`, `side`, `back`, `eye-left`,
 * `eye-right`, `nose`, `nose-three-quarter`, `nose-side`, `profile`,
 * `body`, `body-back`, `body-side`, and a row of expressions. It also says what the
 * figure's head measures in eye widths, from the front and from the
 * side, in the words a style is written in.
 *
 * With a reference (a front view of the character, eyes open) it also
 * writes:
 *
 * - `compare-face.png` and `compare-eyes.png`: the picture and the figure
 *   side by side, framed alike;
 * - `measure-eyes.png`: each eye of the picture under a grid in eye
 *   widths from its inner corner, which is the unit a style's eye
 *   outline, iris, lids and brows are written in. Read the numbers off
 *   it into the style, run again, compare;
 * - `measure-face.png`: the picture's face and the figure's, made the
 *   same size by the width of an eye, under a grid in eye widths across
 *   from the middle of the face and down from the inner corners of the
 *   eyes: what the levels and the outline of a style's head are read
 *   off;
 * - `measure-nose.png`: the picture's nose and the figure's, closer,
 *   under the same grid: where the tip, the wings and the ridge of a
 *   style's nose are read off, as far as a view from the front shows
 *   them. How far the tip stands off the face is read off a picture of
 *   the character from the side.
 *
 * `--body body.png` is a picture of the whole character from the front,
 * standing with its arms out, which is what its build is read off: how
 * many heads tall it is, how far its arms reach, how broad its shoulders
 * are. `--body-ends crown,sole` says how far down the picture the crown
 * of its head (under any hair) and the soles of its feet are, in the
 * picture's pixels; run with `--body` alone first to find them.
 * `measure-body.png` is then the picture with the figure's outline drawn
 * over it, and the figure beside it, each from crown to sole under a grid
 * in parts of that height. `--body-middle x` is for a character that is
 * not in the middle of its picture. The command also prints the figure's
 * own build in the same parts.
 *
 * `--side side.png` is a picture of the character from the side, which
 * is what its nose, lips and chin are read off. A style counts those from
 * the place where the nose meets the lip, so that is what the picture is
 * set by: `--side-root x,y` says where it is, in the picture's pixels (run
 * with `--side` alone first for `measure-side-picture.png`, the picture
 * under a grid of its own pixels). `measure-side.png` is then the picture
 * with the figure's outline drawn over it, and the figure beside it, both
 * under a grid in eye widths from that place: forwards, and up. The width
 * of an eye in the picture is taken from `--eyes` where the two pictures
 * are drawn to one scale, as on a character sheet, or given as
 * `--side-eye pixels`. `--side-faces left` is for a picture that faces
 * the other way.
 *
 * `--eyes` says where the picture's eyes are, in its pixels from its top
 * left corner: the inner then the outer corner of the eye on the viewer's
 * left, then the same for the eye on the right (eight numbers). To find
 * them, run with `--reference` alone first: `measure-picture.png` is the
 * picture under a grid of its own pixels, and `--region x,y,width,height`
 * is that part of it, closer.
 *
 * `--set eyes.radius=0.25` tries a change to the style without editing
 * it (repeatable; the value is JSON). `--expression happy` holds one.
 * `--views face,eye-right` draws only those. `--stance wave` stands it
 * in one of the stock stances instead of arms out. Four views are drawn
 * only when asked for: `ear`, `ear-front` and `ear-back`, close on an ear
 * and the hair round it from the side, from in front and from behind,
 * and `nape`, close on the back of the neck.
 *
 * `--form basic` draws the figure's basic form (the one a world draws:
 * it blinks and opens its mouth, and has no other expression) instead of
 * the full one. `--crowd 60` also writes `crowd.png`: that many of the
 * character drawn as one, each in a stance and a look of its own, and
 * says how many draws it took. Each figure of the crowd is drawn with as
 * much of its mesh as its size in the picture can show, to within
 * `--pixels` of a pixel (a quarter unless given; 0 draws them all whole).
 * `--detail 2` draws the views with the figure thinned for a view that
 * can show nothing under that many millimetres. `--as-crowd` draws the views with the
 * figure as a crowd of one instead of by itself: a check that a figure
 * of a crowd is drawn as one alone is, the pictures being the same.
 *
 * `--cut bob` draws the figure in that cut of hair in place of its
 * style's (an id from figure/hairCuts.ts; `none` for no hair), and
 * `--set hair={"colour":"#7a4a2a"}` colours it. A figure with hair is
 * seen from a little further off in the views of its face.
 *
 * `--hair other.vrm` tries another model's hair on: whatever of that model
 * is hair is made the size of this head and set on it, shaded plainly in
 * `--hair-colour` (a dark brown unless given), to judge its shape by. It
 * is a fitting, not part of the figure.
 *
 * The figure is drawn by a headless browser's software WebGL, so the
 * pictures come out the same on any machine.
 */
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import {
    ASKED_VIEWS,
    BODY_SPAN,
    EYE_VIEW,
    FACE_SPAN,
    FACE_SPAN_WITH_HAIR,
    NOSE_VIEW,
    PROFILE_VIEW,
    VIEWS,
} from "./compare/views.ts";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.resolve(HERE, "../..");
const FIGURE = path.join(ROOT, "frontend/public/models/figure_male.vrm");

const EXPRESSIONS = ["blink", "aa", "happy", "Surprised", "angry", "sad"];
/** What of them the basic form has. */
const BASIC_EXPRESSIONS = ["blink", "aa"];

const { values } = parseArgs({
    options: {
        style: { type: "string", default: "stagehand" },
        reference: { type: "string" },
        eyes: { type: "string" },
        body: { type: "string" },
        "body-ends": { type: "string" },
        "body-middle": { type: "string" },
        side: { type: "string" },
        "side-root": { type: "string" },
        "side-eye": { type: "string" },
        "side-faces": { type: "string", default: "right" },
        set: { type: "string", multiple: true, default: [] },
        expression: { type: "string" },
        form: { type: "string", default: "full" },
        stance: { type: "string" },
        crowd: { type: "string" },
        "as-crowd": { type: "boolean", default: false },
        detail: { type: "string" },
        pixels: { type: "string" },
        views: { type: "string" },
        region: { type: "string" },
        hair: { type: "string" },
        "hair-colour": { type: "string", default: "#2a2224" },
        cut: { type: "string" },
        out: { type: "string" },
    },
});
const outDir = path.resolve(values.out || path.join(HERE, "out", values.style));
mkdirSync(outDir, { recursive: true });

// Packages come from this folder; failing that, from wherever Node is
// told to look (NODE_PATH), as on machines that keep a browser ready.
const need = createRequire(import.meta.url);
const { build } = need("esbuild") as typeof import("esbuild");
const { chromium } = need("playwright") as typeof import("playwright");

const three = path.join(ROOT, "node_modules/three");
const bundle = path.join(HERE, "out", "page.js");
await build({
    entryPoints: [path.join(HERE, "compare/page.ts")],
    bundle: true,
    format: "iife",
    outfile: bundle,
    target: "es2022",
    logLevel: "error",
    nodePaths: [
        path.join(ROOT, "node_modules"),
        path.join(ROOT, "frontend/node_modules"),
    ],
    // One copy of three, the build the app uses.
    alias: {
        "three/webgpu": path.join(three, "build/three.webgpu.js"),
        "three/tsl": path.join(three, "build/three.tsl.js"),
        "three/examples/jsm/loaders/GLTFLoader.js": path.join(
            three,
            "examples/jsm/loaders/GLTFLoader.js"
        ),
        three: path.join(three, "build/three.webgpu.js"),
    },
});

const reference = values.reference && path.resolve(values.reference);
if (reference && !existsSync(reference))
    throw new Error(`No picture at ${reference}`);
const whole = values.body && path.resolve(values.body);
if (whole && !existsSync(whole)) throw new Error(`No picture at ${whole}`);
const side = values.side && path.resolve(values.side);
if (side && !existsSync(side)) throw new Error(`No picture at ${side}`);
const hair = values.hair && path.resolve(values.hair);
if (hair && !existsSync(hair)) throw new Error(`No model at ${hair}`);
// With another model's hair tried on, the face views take in more
// above the head. A figure whose style gives it a cut is seen that way
// without being asked, and the page says which it drew.
const askedSpan = hair ? FACE_SPAN_WITH_HAIR : 0;
const served: Record<string, () => string> = {
    "/page.js": () => bundle,
    "/figure.vrm": () => FIGURE,
    "/reference": () => reference,
    "/side": () => side,
    "/body": () => whole,
    "/hair.vrm": () => hair,
};
const server = createServer((request, response) => {
    const url = new URL(request.url, "http://localhost");
    if (url.pathname === "/") {
        response.setHeader("content-type", "text/html");
        response.end(
            "<!doctype html><style>html,body{margin:0;overflow:hidden;" +
                "background:#fff}canvas{display:block}</style><body>" +
                '<script src="/page.js"></script></body>'
        );
        return;
    }
    // Pictures already drawn, for laying out beside others.
    const drawn = url.pathname.startsWith("/drawn/")
        ? path.join(outDir, path.basename(url.pathname))
        : served[url.pathname]?.();
    if (!drawn || !existsSync(drawn) || !statSync(drawn).isFile()) {
        response.statusCode = 404;
        response.end();
        return;
    }
    response.end(readFileSync(drawn));
}).listen(0);
const address = server.address();
const origin = `http://localhost:${
    typeof address === "object" ? address.port : 0
}`;

const browser = await chromium.launch({
    args: [
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
        "--ignore-gpu-blocklist",
    ],
});

type Result = Record<string, any>;
/** Open the page with a query, wait for it, and keep a picture of it. */
async function shoot(
    name: string,
    query: URLSearchParams,
    [width, height]: [number, number]
): Promise<Result> {
    const page = await browser.newPage({
        viewport: { width, height },
        deviceScaleFactor: 1,
    });
    page.on("pageerror", (error) => console.error(`  ${name}: ${error}`));
    await page.goto(`${origin}/?${query}`, { timeout: 600_000 });
    await page.waitForFunction(
        "window.__compare && window.__compare.status",
        null,
        { timeout: 600_000 }
    );
    const result = (await page.evaluate("window.__compare")) as Result;
    if (result.status !== "ready")
        throw new Error(`${name}: ${result.message}`);
    await page.screenshot({ path: path.join(outDir, `${name}.png`) });
    await page.close();
    return result;
}

const styleQuery = () => {
    const query = new URLSearchParams({ style: values.style });
    // A cut for its hair, in place of its style's; `none` for no hair.
    if (values.cut)
        query.append(
            "set",
            values.cut === "none"
                ? "shape.hair=null"
                : `shape.hair=${JSON.stringify(values.cut)}`
        );
    for (const change of values.set) query.append("set", change);
    if (values.expression) query.set("expression", values.expression);
    if (values.form !== "full") query.set("form", values.form);
    if (values.stance) query.set("stance", values.stance);
    if (values.detail) query.set("detail", values.detail);
    if (values["as-crowd"]) {
        query.set("form", "basic");
        query.set("as", "crowd");
    }
    if (hair) query.set("hair", values["hair-colour"]);
    if (askedSpan) query.set("span", String(askedSpan));
    return query;
};
type Tile = {
    src: string;
    crop?: number[];
    at: number[];
    label?: string;
    flip?: boolean;
    outline?: { src: string; flip?: boolean };
    // As page.ts draws it.
    grid?: {
        origin: number[];
        from: number[];
        unit: number;
        across: number;
        up: number;
        step: number;
        numbered: number;
        places: number;
    };
};
const layOut = (name: string, width: number, height: number, tiles: Tile[]) =>
    shoot(
        name,
        new URLSearchParams({
            sheet: JSON.stringify({ width, height, tiles }),
        }),
        [width, height]
    );

try {
    // The style's fixed views.
    const wanted = values.views
        ? values.views.split(",")
        : Object.keys(VIEWS).filter((view) => !ASKED_VIEWS.includes(view));
    // Setting it beside a picture takes these.
    if (reference && values.eyes)
        for (const view of ["face", "eye-left", "eye-right", "nose"])
            if (!wanted.includes(view)) wanted.push(view);
    if (side && !wanted.includes("profile")) wanted.push("profile");
    if (whole && !wanted.includes("body")) wanted.push("body");
    let measured: Result | null = null;
    for (const view of wanted) {
        if (!VIEWS[view]) throw new Error(`No view called ${view}`);
        const query = styleQuery();
        query.set("view", view);
        measured = await shoot(view, query, VIEWS[view]);
        console.log(`  ${view}.png`);
    }
    if (measured)
        console.log(
            `  ${measured.style} (${measured.form}): ${measured.triangles} ` +
                `triangles in ${measured.drawCalls} draws, eyes ` +
                `${(measured.eyes.right.width * 1000).toFixed(1)} mm wide`
        );
    if (measured?.head) {
        const { levels, widths } = measured.head;
        const two = (n: number) => n.toFixed(2);
        console.log(
            `  its head, in eye widths: nose ${two(levels.nose)}, mouth ` +
                `${two(levels.mouth)}, chin ${two(levels.chin)} below the ` +
                `eyes, crown ${two(levels.crown)} above; half-width ` +
                widths
                    .map(([down, half]: number[]) => `${two(half)} at ${down}`)
                    .join(", ")
        );
    }
    if (measured?.head?.build) {
        const { height, heads, span, shoulders } = measured.head.build;
        console.log(
            `  its build: ${height.toFixed(3)} m tall, ${heads.toFixed(2)} ` +
                `heads; over its height, ${span.toFixed(3)} from fingertip ` +
                `to fingertip and ${shoulders.toFixed(3)} from one arm's ` +
                `joint to the other's`
        );
    }
    if (measured?.head?.mouth) {
        const { width, curve } = measured.head.mouth;
        console.log(
            `  its mouth, in eye widths: ${width.toFixed(2)} wide, the ` +
                `middle of its line ${Math.abs(curve).toFixed(2)} ` +
                `${curve < 0 ? "below" : "above"} its corners`
        );
    }
    if (measured?.head?.side) {
        const { tip, root, upperLip, mouthLine, lowerLip, chin } =
            measured.head.side;
        const two = (n: number) => n.toFixed(2);
        const stands = (n: number) =>
            n < 0 ? `${two(-n)} behind it` : `${two(n)} in front of it`;
        console.log(
            `  from the side, in eye widths: the nose meets the lip ` +
                `${two(root)} below the eyes; its tip is ${two(tip[0])} ` +
                `above that place and ${two(tip[1])} in front of it; the ` +
                `upper lip stands ${stands(upperLip)}, the line where the ` +
                `lips meet ${stands(mouthLine)}, the lower lip ` +
                `${stands(lowerLip)}, the chin ${stands(chin)}`
        );
    }
    if (measured?.cut)
        console.log(
            `  its hair: the cut ${measured.cut.name}, ` +
                `${measured.cut.triangles} triangles`
        );
    if (measured?.hair)
        console.log(
            `  hair tried on: ${measured.hair.triangles} triangles, made ` +
                `${measured.hair.fit.toFixed(3)} times its size to fit`
        );
    if (!values.views && !values.expression) {
        // A row of expressions, to see that the face still moves.
        const size = 420;
        const tiles: Tile[] = [];
        // A crowd blinks by the clock, not when told to.
        const expressions = values["as-crowd"]
            ? ["aa"]
            : values.form === "basic"
            ? BASIC_EXPRESSIONS
            : EXPRESSIONS;
        for (const [i, expression] of expressions.entries()) {
            const query = styleQuery();
            query.set("view", "face");
            query.set("expression", expression);
            await shoot(`expression-${expression}`, query, [size, size]);
            tiles.push({
                src: `/drawn/expression-${expression}.png`,
                at: [i * size, 0, size, size],
                label: expression,
            });
        }
        await layOut("expressions", size * expressions.length, size, tiles);
        console.log("  expressions.png");
    }
    if (values.crowd) {
        // Many of the character at once, each a little different.
        const query = styleQuery();
        query.set("crowd", values.crowd);
        // Late enough that some of them are caught blinking.
        query.set("time", "2.95");
        if (values.pixels) query.set("pixels", values.pixels);
        const drawn = await shoot("crowd", query, [1600, 1000]);
        console.log(
            `  crowd.png: ${drawn.figures} figures of ${drawn.trianglesEach} ` +
                `triangles, ${drawn.drawnTriangles} triangles in ` +
                `${drawn.drawCalls} draws (` +
                drawn.levels
                    .map(
                        (level: Result) =>
                            `${level.figures} at ${level.triangles}`
                    )
                    .join(", ") +
                ")"
        );
    }

    if (reference && !values.eyes) {
        // The picture, or a part of it, under a grid of its own pixels:
        // what to find the corners of its eyes on.
        const { sizes } = await layOut("measure-picture", 8, 8, [
            { src: "/reference", at: [0, 0, 8, 8] },
        ]);
        const whole = [0, 0, ...sizes["/reference"]];
        const region = values.region
            ? values.region.split(",").map(Number)
            : whole;
        if (region.length !== 4 || region.some(Number.isNaN))
            throw new Error("--region takes four numbers: x, y, width, height");
        const zoom = 1600 / region[2];
        // Lines no closer than 12 pixels of the page.
        const step = [1, 2, 5, 10, 20, 50, 100].find((s) => s * zoom >= 12);
        await layOut("measure-picture", 1600, Math.round(region[3] * zoom), [
            {
                src: "/reference",
                crop: region,
                at: [0, 0, 1600, Math.round(region[3] * zoom)],
                grid: {
                    origin: [0, 0],
                    from: [region[0], region[1]],
                    unit: zoom,
                    across: 1,
                    up: -1,
                    step: step ?? 100,
                    numbered: 5,
                    places: 0,
                },
            },
        ]);
        console.log(
            `  measure-picture.png: the picture (${whole[2]} by ${whole[3]}) ` +
                `under a grid of its own pixels, a line every ${
                    step ?? 100
                }, ` +
                "counted from its top left corner. Find the corners of the " +
                "eyes on it (--region x,y,width,height looks closer) and " +
                "pass them as --eyes."
        );
    }
    if (reference && values.eyes && measured) {
        const n = values.eyes.split(",").map(Number);
        if (n.length !== 8 || n.some(Number.isNaN))
            throw new Error("--eyes takes eight numbers");
        // On the viewer's left and right: inner corner, outer corner.
        const eyes = {
            left: { inner: [n[0], n[1]], outer: [n[2], n[3]] },
            right: { inner: [n[4], n[5]], outer: [n[6], n[7]] },
        };
        const [ew, eh] = VIEWS["eye-left"];
        const eyeTiles: Tile[] = [];
        const gridTiles: Tile[] = [];
        (["left", "right"] as const).forEach((side, row) => {
            const { inner, outer } = eyes[side];
            const width = Math.abs(outer[0] - inner[0]);
            const out = Math.sign(outer[0] - inner[0]);
            const x0 =
                out > 0
                    ? inner[0] - EYE_VIEW.inwards * width
                    : inner[0] - EYE_VIEW.outwards * width;
            const crop = [
                x0,
                inner[1] - EYE_VIEW.up * width,
                (EYE_VIEW.inwards + EYE_VIEW.outwards) * width,
                (EYE_VIEW.up + EYE_VIEW.down) * width,
            ];
            const y = row * (eh + 10);
            eyeTiles.push(
                {
                    src: "/reference",
                    crop,
                    at: [0, y, ew, eh],
                    label: "Picture",
                },
                {
                    src: `/drawn/eye-${side}.png`,
                    at: [ew + 10, y, ew, eh],
                    label: "Figure",
                }
            );
            const unit = ew / (EYE_VIEW.inwards + EYE_VIEW.outwards);
            gridTiles.push({
                src: "/reference",
                crop,
                at: [0, y, ew, eh],
                label: `Eye on the ${side}: eye widths from its inner corner`,
                grid: {
                    origin: [
                        (out > 0 ? EYE_VIEW.inwards : EYE_VIEW.outwards) * unit,
                        EYE_VIEW.up * unit,
                    ],
                    from: [0, 0],
                    unit,
                    across: out,
                    up: 1,
                    step: 0.1,
                    numbered: 5,
                    places: 1,
                },
            });
        });
        await layOut("compare-eyes", ew * 2 + 10, eh * 2 + 10, eyeTiles);
        await layOut("measure-eyes", ew, eh * 2 + 10, gridTiles);
        // The faces, set to the same size by the distance between the
        // inner corners of their eyes.
        const between = (a: number[], b: number[]) =>
            Math.hypot(a[0] - b[0], a[1] - b[1]);
        const perMetre =
            between(eyes.left.inner, eyes.right.inner) /
            Math.abs(measured.eyes.right.x - measured.eyes.left.x);
        const faceSpan: number = measured.faceSpan ?? FACE_SPAN;
        const half = (faceSpan / 2) * perMetre;
        const middle = [
            (eyes.left.inner[0] + eyes.right.inner[0]) / 2,
            (eyes.left.inner[1] + eyes.right.inner[1]) / 2 - 0.003 * perMetre,
        ];
        const [fw, fh] = VIEWS.face;
        await layOut("compare-face", fw * 2 + 10, fh, [
            {
                src: "/reference",
                crop: [middle[0] - half, middle[1] - half, half * 2, half * 2],
                at: [0, 0, fw, fh],
                label: "Picture",
            },
            {
                src: "/drawn/face.png",
                at: [fw + 10, 0, fw, fh],
                label: "Figure",
            },
        ]);
        // Both faces again, this time made the same size by the width of
        // an eye, under a grid in eye widths: across from the middle of
        // the face, and down from the inner corners of the eyes. It is
        // what a style's levels and outline of the head are read off.
        const eyeMetres =
            (measured.eyes.left.width + measured.eyes.right.width) / 2;
        const eyePixels =
            (Math.abs(eyes.left.outer[0] - eyes.left.inner[0]) +
                Math.abs(eyes.right.outer[0] - eyes.right.inner[0])) /
            2;
        const drawnPerMetre = fh / faceSpan;
        const picturePerMetre = eyePixels / eyeMetres;
        const halfPicture = (faceSpan / 2) * picturePerMetre;
        const corners = [
            (eyes.left.inner[0] + eyes.right.inner[0]) / 2,
            (eyes.left.inner[1] + eyes.right.inner[1]) / 2,
        ];
        const grid = {
            origin: [fw / 2, fh / 2 + 0.003 * drawnPerMetre],
            from: [0, 0],
            unit: eyeMetres * drawnPerMetre,
            across: 1,
            up: -1,
            step: 0.1,
            numbered: 5,
            places: 1,
        };
        await layOut("measure-face", fw * 2 + 10, fh, [
            {
                src: "/reference",
                crop: [
                    corners[0] - halfPicture,
                    corners[1] - 0.003 * picturePerMetre - halfPicture,
                    halfPicture * 2,
                    halfPicture * 2,
                ],
                at: [0, 0, fw, fh],
                label: "Picture: eye widths from between the eyes",
                grid,
            },
            {
                src: "/drawn/face.png",
                at: [fw + 10, 0, fw, fh],
                label: "Figure",
                grid,
            },
        ]);
        // The noses, each seen from its own eyes: the same part of the
        // face, under a grid in eye widths from the middle of the face
        // and down from the inner corners of the eyes. It is what a
        // style's nose is read off, as far as the front shows it.
        const [nw, nh] = VIEWS.nose;
        const noseUnit = nh / (NOSE_VIEW.up + NOSE_VIEW.down);
        const noseGrid = {
            origin: [nw / 2, NOSE_VIEW.up * noseUnit],
            from: [0, 0],
            unit: noseUnit,
            across: 1,
            up: -1,
            step: 0.05,
            numbered: 5,
            places: 2,
        };
        await layOut("measure-nose", nw * 2 + 10, nh, [
            {
                src: "/reference",
                crop: [
                    corners[0] - NOSE_VIEW.across * eyePixels,
                    corners[1] - NOSE_VIEW.up * eyePixels,
                    NOSE_VIEW.across * 2 * eyePixels,
                    (NOSE_VIEW.up + NOSE_VIEW.down) * eyePixels,
                ],
                at: [0, 0, nw, nh],
                label: "Picture: eye widths from between the eyes",
                grid: noseGrid,
            },
            {
                src: "/drawn/nose.png",
                at: [nw + 10, 0, nw, nh],
                label: "Figure",
                grid: noseGrid,
            },
        ]);
        console.log(
            "  compare-face.png, compare-eyes.png, measure-eyes.png, " +
                "measure-face.png, measure-nose.png"
        );
    }
    if (whole && measured) {
        // The picture of the whole character and the figure, each from
        // the crown of its head to the soles of its feet, under a grid
        // in parts of that height: across from its middle, and down from
        // its crown. It is what a style's build is read off.
        const { sizes } = await layOut("measure-body", 8, 8, [
            { src: "/body", at: [0, 0, 8, 8] },
        ]);
        const [pictureWide, pictureTall] = sizes["/body"];
        if (!values["body-ends"]) {
            const zoom = 1600 / pictureWide;
            const step = [1, 2, 5, 10, 20, 50, 100].find((s) => s * zoom >= 12);
            await layOut("measure-body", 1600, Math.round(pictureTall * zoom), [
                {
                    src: "/body",
                    at: [0, 0, 1600, Math.round(pictureTall * zoom)],
                    grid: {
                        origin: [0, 0],
                        from: [0, 0],
                        unit: zoom,
                        across: 1,
                        up: -1,
                        step: step ?? 100,
                        numbered: 5,
                        places: 0,
                    },
                },
            ]);
            console.log(
                "  measure-body.png: the picture under a grid of its own " +
                    "pixels. Find how far down the crown of the head (under " +
                    "any hair) and the soles of the feet are, and pass them " +
                    "as --body-ends crown,sole; --body-middle x if the " +
                    "character is not in the middle of the picture."
            );
        } else {
            const ends = values["body-ends"].split(",").map(Number);
            if (
                ends.length !== 2 ||
                ends.some(Number.isNaN) ||
                ends[1] <= ends[0]
            )
                throw new Error("--body-ends takes two numbers: crown, sole");
            const middle = values["body-middle"]
                ? Number(values["body-middle"])
                : pictureWide / 2;
            const [bw, bh] = VIEWS.body;
            // A view of the body takes in the figure's height and a
            // little more, the figure in the middle of it.
            const tall = bh / BODY_SPAN;
            const top = (bh - tall) / 2;
            const zoom = tall / (ends[1] - ends[0]);
            const grid = {
                origin: [bw / 2, top],
                from: [0, 0],
                unit: tall,
                across: 1,
                up: -1,
                step: 0.02,
                numbered: 5,
                places: 1,
            };
            await layOut("measure-body", bw * 2 + 10, bh, [
                {
                    src: "/body",
                    crop: [
                        middle - bw / 2 / zoom,
                        ends[0] - top / zoom,
                        bw / zoom,
                        bh / zoom,
                    ],
                    at: [0, 0, bw, bh],
                    label: "Picture, with the figure's outline",
                    outline: { src: "/drawn/body.png" },
                    grid,
                },
                {
                    src: "/drawn/body.png",
                    at: [bw + 10, 0, bw, bh],
                    label: "Figure",
                    grid,
                },
            ]);
            console.log("  measure-body.png");
        }
    }
    if (side && measured) {
        // The picture from the side and the figure, both set by the place
        // where the nose meets the lip, under a grid in eye widths from
        // that place: forwards, and up. It is what a style's nose, lips
        // and chin are read off.
        const [pw, ph] = VIEWS.profile;
        const { front, above, below } = PROFILE_VIEW;
        const unit = ph / (above + below);
        const right = values["side-faces"] !== "left";
        const origin = [right ? pw - front * unit : front * unit, above * unit];
        const grid = {
            origin,
            from: [0, 0],
            unit,
            across: right ? 1 : -1,
            up: 1,
            step: 0.1,
            numbered: 5,
            places: 1,
        };
        if (!values["side-root"]) {
            // Nothing to set it by yet: the picture under a grid of its
            // own pixels, to find the place on.
            const { sizes } = await layOut("measure-side-picture", 8, 8, [
                { src: "/side", at: [0, 0, 8, 8] },
            ]);
            const whole = [0, 0, ...sizes["/side"]];
            const region = values.region
                ? values.region.split(",").map(Number)
                : whole;
            const zoom = 1600 / region[2];
            const step = [1, 2, 5, 10, 20, 50, 100].find((s) => s * zoom >= 12);
            await layOut(
                "measure-side-picture",
                1600,
                Math.round(region[3] * zoom),
                [
                    {
                        src: "/side",
                        crop: region,
                        at: [0, 0, 1600, Math.round(region[3] * zoom)],
                        grid: {
                            origin: [0, 0],
                            from: [region[0], region[1]],
                            unit: zoom,
                            across: 1,
                            up: -1,
                            step: step ?? 100,
                            numbered: 5,
                            places: 0,
                        },
                    },
                ]
            );
            console.log(
                "  measure-side-picture.png: the picture from the side under " +
                    "a grid of its own pixels. Find the place where the nose " +
                    "meets the lip on it and pass it as --side-root x,y."
            );
        } else {
            const root = values["side-root"].split(",").map(Number);
            if (root.length !== 2 || root.some(Number.isNaN))
                throw new Error("--side-root takes two numbers: x, y");
            // The width of an eye in the picture: as given, or as in the
            // picture from the front where the two are drawn to one scale.
            const n = values.eyes ? values.eyes.split(",").map(Number) : [];
            const eyePixels = values["side-eye"]
                ? Number(values["side-eye"])
                : n.length === 8
                ? (Math.abs(n[2] - n[0]) + Math.abs(n[6] - n[4])) / 2
                : NaN;
            if (!(eyePixels > 0))
                throw new Error(
                    "--side needs the width of an eye in its picture: " +
                        "--side-eye pixels, or --eyes for a picture from " +
                        "the front drawn to the same scale"
                );
            const zoom = unit / eyePixels;
            await layOut("measure-side", pw * 2 + 10, ph, [
                {
                    src: "/side",
                    crop: [
                        root[0] - origin[0] / zoom,
                        root[1] - origin[1] / zoom,
                        pw / zoom,
                        ph / zoom,
                    ],
                    at: [0, 0, pw, ph],
                    label: "Picture, with the figure's outline",
                    outline: { src: "/drawn/profile.png", flip: right },
                    grid,
                },
                {
                    src: "/drawn/profile.png",
                    at: [pw + 10, 0, pw, ph],
                    label: "Figure",
                    flip: right,
                    grid,
                },
            ]);
            console.log("  measure-side.png");
        }
    }
    console.log(`Wrote ${path.relative(process.cwd(), outDir) || "."}`);
} finally {
    await browser.close();
    server.close();
}
