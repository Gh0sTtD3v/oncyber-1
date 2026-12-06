/**
 * Compares two folders of shots view by view.
 *
 *   node shots/compare.ts <before dir> <after dir> [<sheet.jpg>]
 *
 * Prints, per view, the mean difference per channel (0 to 255) and the share
 * of pixels that differ by more than 12, and can write a sheet: before,
 * after, and the difference made eight times brighter.
 */
import { readdirSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const [before, after, sheet] = process.argv.slice(2);
const names = readdirSync(before)
    .filter((name) => name.endsWith(".png"))
    .sort();
const rows: Buffer[] = [];
let width = 0;
let height = 0;
for (const name of names) {
    const a = await sharp(path.join(before, name))
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
    const b = await sharp(path.join(after, name))
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
    width = a.info.width;
    height = a.info.height;
    const diff = Buffer.alloc(a.data.length);
    let sum = 0;
    let over = 0;
    for (let i = 0; i < a.data.length; i += 3) {
        let worst = 0;
        for (let c = 0; c < 3; c++) {
            const d = Math.abs(a.data[i + c] - b.data[i + c]);
            sum += d;
            worst = Math.max(worst, d);
            diff[i + c] = Math.min(255, d * 8);
        }
        if (worst > 12) over += 1;
    }
    const pixels = a.data.length / 3;
    console.log(
        `${name.padEnd(14)} mean ${(sum / a.data.length).toFixed(
            3
        )}  over 12: ${((over / pixels) * 100).toFixed(2)}%`
    );
    if (sheet) {
        // Before, after and difference, side by side.
        const row = Buffer.alloc(width * 3 * height * 3);
        const line = width * 3;
        for (let y = 0; y < height; y++) {
            a.data.copy(row, y * line * 3, y * line, (y + 1) * line);
            b.data.copy(row, y * line * 3 + line, y * line, (y + 1) * line);
            diff.copy(row, y * line * 3 + line * 2, y * line, (y + 1) * line);
        }
        rows.push(row);
    }
}
if (sheet && rows.length) {
    await sharp(Buffer.concat(rows), {
        raw: { width: width * 3, height: height * rows.length, channels: 3 },
    })
        .resize({ width: 1800 })
        .jpeg({ quality: 88 })
        .toFile(sheet);
}
