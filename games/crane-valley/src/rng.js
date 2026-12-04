// A small seeded random source, so a seed always builds the same track,
// city and cars on every machine.

/** A number from any string, for seeds. */
export function seedOf(text) {
    let h = 2166136261 >>> 0;
    for (const ch of String(text)) {
        h ^= ch.charCodeAt(0);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
}

/** mulberry32: a fast 32-bit generator with a good spread. */
export function createRandom(seed = 1) {
    let a = (typeof seed === "string" ? seedOf(seed) : seed) >>> 0;
    const next = () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return {
        next,
        /** A number in [min, max). */
        range: (min, max) => min + (max - min) * next(),
        /** A whole number in [min, max]. */
        int: (min, max) => Math.floor(min + (max - min + 1) * next()),
        pick: (list) => list[Math.floor(next() * list.length)],
        chance: (p) => next() < p,
        /** A child source, so adding draws in one place doesn't shift another. */
        fork: (salt) =>
            createRandom((seedOf(String(salt)) ^ (next() * 4294967296)) >>> 0),
    };
}
