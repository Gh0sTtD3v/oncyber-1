/**
 * Packs the figure's file for the wire: the copy the app loads
 * (`figure_male.packed.vrm`).
 *
 * The figure's own file keeps everything as plain lists any reader can
 * take: it is what these tools and the tests read. The app wants it
 * small, so this copy
 *
 * - packs every list with meshopt's coders (EXT_meshopt_compression),
 *   which the loader's own decoder unpacks to the same numbers, so
 *   nothing that reads a figure reads this one differently;
 * - keeps what the expressions move in two lists, not two for each of
 *   them, which a file is shorter for saying.
 *
 * Every number comes out as it went in: a character made from the copy
 * is the character made from the file, bit for bit. Every expression is
 * kept (a style makes a face's resting shape out of them by name), and
 * nothing is reordered: vertices and triangles keep their numbers, and
 * each triangle its corners' order, which outfits, levels of detail and
 * hair go by.
 *
 * `--round` packs smaller, at a cost. It rounds places to a grid far
 * finer than anything drawn (a 65,536th of a metre; how far an
 * expression moves a vertex to half that) and drops the low bits of
 * normals. No vertex moves a hundredth of a millimetre, but a character
 * is no longer the same to the bit, hair grows a hair differently on it,
 * and about one pixel in seventy of a figure changes by a level or two
 * of colour. Not the app's copy unless that is wanted.
 *
 * The hair files (`hair/*.glb`) are packed the same way, where they
 * lie: `npm run hair` writes them packed, and `--hair` packs any that
 * are not yet, every number as it was.
 *
 *   npm run pack              write the copy
 *   npm run pack -- --round   write it rounded
 *   npm run pack -- --hair    pack the hair files that are not yet packed
 *   npm run pack -- --check   say whether the copy on disk is up to date,
 *                             and every hair file packed
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { MeshoptEncoder } from "meshoptimizer";
import { isPacked, pack } from "./packGlb.ts";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const MODELS = path.resolve(HERE, "../../frontend/public/models");
const FROM = path.join(MODELS, "figure_male.vrm");
const TO = path.join(MODELS, "figure_male.packed.vrm");
const HAIR = path.join(MODELS, "hair");

{
    await MeshoptEncoder.ready;
    const hair = readdirSync(HAIR)
        .filter((name) => name.endsWith(".glb"))
        .map((name) => path.join(HAIR, name));
    if (process.argv.includes("--hair")) {
        for (const file of hair) {
            const from = readFileSync(file);
            if (isPacked(from)) {
                console.log(`${path.basename(file)} is packed already`);
                continue;
            }
            const made = pack(from, false, false);
            writeFileSync(file, made);
            console.log(
                `${path.basename(file)} ${from.length} bytes -> ` +
                    `${made.length} bytes`
            );
        }
        process.exit(0);
    }
    const from = readFileSync(FROM);
    const made = pack(from, process.argv.includes("--round"));
    if (process.argv.includes("--check")) {
        let same = false;
        try {
            same = readFileSync(TO).equals(made);
        } catch {
            same = false;
        }
        console.log(
            same
                ? `${path.basename(TO)} is up to date`
                : `${path.basename(TO)} is not what ${path.basename(
                      FROM
                  )} packs to now: npm run pack`
        );
        const plain = hair.filter((file) => !isPacked(readFileSync(file)));
        for (const file of plain)
            console.log(
                `${path.basename(file)} is not packed: npm run pack -- --hair`
            );
        process.exit(same && !plain.length ? 0 : 1);
    }
    writeFileSync(TO, made);
    console.log(
        `${path.basename(FROM)} ${from.length} bytes -> ${path.basename(TO)} ${
            made.length
        } bytes`
    );
}
