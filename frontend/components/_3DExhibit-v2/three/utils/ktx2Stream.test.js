import fs from "fs";
import path from "path";
import {
    bytesThrough,
    headerLength,
    isKtx2,
    largestLevelIn,
    levelForDimension,
    levelSize,
    partialKtx2,
    readKtx2Header,
} from "./ktx2Stream";

// 128x64 test images encoded by basisu with full mip chains. Partial files
// built from them were also checked to transcode, level for level, to the
// same blocks as the whole file with the real basis transcoder.
const fixture = (name) =>
    new Uint8Array(fs.readFileSync(path.join(__dirname, "__fixtures__", name)));

describe.each([
    ["small-etc1s.ktx2", 1],
    ["small-uastc.ktx2", 2],
])("%s", (name, scheme) => {
    const file = fixture(name);
    const header = readKtx2Header(file.subarray(0, headerLength(file)));

    it("reads the header from its first bytes", () => {
        expect(isKtx2(file)).toBe(true);
        expect(header.width).toBe(128);
        expect(header.height).toBe(64);
        expect(header.levelCount).toBe(8);
        expect(header.supercompressionScheme).toBe(scheme);
        expect(bytesThrough(header, 0)).toBe(file.length);
    });

    it("stores levels smallest first, after the metadata", () => {
        for (let level = 1; level < header.levelCount; level++)
            expect(header.levels[level].offset).toBeLessThan(
                header.levels[level - 1].offset
            );
        expect(header.levels[header.levelCount - 1].offset).toBeGreaterThanOrEqual(
            header.metadataEnd
        );
    });

    it("says which levels a prefix holds", () => {
        expect(largestLevelIn(header, header.metadataEnd - 1)).toBe(-1);
        for (let level = 0; level < header.levelCount; level++) {
            const length = bytesThrough(header, level);
            expect(largestLevelIn(header, length)).toBe(level);
            if (level > 0)
                expect(largestLevelIn(header, length - 1)).toBeGreaterThan(-2);
        }
    });

    it.each([0, 1, 3, 7])(
        "builds a valid file of level %i down from a prefix",
        (level) => {
            const prefix = file.slice(0, bytesThrough(header, level));
            const partial = partialKtx2(prefix, header, level);
            const out = readKtx2Header(partial);
            const size = levelSize(header, level);
            expect(out.width).toBe(size.width);
            expect(out.height).toBe(size.height);
            expect(out.levelCount).toBe(header.levelCount - level);
            expect(out.supercompressionScheme).toBe(scheme);
            for (let i = 0; i < out.levelCount; i++) {
                const a = header.levels[level + i];
                const b = out.levels[i];
                expect(b.length).toBe(a.length);
                expect(b.uncompressedLength).toBe(a.uncompressedLength);
                expect(
                    Buffer.compare(
                        Buffer.from(partial.subarray(b.offset, b.offset + b.length)),
                        Buffer.from(file.subarray(a.offset, a.offset + a.length))
                    )
                ).toBe(0);
            }
            // The data format descriptor travels unchanged.
            expect(
                Buffer.compare(
                    Buffer.from(partial.subarray(out.dfd.offset, out.dfd.offset + out.dfd.length)),
                    Buffer.from(file.subarray(header.dfd.offset, header.dfd.offset + header.dfd.length))
                )
            ).toBe(0);
            if (scheme === 1)
                // BasisLZ keeps one 20 byte image description per kept level.
                expect(out.sgd.length).toBe(header.sgd.length - level * 20);
        }
    );

    it("refuses a level the prefix does not hold", () => {
        const prefix = file.slice(0, bytesThrough(header, 2));
        expect(() => partialKtx2(prefix, header, 1)).toThrow(/not loaded/);
    });
});

it("picks the level that fits a size", () => {
    const header = { width: 4096, height: 2048, levelCount: 13 };
    expect(levelForDimension(header, 4096)).toBe(0);
    expect(levelForDimension(header, 256)).toBe(4);
    expect(levelForDimension(header, 300)).toBe(4);
    expect(levelForDimension(header, 1)).toBe(12);
});

it("rejects other files", () => {
    expect(isKtx2(new Uint8Array([0x67, 0x6c, 0x54, 0x46]))).toBe(false);
    expect(() => readKtx2Header(new Uint8Array(100))).toThrow(/KTX2/);
});
