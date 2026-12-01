import type * as THREE from "three/webgpu";
import type { ClothStripes } from "./outfitFiles";

/**
 * An outfit as paint on the body it covers, for wearers drawn small (see
 * `FigureCastOptions.paintUnder` in cast.ts).
 *
 * An outfit is a mesh of its own, over skin that is left out. Drawn very
 * small, its folds and its hang are a pixel or two of difference, and it
 * can be drawn as the body's own surface in the cloth's colours: no mesh
 * of its own, no draw, and every body of a size one draw whatever each
 * wears. Paint says, for each of the body's vertices, whether the outfit
 * covers it and in what colour: the colour of the cloth nearest it on
 * the resting figure, and of what lies about as near.
 *
 * It is another look, not a coarser one: paint hangs nowhere and stands
 * off nothing. A wide sleeve is as narrow as the arm in it.
 */

/** What an outfit's paint is worked out from. */
export interface PaintedCloth {
    /**
     * The outfit's mesh, at rest on the figure: each vertex's place, its
     * colour (`color`: red, green and blue as light, and what kind of
     * cloth it is, as `createClothMaterial` reads it) and, if it has a
     * picture, where on it (`uv`).
     */
    geometry: THREE.BufferGeometry;
    /** The body's triangles it covers, as [first, count] runs. */
    hides: readonly number[];
    /** Its stripes, where its cloth is striped. */
    stripes?: ClothStripes;
    /**
     * The colour of its picture at a place on it, as light, where it has
     * one that colours it: left out, its vertices' colours are all.
     */
    picture?(u: number, v: number): readonly [number, number, number];
}

/** The body the paint goes on: the figure's own, at rest. */
export interface PaintedBody {
    /** Each vertex's place, three numbers a vertex. */
    positions: ArrayLike<number>;
    /** Its triangles, as the figure numbers them: what `hides` counts. */
    index: ArrayLike<number>;
    /**
     * The bone that carries each vertex most, if known. What an outfit
     * hides is only the skin that lies right under its cloth: under a
     * wide leg there is skin it does not hide, which the cloth itself
     * keeps from view. Paint keeps nothing from view, so where an outfit
     * covers most of what a bone carries it is taken to cover all of it.
     */
    carriers?: ArrayLike<number>;
}

/** Light as a picture keeps it, 0 to 255. */
const stored = (light: number) => {
    const c = Math.min(1, Math.max(0, light));
    return Math.round(
        255 *
            (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)
    );
};
/** A hex colour's red, green and blue as light. */
const lightOf = (hex: string) => {
    const value = parseInt(hex.replace("#", ""), 16);
    return [16, 8, 0].map((shift) => {
        const c = ((value >> shift) & 255) / 255;
        return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
};

/** How wide a cell of the grid the cloth's vertices are sorted into is. */
const CELL = 0.04;
/**
 * How much further than the nearest cloth a vertex takes its colour
 * from: the mean of all the cloth that near.
 */
const SPREAD = 0.025;
/** The share of what a bone carries that, covered, covers the rest. */
const MOSTLY = 0.6;

/**
 * An outfit's paint: for each of the body's vertices, in the figure's
 * own order, four numbers 0 to 255. The first three are the cloth's
 * colour there as a picture keeps one; the fourth is 255 where the
 * outfit covers the vertex (it is a corner of a triangle the outfit
 * hides) and 0 where the skin shows.
 */
export function paintOf(cloth: PaintedCloth, body: PaintedBody) {
    const count = body.positions.length / 3;
    const paint = new Uint8Array(count * 4);
    const covered = new Uint8Array(count);
    const triangles = body.index.length / 3;
    for (let i = 0; i + 1 < cloth.hides.length; i += 2) {
        const end = Math.min(triangles, cloth.hides[i] + cloth.hides[i + 1]);
        for (let t = cloth.hides[i]; t < end; t++)
            for (let k = 0; k < 3; k++) covered[body.index[t * 3 + k]] = 1;
    }
    if (body.carriers) {
        const carried = new Map<number, [covered: number, all: number]>();
        for (let v = 0; v < count; v++) {
            const tally = carried.get(body.carriers[v]) ?? [0, 0];
            tally[0] += covered[v];
            tally[1]++;
            carried.set(body.carriers[v], tally);
        }
        for (let v = 0; v < count; v++) {
            const [some, all] = carried.get(body.carriers[v]);
            if (some >= all * MOSTLY) covered[v] = 1;
        }
    }
    const place = cloth.geometry.getAttribute("position");
    const colour = cloth.geometry.getAttribute("color");
    const sheet = cloth.picture ? cloth.geometry.getAttribute("uv") : null;
    if (!place || !place.count) return paint;

    // The cloth's vertices, sorted into a grid: the nearest to a point
    // is found among the cells round it.
    const cells = new Map<number, number[]>();
    const cellOf = (x: number, y: number, z: number) =>
        (Math.floor(x / CELL) + 512) * 1048576 +
        (Math.floor(y / CELL) + 512) * 1024 +
        (Math.floor(z / CELL) + 512);
    for (let v = 0; v < place.count; v++) {
        const key = cellOf(place.getX(v), place.getY(v), place.getZ(v));
        const held = cells.get(key);
        if (held) held.push(v);
        else cells.set(key, [v]);
    }
    /** The cloth's vertices within `reach` of a point, into `found`. */
    const found: number[] = [];
    const within = (x: number, y: number, z: number, reach: number) => {
        found.length = 0;
        const rings = Math.ceil(reach / CELL);
        for (let dx = -rings; dx <= rings; dx++)
            for (let dy = -rings; dy <= rings; dy++)
                for (let dz = -rings; dz <= rings; dz++) {
                    const held = cells.get(
                        cellOf(x + dx * CELL, y + dy * CELL, z + dz * CELL)
                    );
                    if (!held) continue;
                    for (const v of held)
                        if (
                            (place.getX(v) - x) ** 2 +
                                (place.getY(v) - y) ** 2 +
                                (place.getZ(v) - z) ** 2 <=
                            reach * reach
                        )
                            found.push(v);
                }
    };
    /** How far the nearest of the cloth's vertices is from a point. */
    const nearest = (x: number, y: number, z: number) => {
        let least = Infinity;
        // Wider rings of cells until one has been found that nothing in
        // the next ring could beat.
        for (let ring = 0; ring < 64; ring++) {
            if (least <= ((ring - 1) * CELL) ** 2) break;
            for (let dx = -ring; dx <= ring; dx++)
                for (let dy = -ring; dy <= ring; dy++)
                    for (let dz = -ring; dz <= ring; dz++) {
                        if (
                            Math.max(
                                Math.abs(dx),
                                Math.abs(dy),
                                Math.abs(dz)
                            ) !== ring
                        )
                            continue;
                        const held = cells.get(
                            cellOf(x + dx * CELL, y + dy * CELL, z + dz * CELL)
                        );
                        if (!held) continue;
                        for (const v of held)
                            least = Math.min(
                                least,
                                (place.getX(v) - x) ** 2 +
                                    (place.getY(v) - y) ** 2 +
                                    (place.getZ(v) - z) ** 2
                            );
                    }
        }
        return Math.sqrt(least);
    };
    const stripe = cloth.stripes ? lightOf(cloth.stripes.colour) : null;
    const light = [0, 0, 0];
    for (let v = 0; v < count; v++) {
        if (!covered[v]) continue;
        const [x, y, z] = [
            body.positions[v * 3],
            body.positions[v * 3 + 1],
            body.positions[v * 3 + 2],
        ];
        // The cloth nearest it, and what lies about as near: one colour
        // for a patch of cloth, not a speck of its pattern.
        within(x, y, z, nearest(x, y, z) + SPREAD);
        if (!found.length) continue;
        light[0] = light[1] = light[2] = 0;
        for (const from of found) {
            let [r, g, b] = colour
                ? [colour.getX(from), colour.getY(from), colour.getZ(from)]
                : [1, 1, 1];
            if (sheet && cloth.picture) {
                const painted = cloth.picture(
                    sheet.getX(from),
                    sheet.getY(from)
                );
                r *= painted[0];
                g *= painted[1];
                b *= painted[2];
            }
            // Striped cloth, too small to tell stripe from gap: their mean.
            const kind = colour && colour.itemSize > 3 ? colour.getW(from) : 1;
            if (stripe && kind < 0.575) {
                const share = cloth.stripes.width;
                r += (stripe[0] - r) * share;
                g += (stripe[1] - g) * share;
                b += (stripe[2] - b) * share;
            }
            light[0] += r;
            light[1] += g;
            light[2] += b;
        }
        paint.set(
            light.map((sum) => stored(sum / found.length)),
            v * 4
        );
        paint[v * 4 + 3] = 255;
    }
    return paint;
}

/**
 * What reads a picture's colour at a place on it, as light: the picture
 * drawn small (64 pixels a side is plenty for the colour of a garment
 * seen from far off). Nothing where a page cannot read pictures back.
 */
export function pictureReader(
    map: THREE.Texture | undefined
): PaintedCloth["picture"] | undefined {
    const image = map?.image as
        | (CanvasImageSource & { width: number; height: number })
        | undefined;
    if (!image || !image.width || typeof document === "undefined")
        return undefined;
    const SIZE = 64;
    let pixels: Uint8ClampedArray;
    try {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = SIZE;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) return undefined;
        context.drawImage(image, 0, 0, SIZE, SIZE);
        pixels = context.getImageData(0, 0, SIZE, SIZE).data;
    } catch {
        return undefined;
    }
    const light = (value: number) => {
        const c = value / 255;
        return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    const flipped = !!map.flipY;
    return (u, v) => {
        const wrap = (t: number) => t - Math.floor(t);
        const x = Math.min(SIZE - 1, Math.floor(wrap(u) * SIZE));
        const row = Math.min(SIZE - 1, Math.floor(wrap(v) * SIZE));
        const at = ((flipped ? SIZE - 1 - row : row) * SIZE + x) * 4;
        return [
            light(pixels[at]),
            light(pixels[at + 1]),
            light(pixels[at + 2]),
        ];
    };
}
