// Reading a source map (version 3): where a line and column of a bundle
// came from. Used where an error thrown in built code is said by the place
// in the author's own files: a live draft that failed (live-push.mjs) and
// a game that threw under the check (thrown.mjs). No dependencies.

const BASE64 =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** The numbers of one segment of a source map's `mappings`. */
function segmentValues(segment) {
    const values = [];
    let shift = 0;
    let value = 0;
    for (const letter of segment) {
        const digit = BASE64.indexOf(letter);
        if (digit < 0) return values;
        value += (digit & 31) << shift;
        if (digit & 32) {
            shift += 5;
            continue;
        }
        values.push(value & 1 ? -(value >>> 1) : value >>> 1);
        shift = 0;
        value = 0;
    }
    return values;
}

/**
 * Where `line`:`column` of a bundle came from, by its source map (version
 * 3): `{ source, line, column }`, lines and columns counted from 1 as a
 * browser's stack counts them, or null when the map has no source there.
 */
export function originalPlace(map, line, column) {
    const lines = String(map?.mappings ?? "").split(";");
    if (!(line >= 1 && line <= lines.length)) return null;
    // A source, its line and its column run on from segment to segment
    // across the whole map; the bundle's column starts again on each line.
    let source = 0;
    let sourceLine = 0;
    let sourceColumn = 0;
    let found = null;
    for (let at = 0; at < line; at++) {
        let bundleColumn = 0;
        for (const segment of lines[at].split(",")) {
            if (!segment) continue;
            const [moved, bySource, byLine, byColumn] = segmentValues(segment);
            bundleColumn += moved ?? 0;
            // One number: code that came from no source.
            if (bySource === undefined) {
                if (at === line - 1 && bundleColumn <= column - 1) found = null;
                continue;
            }
            source += bySource;
            sourceLine += byLine ?? 0;
            sourceColumn += byColumn ?? 0;
            if (at !== line - 1) continue;
            if (bundleColumn > column - 1) break;
            found = {
                source: map.sources?.[source] ?? null,
                line: sourceLine + 1,
                column: sourceColumn + 1,
            };
        }
    }
    return found?.source ? found : null;
}
