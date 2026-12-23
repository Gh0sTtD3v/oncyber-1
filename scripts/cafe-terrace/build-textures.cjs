#!/usr/bin/env node
// Builds frontend/public/worlds/cafe-terrace/paint/ from the painting itself,
// the way the Starry Night world is textured from its painting: every surface
// in the world wears Van Gogh's actual brushwork.
//
//   PLAYWRIGHT=/path/to/node_modules/playwright node scripts/cafe-terrace/build-textures.cjs
//
// Source: Vincent van Gogh, "Terrace of a café at night (Place du Forum)",
// 1888, Kröller-Müller Museum. Public-domain photograph from Wikimedia
// Commons (6415 × 8000), downloaded to data/painting.jpg on first run.
//
// Outputs, all in the frame and colours of the reference reproduction the
// easel camera is fitted to (coordinates below are percent of that frame).
// With data/reference.png present, the colours follow that reproduction area
// by area; without it, only on average:
//   canvas.webp   the whole painting, projected from the easel onto the scene
//   canvas.webp   has the painting's people and furniture taken out and the
//                 floor and wall behind them grown back: they are real 3D
//   masks.png     red: where the canvas may be projected (everywhere, now
//                 that the canvas holds no people); green: where it is sky;
//                 blue: the heart of that sky, clear of the roofs
//   cards.json    where the painting's people stand and sit (the world puts
//                 real 3D townsfolk there)
//   <tile>.webp   seamless brush textures grown from clean patches of the
//                 canvas by image quilting (Efros & Freeman 2001)
//
// Image work runs in Chrome through Playwright, so there are no native image
// libraries to install.
const fs = require("fs");
const path = require("path");

const here = __dirname;
const SOURCE = path.join(here, "data", "painting.jpg");
// The reproduction the easel view is fitted to (794 × 1000; not committed).
const REFERENCE = path.join(here, "data", "reference.png");
const OUT = path.join(
    here,
    "..",
    "..",
    "frontend",
    "public",
    "worlds",
    "cafe-terrace",
    "paint"
);
const SOURCE_URL =
    "https://commons.wikimedia.org/wiki/Special:FilePath/Van_Gogh_-_Terrace_of_a_Caf%C3%A9_at_Night_(Place_du_Forum)_1888.jpg";

// How the reference frame sits on the photograph: u' = u * sx + ox (fractions).
const FRAME = { sx: 0.97, sy: 0.9745, ox: 0.006, oy: 0.0115 };
// The photograph is truer to the canvas; the reference is brighter and more
// saturated. Per channel: mean and deviation of each, to carry one to the other.
const COLOUR = {
    from: { mean: [80.06, 86.01, 70.5], dev: [45.97, 31.66, 36.14] },
    to: { mean: [125.94, 112.47, 87.06], dev: [71.46, 61.42, 53.29] },
};

// Clean patches: [x0, y0, x1, y1], output size, quilting block.
const PATCHES = {
    sky: { rect: [56.5, 0.8, 82, 21], size: 2048, block: 260 },
    cobbleCool: { rect: [52, 84, 98.5, 99.5], size: 2048, block: 230 },
    cobbleWarm: { rect: [79.5, 62, 98.5, 78], size: 2048, block: 220 },
    wallLit: { rect: [17.6, 59, 23, 71.5], size: 1024, block: 150 },
    wallViolet: { rect: [44, 9.5, 50.5, 24], size: 1024, block: 150 },
    wallBlue: { rect: [24.5, 0.5, 33.5, 9.5], size: 1024, block: 150 },
    wallNight: { rect: [86, 2, 94, 12], size: 1024, block: 150 },
    wallDeep: { rect: [60.5, 40, 67.5, 49.5], size: 1024, block: 150 },
    foliage: { rect: [87, 13, 99.5, 38], size: 1024, block: 190 },
    awning: { rect: [30, 31, 53, 42], size: 1024, block: 170 },
    floor: { rect: [16.6, 74.0, 21.4, 78.0], size: 512, block: 90 },
    pier: { rect: [9.8, 53, 14, 86], size: 512, block: 100 },
    shutter: { rect: [15.5, 1, 22, 9], size: 512, block: 120 },
    flame: { rect: [0.6, 60, 3.6, 79], size: 256, block: 70 },
};

// The people and furniture: outline, where the feet touch, and what they stand on.
const CARDS = [
    {
        name: "tableLeft",
        poly: [
            [21.3, 73],
            [24.5, 72.3],
            [28.2, 73],
            [28.3, 75.3],
            [26.5, 76.5],
            [27.8, 84.8],
            [22.2, 84.8],
            [23.3, 76.5],
            [21.3, 75.3],
        ],
        foot: [25, 84.6],
        on: "street",
        kind: "table",
    },
    {
        name: "tableCentre",
        poly: [
            [32, 70],
            [36, 69.3],
            [39.5, 70.5],
            [40, 72.5],
            [45, 72],
            [51.8, 73],
            [52, 75.6],
            [49.5, 77],
            [50.5, 84.5],
            [42, 84.8],
            [41.5, 85.8],
            [32.5, 85.8],
            [31.3, 78],
        ],
        foot: [41, 85],
        on: "street",
        kind: "table",
    },
    {
        name: "chairRight",
        poly: [
            [53, 69.6],
            [56, 68.6],
            [58.8, 69.6],
            [59.5, 75.5],
            [62, 77],
            [62.6, 85],
            [53, 85],
            [52.3, 78],
        ],
        foot: [57.5, 84.8],
        on: "street",
        kind: "table",
    },
    {
        name: "patronsLeft",
        poly: [
            [23, 59.5],
            [34, 60.5],
            [34, 73],
            [25, 73],
            [23, 69],
        ],
        foot: [29, 72.6],
        on: "terrace",
        kind: "patrons",
    },
    {
        name: "waiter",
        poly: [
            [33.5, 57.5],
            [46.5, 55.5],
            [47, 72],
            [34, 72],
        ],
        foot: [40, 71.6],
        on: "terrace",
        kind: "patrons",
    },
    {
        name: "patronsRight",
        poly: [
            [46.5, 57],
            [58.5, 58],
            [59, 73],
            [47, 73],
        ],
        foot: [52, 72.4],
        on: "terrace",
        kind: "patrons",
    },
    {
        name: "tableStreet",
        poly: [
            [62.5, 68.3],
            [76.5, 68.3],
            [77, 70.8],
            [74, 71.5],
            [73, 77],
            [70.5, 79.5],
            [62.5, 79.8],
            [61.5, 73],
            [64, 71.5],
            [62.5, 70.5],
        ],
        foot: [68, 79.4],
        on: "street",
        kind: "table",
    },
    {
        name: "tableFar",
        poly: [
            [55.3, 61.5],
            [58, 60.8],
            [59.5, 62.8],
            [63.3, 63],
            [63.6, 65],
            [63.4, 68.6],
            [55.6, 68.3],
        ],
        foot: [59.5, 68.2],
        on: "street",
        kind: "table",
    },
    {
        name: "manYellow",
        poly: [
            [62.6, 57.2],
            [68.4, 57.2],
            [68.4, 67.2],
            [62.6, 67.2],
        ],
        foot: [65.5, 66.6],
        on: "street",
        kind: "figure",
    },
    {
        name: "couple",
        poly: [
            [70.2, 53.3],
            [80.6, 53.3],
            [80.6, 65.8],
            [70.2, 65.8],
        ],
        foot: [75, 65.1],
        on: "street",
        kind: "figure",
    },
    {
        name: "womanRed",
        poly: [
            [66.0, 54],
            [71.0, 54],
            [71.0, 61.8],
            [66.0, 61.8],
        ],
        foot: [68.5, 61.1],
        on: "street",
        kind: "figure",
    },
    {
        name: "byTheDoor",
        poly: [
            [53.5, 51.5],
            [58.5, 51.5],
            [58.5, 60.5],
            [53.5, 60.5],
        ],
        foot: [56, 60.1],
        on: "street",
        kind: "figure",
    },
];
// Where the canvas is night sky (the rest of that corner is roofs and the tree).
const SKY = [
    [34.5, 0],
    [35, 9],
    [50.5, 14.5],
    [52, 16],
    [52.5, 32],
    [56.5, 32],
    [57, 37],
    [60, 37],
    [62.5, 35.5],
    [63, 30],
    [64.5, 28.5],
    [65.5, 30.5],
    [66, 35],
    [68.5, 34.5],
    [69, 27],
    [72, 25.5],
    [73, 24],
    [73.5, 21],
    [75, 20.5],
    [75.5, 23.5],
    [77.5, 23.5],
    [78, 15],
    [80.5, 13],
    [82.5, 12.5],
    [83, 4],
    [85, 3],
    [85.5, 0],
];

async function main() {
    const { chromium } = require(process.env.PLAYWRIGHT || "playwright");
    fs.mkdirSync(path.dirname(SOURCE), { recursive: true });
    fs.mkdirSync(OUT, { recursive: true });
    if (!fs.existsSync(SOURCE)) {
        const response = await fetch(SOURCE_URL, {
            headers: { "User-Agent": "texture-build/1.0 (generic client)" },
        });
        if (!response.ok) throw new Error(`Painting: HTTP ${response.status}`);
        fs.writeFileSync(SOURCE, Buffer.from(await response.arrayBuffer()));
    }
    for (const file of fs.readdirSync(OUT)) fs.unlinkSync(path.join(OUT, file));

    const browser = await chromium.launch({
        channel: process.env.CHROME_CHANNEL || "chrome",
    });
    const page = await browser.newPage();
    page.on("console", (message) => console.log(message.text()));
    page.on("pageerror", (error) => console.error(String(error)));
    await page.setContent("<body></body>");
    await page.evaluate(async (b64) => {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        window.painting = await createImageBitmap(new Blob([bytes]));
        window.images = {};
    }, fs.readFileSync(SOURCE).toString("base64"));
    // The reproduction the easel is fitted to, if present: its local colour
    // is carried onto the photograph (which keeps the brushwork's detail).
    if (fs.existsSync(REFERENCE))
        await page.evaluate(async (b64) => {
            const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
            window.reference = await createImageBitmap(new Blob([bytes]));
        }, fs.readFileSync(REFERENCE).toString("base64"));
    else console.log("no data/reference.png: global colour match only");
    const save = async (name, file, type = "image/webp", quality = 0.86) => {
        const b64 = await page.evaluate(
            async ([name, type, quality]) => {
                const blob = await window.images[name].convertToBlob({
                    type,
                    quality,
                });
                const bytes = new Uint8Array(await blob.arrayBuffer());
                let s = "";
                for (let i = 0; i < bytes.length; i += 32768)
                    s += String.fromCharCode(...bytes.subarray(i, i + 32768));
                return btoa(s);
            },
            [name, type, quality]
        );
        fs.writeFileSync(path.join(OUT, file), Buffer.from(b64, "base64"));
        console.log(
            `${file}: ${(fs.statSync(path.join(OUT, file)).size / 1024).toFixed(
                0
            )} KB`
        );
    };

    const cards = await page.evaluate(lab, {
        patches: PATCHES,
        cards: CARDS,
        sky: SKY,
        frame: FRAME,
        colour: COLOUR,
    });
    for (const name of Object.keys(PATCHES)) await save(name, `${name}.webp`);
    await save("canvas", "canvas.webp", "image/webp", 0.9);
    await save("masks", "masks.png", "image/png");
    fs.writeFileSync(path.join(OUT, "cards.json"), JSON.stringify(cards));
    await browser.close();
}

/** Runs in the page. */
function lab({ patches, cards, sky, frame, colour }) {
    // Painted furniture outside every cut-out: the legs of the table behind
    // the left-hand patrons, and a leg of the front table on the left.
    const LOOSE_FURNITURE = [
        [
            [24.5, 72.5],
            [33.5, 72.5],
            [33.5, 77.2],
            [24.5, 77.2],
        ],
        [
            [19.8, 76],
            [21.6, 76],
            [21.6, 82.5],
            [19.8, 82.5],
        ],
    ];
    // ---- the painting in the reference's frame and colours ----
    const W = 4800;
    const H = Math.round((W * 1000) / 794);
    const full = new OffscreenCanvas(W, H);
    const context = full.getContext("2d", { willReadFrequently: true });
    context.imageSmoothingQuality = "high";
    const p = window.painting;
    context.drawImage(
        p,
        frame.ox * p.width,
        frame.oy * p.height,
        frame.sx * p.width,
        frame.sy * p.height,
        0,
        0,
        W,
        H
    );
    {
        const image = context.getImageData(0, 0, W, H);
        const d = image.data;
        for (let c = 0; c < 3; c++) {
            const gain = colour.to.dev[c] / colour.from.dev[c];
            const lut = new Uint8ClampedArray(256);
            for (let v = 0; v < 256; v++)
                lut[v] = (v - colour.from.mean[c]) * gain + colour.to.mean[c];
            for (let i = c; i < d.length; i += 4) d[i] = lut[d[i]];
        }
        // The reference is also more saturated than the photograph.
        for (let i = 0; i < d.length; i += 4) {
            const grey = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
            for (let c = 0; c < 3; c++)
                d[i + c] = grey + (d[i + c] - grey) * 1.22;
        }
        context.putImageData(image, 0, 0);
    }
    // Local colour: the reproduction's colour, blurred, minus the
    // photograph's, blurred, added back to the photograph. Each area takes
    // the reproduction's hue and value, and keeps the photograph's strokes.
    if (window.reference) {
        const radius = Math.round(W * 0.006);
        const blurred = (draw) => {
            const c = new OffscreenCanvas(W, H);
            const g = c.getContext("2d", { willReadFrequently: true });
            g.filter = `blur(${radius}px)`;
            draw(g);
            return g.getImageData(0, 0, W, H).data;
        };
        const target = blurred((g) =>
            g.drawImage(window.reference, 0, 0, W, H)
        );
        const own = blurred((g) => g.drawImage(full, 0, 0));
        const image = context.getImageData(0, 0, W, H);
        const d = image.data;
        // Not quite all the way: the photograph's own light stays a little.
        const STRENGTH = 0.85;
        for (let i = 0; i < d.length; i += 4)
            for (let c = 0; c < 3; c++)
                d[i + c] += (target[i + c] - own[i + c]) * STRENGTH;
        context.putImageData(image, 0, 0);
    }

    let seed = 1888;
    const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    };
    // ---- image quilting ----
    function quilt(source, sw, sh, size, block) {
        const overlap = Math.round(block / 4);
        const step = block - overlap;
        const out = new Uint8ClampedArray(size * size * 4);
        const count = Math.ceil((size - overlap) / step);
        const CANDIDATES = 260;
        const errors = new Float32Array(block * block);
        for (let by = 0; by < count; by++)
            for (let bx = 0; bx < count; bx++) {
                const ox = bx * step;
                const oy = by * step;
                // Pick the patch that best agrees with what is already laid.
                let best = Infinity;
                const scored = [];
                for (let k = 0; k < CANDIDATES; k++) {
                    const px = Math.floor(random() * (sw - block));
                    const py = Math.floor(random() * (sh - block));
                    let error = 0;
                    if (bx > 0)
                        for (let y = 0; y < block && oy + y < size; y += 2)
                            for (let x = 0; x < overlap; x += 2) {
                                const o = ((oy + y) * size + ox + x) * 4;
                                const s = ((py + y) * sw + px + x) * 4;
                                const r = out[o] - source[s];
                                const g = out[o + 1] - source[s + 1];
                                const b = out[o + 2] - source[s + 2];
                                error += r * r + g * g + b * b;
                            }
                    if (by > 0)
                        for (let y = 0; y < overlap; y += 2)
                            for (
                                let x = 0;
                                x < block && ox + x < size;
                                x += 2
                            ) {
                                const o = ((oy + y) * size + ox + x) * 4;
                                const s = ((py + y) * sw + px + x) * 4;
                                const r = out[o] - source[s];
                                const g = out[o + 1] - source[s + 1];
                                const b = out[o + 2] - source[s + 2];
                                error += r * r + g * g + b * b;
                            }
                    scored.push([error, px, py]);
                    if (error < best) best = error;
                    if (bx === 0 && by === 0) break;
                }
                const close = scored.filter(
                    (item) => item[0] <= best * 1.3 + 1
                );
                const [, px, py] = close[Math.floor(random() * close.length)];

                // Where the new block overlaps the old, cut along the path of least difference.
                const difference = (x, y) => {
                    if (ox + x >= size || oy + y >= size) return 0;
                    const o = ((oy + y) * size + ox + x) * 4;
                    const s = ((py + y) * sw + px + x) * 4;
                    const r = out[o] - source[s];
                    const g = out[o + 1] - source[s + 1];
                    const b = out[o + 2] - source[s + 2];
                    return r * r + g * g + b * b;
                };
                const cutX = new Int16Array(block).fill(-1); // first column taken from the new block, per row
                const cutY = new Int16Array(block).fill(-1);
                if (bx > 0) {
                    for (let y = 0; y < block; y++)
                        for (let x = 0; x < overlap; x++) {
                            let e = difference(x, y);
                            if (y > 0) {
                                let m = errors[(y - 1) * block + x];
                                if (x > 0)
                                    m = Math.min(
                                        m,
                                        errors[(y - 1) * block + x - 1]
                                    );
                                if (x < overlap - 1)
                                    m = Math.min(
                                        m,
                                        errors[(y - 1) * block + x + 1]
                                    );
                                e += m;
                            }
                            errors[y * block + x] = e;
                        }
                    let x = 0;
                    for (let i = 1; i < overlap; i++)
                        if (
                            errors[(block - 1) * block + i] <
                            errors[(block - 1) * block + x]
                        )
                            x = i;
                    for (let y = block - 1; y >= 0; y--) {
                        cutX[y] = x;
                        if (y === 0) break;
                        let next = x;
                        for (const c of [x - 1, x + 1])
                            if (
                                c >= 0 &&
                                c < overlap &&
                                errors[(y - 1) * block + c] <
                                    errors[(y - 1) * block + next]
                            )
                                next = c;
                        x = next;
                    }
                }
                if (by > 0) {
                    for (let x = 0; x < block; x++)
                        for (let y = 0; y < overlap; y++) {
                            let e = difference(x, y);
                            if (x > 0) {
                                let m = errors[y * block + x - 1];
                                if (y > 0)
                                    m = Math.min(
                                        m,
                                        errors[(y - 1) * block + x - 1]
                                    );
                                if (y < overlap - 1)
                                    m = Math.min(
                                        m,
                                        errors[(y + 1) * block + x - 1]
                                    );
                                e += m;
                            }
                            errors[y * block + x] = e;
                        }
                    let y = 0;
                    for (let i = 1; i < overlap; i++)
                        if (
                            errors[i * block + block - 1] <
                            errors[y * block + block - 1]
                        )
                            y = i;
                    for (let x = block - 1; x >= 0; x--) {
                        cutY[x] = y;
                        if (x === 0) break;
                        let next = y;
                        for (const c of [y - 1, y + 1])
                            if (
                                c >= 0 &&
                                c < overlap &&
                                errors[c * block + x - 1] <
                                    errors[next * block + x - 1]
                            )
                                next = c;
                        y = next;
                    }
                }
                for (let y = 0; y < block && oy + y < size; y++)
                    for (let x = 0; x < block && ox + x < size; x++) {
                        if (x < cutX[y] || y < cutY[x]) continue;
                        const o = ((oy + y) * size + ox + x) * 4;
                        const s = ((py + y) * sw + px + x) * 4;
                        out[o] = source[s];
                        out[o + 1] = source[s + 1];
                        out[o + 2] = source[s + 2];
                        out[o + 3] = 255;
                    }
            }
        return out;
    }

    /**
     * Make a quilt repeat without a seam. The quilt is grown `band` pixels
     * larger than the tile; the strip past the tile's far edge is what should
     * come next, so it is stitched over the tile's near edge along the path
     * where the two differ least. Once across, once down.
     */
    function wrap(image, full, size, band) {
        const at = (x, y) => (y * full + x) * 4;
        const stitch = (vertical) => {
            const errors = new Float32Array(size * band);
            const difference = (i, j) => {
                // i runs along the seam, j across the band.
                const a = vertical ? at(j, i) : at(i, j);
                const b = vertical ? at(size + j, i) : at(i, size + j);
                const r = image[a] - image[b];
                const g = image[a + 1] - image[b + 1];
                const bl = image[a + 2] - image[b + 2];
                return r * r + g * g + bl * bl;
            };
            for (let i = 0; i < size; i++)
                for (let j = 0; j < band; j++) {
                    let e = difference(i, j);
                    if (i > 0) {
                        let m = errors[(i - 1) * band + j];
                        if (j > 0)
                            m = Math.min(m, errors[(i - 1) * band + j - 1]);
                        if (j < band - 1)
                            m = Math.min(m, errors[(i - 1) * band + j + 1]);
                        e += m;
                    }
                    errors[i * band + j] = e;
                }
            let j = 0;
            for (let k = 1; k < band; k++)
                if (
                    errors[(size - 1) * band + k] <
                    errors[(size - 1) * band + j]
                )
                    j = k;
            for (let i = size - 1; i >= 0; i--) {
                // Before the cut the near edge becomes "what comes after the far edge".
                for (let k = 0; k < j; k++) {
                    const a = vertical ? at(k, i) : at(i, k);
                    const b = vertical ? at(size + k, i) : at(i, size + k);
                    image[a] = image[b];
                    image[a + 1] = image[b + 1];
                    image[a + 2] = image[b + 2];
                }
                if (i === 0) break;
                let next = j;
                for (const c of [j - 1, j + 1])
                    if (
                        c >= 0 &&
                        c < band &&
                        errors[(i - 1) * band + c] <
                            errors[(i - 1) * band + next]
                    )
                        next = c;
                j = next;
            }
        };
        stitch(true);
        stitch(false);
        const out = new Uint8ClampedArray(size * size * 4);
        for (let y = 0; y < size; y++)
            out.set(image.subarray(at(0, y), at(size, y)), y * size * 4);
        return out;
    }

    for (const [name, { rect, size, block }] of Object.entries(patches)) {
        const x = Math.round((rect[0] / 100) * W);
        const y = Math.round((rect[1] / 100) * H);
        const w = Math.round(((rect[2] - rect[0]) / 100) * W);
        const h = Math.round(((rect[3] - rect[1]) / 100) * H);
        const source = context.getImageData(x, y, w, h).data;
        const side = Math.min(block, w - 2, h - 2);
        const band = Math.round(side / 3);
        const grown = quilt(source, w, h, size + band, side);
        const pixels = wrap(grown, size + band, size, band);
        const canvas = new OffscreenCanvas(size, size);
        canvas
            .getContext("2d")
            .putImageData(new ImageData(pixels, size, size), 0, 0);
        window.images[name] = canvas;
        console.log(`${name}: ${w}x${h} -> ${size}x${size}`);
    }

    // ---- the canvas, as projected ----
    const CW = 2560;
    const CH = Math.round((CW * 1000) / 794);
    const canvas = new OffscreenCanvas(CW, CH);
    const cg = canvas.getContext("2d");
    cg.imageSmoothingQuality = "high";
    cg.drawImage(full, 0, 0, CW, CH);
    window.images.canvas = canvas;

    /**
     * Lift a figure off the cobbles it was painted on, so it can stand
     * anywhere. The ground behind it is guessed row by row from the strip of
     * paint at each side of the box; what differs from that guess is figure.
     */
    function matte(g, w, h) {
        const image = g.getImageData(0, 0, w, h);
        const d = image.data;
        const EDGE = Math.max(3, Math.round(w * 0.07));
        const differs = new Float32Array(w * h);
        for (let y = 0; y < h; y++) {
            const side = (from) => {
                const sum = [0, 0, 0];
                for (let x = from; x < from + EDGE; x++)
                    for (let c = 0; c < 3; c++)
                        sum[c] += d[(y * w + x) * 4 + c];
                return sum.map((v) => v / EDGE);
            };
            const left = side(0);
            const right = side(w - EDGE);
            for (let x = 0; x < w; x++) {
                const t = x / (w - 1);
                let distance = 0;
                for (let c = 0; c < 3; c++) {
                    const ground = left[c] * (1 - t) + right[c] * t;
                    distance += (d[(y * w + x) * 4 + c] - ground) ** 2;
                }
                differs[y * w + x] = Math.sqrt(distance);
            }
        }
        const blur = (source, radius) => {
            const pass = new Float32Array(w * h);
            const out = new Float32Array(w * h);
            for (let y = 0; y < h; y++)
                for (let x = 0; x < w; x++) {
                    let sum = 0;
                    for (let k = -radius; k <= radius; k++)
                        sum +=
                            source[y * w + Math.max(0, Math.min(w - 1, x + k))];
                    pass[y * w + x] = sum / (radius * 2 + 1);
                }
            for (let y = 0; y < h; y++)
                for (let x = 0; x < w; x++) {
                    let sum = 0;
                    for (let k = -radius; k <= radius; k++)
                        sum +=
                            pass[Math.max(0, Math.min(h - 1, y + k)) * w + x];
                    out[y * w + x] = sum / (radius * 2 + 1);
                }
            return out;
        };
        const radius = Math.max(3, Math.round(w * 0.045));
        // Blurring then thresholding closes the gaps between strokes into one silhouette.
        let solid = blur(differs, radius).map((v) => (v > 62 ? 1 : 0));
        solid = blur(solid, Math.max(2, Math.round(radius * 0.6)));
        for (let i = 0; i < w * h; i++) {
            const alpha = Math.max(0, Math.min(1, (solid[i] - 0.3) / 0.4));
            d[i * 4 + 3] = Math.round(d[i * 4 + 3] * alpha);
        }
        g.putImageData(image, 0, 0);
    }

    /**
     * On the terrace the ground is known: orange boards, yellow wall. What
     * is neither (dark outlines, pale table tops, the waiter's apron) is the
     * people and furniture; closing the gaps fills the chairs in.
     */
    function matteOnTerrace(g, w, h) {
        const image = g.getImageData(0, 0, w, h);
        const d = image.data;
        const thing = new Float32Array(w * h);
        for (let i = 0; i < w * h; i++) {
            const r = d[i * 4];
            const gr = d[i * 4 + 1];
            const b = d[i * 4 + 2];
            const light = 0.3 * r + 0.59 * gr + 0.11 * b;
            thing[i] =
                light < 112 ||
                Math.min(r, gr, b) > 135 ||
                (b > r * 0.8 && light > 110)
                    ? 1
                    : 0;
        }
        const blur = (source, radius) => {
            const pass = new Float32Array(w * h);
            const out = new Float32Array(w * h);
            for (let y = 0; y < h; y++)
                for (let x = 0; x < w; x++) {
                    let sum = 0;
                    for (let k = -radius; k <= radius; k++)
                        sum +=
                            source[y * w + Math.max(0, Math.min(w - 1, x + k))];
                    pass[y * w + x] = sum / (radius * 2 + 1);
                }
            for (let y = 0; y < h; y++)
                for (let x = 0; x < w; x++) {
                    let sum = 0;
                    for (let k = -radius; k <= radius; k++)
                        sum +=
                            pass[Math.max(0, Math.min(h - 1, y + k)) * w + x];
                    out[y * w + x] = sum / (radius * 2 + 1);
                }
            return out;
        };
        const radius = Math.max(4, Math.round(w * 0.04));
        let solid = blur(thing, radius).map((v) => (v > 0.2 ? 1 : 0));
        solid = blur(solid, Math.max(2, Math.round(radius * 0.5)));
        for (let i = 0; i < w * h; i++) {
            const alpha = Math.max(0, Math.min(1, (solid[i] - 0.35) / 0.3));
            d[i * 4 + 3] = Math.round(d[i * 4 + 3] * alpha);
        }
        g.putImageData(image, 0, 0);
    }

    /**
     * Fill the holes `cover` marks in `target` (both CW × CH). The canvas
     * around the holes is split into the surfaces that run behind them
     * (SURFACES: wall, terrace boards, the terrace's front edge, cobbles).
     * For each, the colour is filled inwards from that surface only
     * (push-pull), and carries that surface's strokes, quilted at the
     * canvas's own scale. The front edge, which runs straight across the
     * view, is continued by copying along it.
     */
    function inpaint(target, cover) {
        const tg = target.getContext("2d", { willReadFrequently: true });
        const holeCanvas = new OffscreenCanvas(CW, CH);
        const hg2 = holeCanvas.getContext("2d", { willReadFrequently: true });
        // A little wider than the cut-outs: their dark outlines go too.
        hg2.filter = "blur(4px)";
        hg2.drawImage(cover, 0, 0);
        hg2.drawImage(cover, 0, 0);
        const coverAlpha = hg2.getImageData(0, 0, CW, CH).data;
        let bx0 = CW,
            by0 = CH,
            bx1 = 0,
            by1 = 0;
        for (let y = 0; y < CH; y++)
            for (let x = 0; x < CW; x++)
                if (coverAlpha[(y * CW + x) * 4 + 3] > 8) {
                    bx0 = Math.min(bx0, x);
                    bx1 = Math.max(bx1, x);
                    by0 = Math.min(by0, y);
                    by1 = Math.max(by1, y);
                }
        const MARGIN = 160;
        bx0 = Math.max(0, bx0 - MARGIN);
        by0 = Math.max(0, by0 - MARGIN);
        bx1 = Math.min(CW - 1, bx1 + MARGIN);
        by1 = Math.min(CH - 1, by1 + MARGIN);
        const w = bx1 - bx0 + 1;
        const h = by1 - by0 + 1;
        const region = tg.getImageData(bx0, by0, w, h);
        const d = region.data;
        const original = new Uint8ClampedArray(d);
        const hole = new Float32Array(w * h);
        for (let y = 0; y < h; y++)
            for (let x = 0; x < w; x++)
                hole[y * w + x] = Math.min(
                    1,
                    Math.max(
                        0,
                        (coverAlpha[((y + by0) * CW + x + bx0) * 4 + 3] / 255 -
                            0.03) /
                            0.2
                    )
                );

        /** A polygon (percent of the frame) as a soft mask over the region. */
        const polygonMask = (points) => {
            const c = new OffscreenCanvas(w, h);
            const g = c.getContext("2d", { willReadFrequently: true });
            g.filter = "blur(2px)";
            g.fillStyle = "#fff";
            g.beginPath();
            points.forEach(([px, py], i) =>
                g[i ? "lineTo" : "moveTo"](
                    (px / 100) * CW - bx0,
                    (py / 100) * CH - by0
                )
            );
            g.closePath();
            g.fill();
            const data = g.getImageData(0, 0, w, h).data;
            const out = new Float32Array(w * h);
            for (let i = 0; i < w * h; i++) out[i] = data[i * 4 + 3] / 255;
            return out;
        };

        /** Push-pull: average known paint down a pyramid, then fill upwards. */
        const pushPull = (known) => {
            const levels = [];
            let lw = w,
                lh = h;
            const colour = new Float32Array(w * h * 3);
            const weight = new Float32Array(w * h);
            for (let i = 0; i < w * h; i++) {
                weight[i] = known[i];
                for (let c = 0; c < 3; c++)
                    colour[i * 3 + c] = original[i * 4 + c] * known[i];
            }
            levels.push({ w: lw, h: lh, colour, weight });
            while (lw > 1 || lh > 1) {
                const nw = Math.max(1, Math.ceil(lw / 2));
                const nh = Math.max(1, Math.ceil(lh / 2));
                const prev = levels[levels.length - 1];
                const nc = new Float32Array(nw * nh * 3);
                const nk = new Float32Array(nw * nh);
                for (let y = 0; y < lh; y++)
                    for (let x = 0; x < lw; x++) {
                        const i = y * lw + x;
                        const j = (y >> 1) * nw + (x >> 1);
                        nk[j] += prev.weight[i];
                        for (let c = 0; c < 3; c++)
                            nc[j * 3 + c] += prev.colour[i * 3 + c];
                    }
                levels.push({ w: nw, h: nh, colour: nc, weight: nk });
                lw = nw;
                lh = nh;
            }
            for (let l = levels.length - 2; l >= 0; l--) {
                const fine = levels[l];
                const coarse = levels[l + 1];
                for (let y = 0; y < fine.h; y++)
                    for (let x = 0; x < fine.w; x++) {
                        const i = y * fine.w + x;
                        const k = Math.min(1, fine.weight[i]);
                        const fx = Math.min(
                            coarse.w - 1,
                            Math.max(0, (x - 0.5) / 2)
                        );
                        const fy = Math.min(
                            coarse.h - 1,
                            Math.max(0, (y - 0.5) / 2)
                        );
                        const x0 = Math.floor(fx),
                            y0 = Math.floor(fy);
                        const x1 = Math.min(coarse.w - 1, x0 + 1),
                            y1 = Math.min(coarse.h - 1, y0 + 1);
                        const ax = fx - x0,
                            ay = fy - y0;
                        const own = fine.weight[i];
                        for (let c = 0; c < 3; c++) {
                            const v = (j) =>
                                coarse.colour[j * 3 + c] /
                                Math.max(1e-6, coarse.weight[j]);
                            const up =
                                (v(y0 * coarse.w + x0) * (1 - ax) +
                                    v(y0 * coarse.w + x1) * ax) *
                                    (1 - ay) +
                                (v(y1 * coarse.w + x0) * (1 - ax) +
                                    v(y1 * coarse.w + x1) * ax) *
                                    ay;
                            const mine =
                                own > 0 ? fine.colour[i * 3 + c] / own : 0;
                            fine.colour[i * 3 + c] = mine * k + up * (1 - k);
                        }
                        fine.weight[i] = 1;
                    }
            }
            return levels[0].colour;
        };

        /** A surface's strokes at the canvas's own scale: a quilt minus its local mean. */
        const strokes = (rect, size, block) => {
            const x = Math.round((rect[0] / 100) * CW);
            const y = Math.round((rect[1] / 100) * CH);
            const sw = Math.round(((rect[2] - rect[0]) / 100) * CW);
            const sh = Math.round(((rect[3] - rect[1]) / 100) * CH);
            const source = tg.getImageData(x, y, sw, sh).data;
            const side = Math.min(block, sw - 2, sh - 2);
            const band = Math.round(side / 3);
            const pixels = wrap(
                quilt(source, sw, sh, size + band, side),
                size + band,
                size,
                band
            );
            const c = new OffscreenCanvas(size, size);
            c.getContext("2d").putImageData(
                new ImageData(pixels, size, size),
                0,
                0
            );
            const b = new OffscreenCanvas(size, size);
            const bg = b.getContext("2d", { willReadFrequently: true });
            bg.filter = "blur(22px)";
            for (const ox of [-size, 0, size])
                for (const oy of [-size, 0, size]) bg.drawImage(c, ox, oy);
            const mean = bg.getImageData(0, 0, size, size).data;
            const out = new Float32Array(size * size * 3);
            for (let i = 0; i < size * size; i++)
                for (let k = 0; k < 3; k++)
                    out[i * 3 + k] = pixels[i * 4 + k] - mean[i * 4 + k];
            return (px, py) => {
                const j = ((py % size) * size + (px % size)) * 3;
                return [out[j], out[j + 1], out[j + 2]];
            };
        };

        // Where the floor meets the café wall, and the terrace's front edge.
        const FOOT = [
            [12.5, 77.6],
            [22, 69],
            [30, 63.2],
            [38, 59.6],
            [50, 57.4],
        ];
        const EDGE = [77.6, 80.6];
        const surfaces = [
            {
                name: "wall",
                area: [
                    [0, 30],
                    [52, 30],
                    [52, 57.4],
                    ...FOOT.slice().reverse(),
                    [0, 77.6],
                ],
                detail: strokes([17.6, 59, 23, 71.5], 512, 120),
            },
            {
                name: "boards",
                area: [
                    ...FOOT,
                    [52.5, 61],
                    [55.5, 70],
                    [58, EDGE[0]],
                    [12.5, EDGE[0]],
                ],
                detail: strokes([15, 73.5, 22, 77.4], 512, 60),
                gain: 0.8,
            },
            {
                name: "street",
                area: [
                    [52, 30],
                    [100, 30],
                    [100, 100],
                    [0, 100],
                    [0, EDGE[1]],
                    [59.5, EDGE[1]],
                    [58, EDGE[0]],
                    [55.5, 70],
                    [52.5, 61],
                    [50, 57.4],
                ],
                detail: strokes([79.5, 62, 98.5, 78], 768, 160),
                near: strokes([60, 80, 98, 90], 768, 180),
            },
        ];
        const edge = polygonMask([
            [12.5, EDGE[0]],
            [58, EDGE[0]],
            [59.5, EDGE[1]],
            [12.5, EDGE[1]],
        ]);
        const fills = surfaces.map((surface) => {
            const mask = polygonMask(surface.area);
            const known = new Float32Array(w * h);
            for (let i = 0; i < w * h; i++)
                known[i] = hole[i] > 0.02 ? 0 : mask[i] > 0.5 ? 1 : 0;
            return { ...surface, mask, low: pushPull(known) };
        });
        // The front edge: copied along from the clean stretch at its left.
        const edgeX0 = Math.round((15 / 100) * CW) - bx0;
        const edgeX1 = Math.round((19.2 / 100) * CW) - bx0;
        const nearRow = (EDGE[1] / 100) * CH - by0;
        for (let y = 0; y < h; y++)
            for (let x = 0; x < w; x++) {
                const i = y * w + x;
                const a = hole[i];
                if (a <= 0.001) continue;
                const colour = [0, 0, 0];
                let total = 0;
                for (const fill of fills) {
                    const m = fill.mask[i] * (1 - edge[i]);
                    if (m <= 0.001) continue;
                    let detail = fill.detail(x + bx0, y + by0);
                    if (fill.near) {
                        // Cobbles grow larger towards the easel.
                        const t = Math.min(
                            1,
                            Math.max(0, (y - nearRow + 60) / 140)
                        );
                        const n = fill.near(x + bx0, y + by0);
                        detail = detail.map((v, c) => v * (1 - t) + n[c] * t);
                    }
                    // Strokes scale with the light: faint in the dark, full where lit.
                    const lum =
                        0.3 * fill.low[i * 3] +
                        0.59 * fill.low[i * 3 + 1] +
                        0.11 * fill.low[i * 3 + 2];
                    const gain =
                        (fill.gain ?? 1.15) *
                        Math.min(1.2, Math.max(0.2, lum / 140));
                    for (let c = 0; c < 3; c++)
                        colour[c] +=
                            (fill.low[i * 3 + c] + detail[c] * gain) * m;
                    total += m;
                }
                if (edge[i] > 0.001) {
                    const span = edgeX1 - edgeX0;
                    const sx = edgeX0 + ((((x - edgeX0) % span) + span) % span);
                    const j = (y * w + sx) * 4;
                    for (let c = 0; c < 3; c++)
                        colour[c] += original[j + c] * edge[i];
                    total += edge[i];
                }
                if (total <= 0) continue;
                for (let c = 0; c < 3; c++)
                    d[i * 4 + c] =
                        original[i * 4 + c] * (1 - a) + (colour[c] / total) * a;
            }
        tg.putImageData(region, bx0, by0);
    }

    // ---- the cut-outs, packed on shelves ----
    const AW = 2048;
    const placed = [];
    let shelfX = 0;
    let shelfY = 0;
    let shelfH = 0;
    const PAD = 6;
    const boxes = cards.map((card) => {
        const xs = card.poly.map((point) => point[0]);
        const ys = card.poly.map((point) => point[1]);
        return {
            card,
            x0: Math.min(...xs),
            y0: Math.min(...ys),
            x1: Math.max(...xs),
            y1: Math.max(...ys),
        };
    });
    boxes.sort((a, b) => b.y1 - b.y0 - (a.y1 - a.y0));
    for (const box of boxes) {
        const w = Math.round(((box.x1 - box.x0) / 100) * CW);
        const h = Math.round(((box.y1 - box.y0) / 100) * CH);
        if (shelfX + w + PAD > AW) {
            shelfX = 0;
            shelfY += shelfH + PAD;
            shelfH = 0;
        }
        placed.push({ ...box, w, h, ax: shelfX, ay: shelfY });
        shelfX += w + PAD;
        shelfH = Math.max(shelfH, h);
    }
    const AH = 2 ** Math.ceil(Math.log2(shelfY + shelfH));
    const atlas = new OffscreenCanvas(AW, AH);
    const ag = atlas.getContext("2d");
    const coverage = new OffscreenCanvas(CW, CH);
    const covered = coverage.getContext("2d");
    for (const item of placed) {
        const piece = new OffscreenCanvas(item.w, item.h);
        const pg = piece.getContext("2d");
        // The outline, feathered, is the alpha; the canvas fills it.
        pg.filter = "blur(2.5px)";
        pg.beginPath();
        item.card.poly.forEach(([x, y], i) =>
            pg[i ? "lineTo" : "moveTo"](
                ((x - item.x0) / 100) * CW,
                ((y - item.y0) / 100) * CH
            )
        );
        pg.closePath();
        pg.fill();
        pg.lineWidth = 8;
        pg.lineJoin = "round";
        pg.stroke();
        pg.filter = "none";
        pg.globalCompositeOperation = "source-in";
        pg.drawImage(
            canvas,
            (item.x0 / 100) * CW,
            (item.y0 / 100) * CH,
            item.w,
            item.h,
            0,
            0,
            item.w,
            item.h
        );
        // Furniture keeps its hand-drawn outline; people are lifted off their ground.
        if (item.card.kind === "figure") matte(pg, item.w, item.h);
        else if (item.card.kind === "patrons")
            matteOnTerrace(pg, item.w, item.h);
        ag.drawImage(piece, item.ax, item.ay);
        // What this cut-out covers on the canvas (alpha only matters).
        covered.drawImage(piece, (item.x0 / 100) * CW, (item.y0 / 100) * CH);
    }
    window.images.cards = atlas;

    // ---- take the people and furniture out of the canvas ----
    // They are real 3D in the world, so the canvas must not paint them on
    // the floor and walls behind. What was behind them is grown back: the
    // colours around each hole, filled inwards (push-pull), carrying the
    // strokes of the surface that is there (boards, wall or cobbles) at the
    // canvas's own stroke size.
    // The holes are the cut-outs' whole outlines (not their mattes, which
    // keep a little ground), and the legs of a table that no cut-out reaches.
    const holes = new OffscreenCanvas(CW, CH);
    {
        const g = holes.getContext("2d");
        g.fillStyle = "#fff";
        g.lineJoin = "round";
        g.lineWidth = 10;
        g.strokeStyle = "#fff";
        for (const poly of [
            ...cards.map((card) => card.poly),
            ...LOOSE_FURNITURE,
        ]) {
            g.beginPath();
            poly.forEach(([x, y], i) =>
                g[i ? "lineTo" : "moveTo"]((x / 100) * CW, (y / 100) * CH)
            );
            g.closePath();
            g.fill();
            g.stroke();
        }
    }
    inpaint(canvas, holes);

    // ---- masks ----
    // Red: where the canvas may be projected (now everywhere).
    const MW = 1280;
    const MH = Math.round((MW * 1000) / 794);
    const heavenCanvas = new OffscreenCanvas(MW, MH);
    const hg = heavenCanvas.getContext("2d", { willReadFrequently: true });
    hg.fillStyle = "#000";
    hg.fillRect(0, 0, MW, MH);
    hg.filter = "blur(6px)";
    hg.fillStyle = "#fff";
    hg.beginPath();
    sky.forEach(([x, y], i) =>
        hg[i ? "lineTo" : "moveTo"]((x / 100) * MW, (y / 100) * MH)
    );
    hg.closePath();
    hg.fill();
    const heaven = hg.getImageData(0, 0, MW, MH).data;
    const masks = new OffscreenCanvas(MW, MH);
    const mg = masks.getContext("2d");
    const image = mg.createImageData(MW, MH);
    for (let i = 0; i < MW * MH; i++) {
        // Nothing is held back any more: the canvas has had its people and
        // furniture taken out (inpaint), so it may land everywhere.
        image.data[i * 4] = 255;
        // Green: all of the painted sky, to its roofline. Blue: only its
        // heart, clear of the roofs.
        image.data[i * 4 + 1] = heaven[i * 4];
        image.data[i * 4 + 2] = Math.max(
            0,
            Math.min(255, (heaven[i * 4] - 150) * 2.6)
        );
        image.data[i * 4 + 3] = 255;
    }
    mg.putImageData(image, 0, 0);
    window.images.masks = masks;
    console.log(`cards atlas ${AW}x${AH}`);
    return placed.map((item) => ({
        name: item.card.name,
        kind: item.card.kind,
        on: item.card.on,
        // In the canvas, as fractions: the box and the foot.
        box: [item.x0 / 100, item.y0 / 100, item.x1 / 100, item.y1 / 100],
        foot: [item.card.foot[0] / 100, item.card.foot[1] / 100],
        // In the atlas, as fractions: x, y, width, height.
        atlas: [item.ax / AW, item.ay / AH, item.w / AW, item.h / AH],
    }));
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
