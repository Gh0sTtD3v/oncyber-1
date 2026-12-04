// The shape of the land: one height function for the whole world, carved
// around the route. Pure numbers, so the flight, placement and tests read
// the same ground the mesh is built from.
//
// Near the route the valley floor sits `clear` metres under the flight path;
// further out the sides climb `wall` metres with ridged noise. A river runs
// down the floor, the lake fills the start, and the terraces zone steps its
// slopes into rice paddies.
import { createNoise } from "./noise.js";
import { WATER, clamp, smooth } from "./route.js";
import { createRandom } from "./rng.js";

const lerp = (a, b, t) => a + (b - a) * t;

export function createLand(route, field, seed = "crane-valley") {
    const random = createRandom(`${seed}:land`);
    const { n2, fbm, ridged } = createNoise(random.next);
    const cache = new Map();
    const atS = (s) => {
        const key = Math.round(s / 2) * 2;
        let r = cache.get(key);
        if (!r) cache.set(key, (r = route.at(key)));
        return r;
    };
    const q = {};
    /** The river's water level at `s`: under the floor, always falling downstream. */
    const riverDrop = 1.6;
    function floorAt(r) {
        // The valley floor under the flight path; the lake is a basin.
        return r.y - r.clear;
    }
    function riverHalf(r) {
        return lerp(5, 11, smooth(30, 150, r.half)) * r.river;
    }

    /** Height and what kind of ground it is, at x, z. */
    function sample(x, z, out = {}) {
        field.query(x, z, q);
        const r = atS(q.s);
        const d = q.d;
        // Far from the route the land forgets which part of the valley it
        // belongs to: one regional base instead of the route's floor.
        const away = smooth(380, 880, d);
        const floor = lerp(
            floorAt(r),
            110 + 90 * fbm(x * 0.0005 + 9, z * 0.0005, 2),
            away,
        );
        // Wobble the valley's edge so it never reads as a ruled line.
        const wob = fbm(x * 0.004, z * 0.004, 3) * r.half * 0.35;
        const half = Math.max(12, lerp(r.half, 200, away) + wob);
        const steep = lerp(r.steep, 0.5, away);
        const wall = lerp(r.wall, 220, away);
        const reach = lerp(520, 140, steep);
        const t = smooth(half, half + reach, d);
        const tt = Math.pow(t, lerp(1.7, 0.75, steep));
        const ridge = ridged(x * 0.0022 + 3.1, z * 0.0022 - 1.7, 5);
        const big = fbm(x * 0.0007, z * 0.0007, 3) * 0.5 + 0.5;
        const far = smooth(260, 900, d);
        let h =
            floor +
            wall * tt * (0.55 + 0.6 * ridge) +
            far * (160 + 380 * big * ridge) +
            fbm(x * 0.02, z * 0.02, 3) * (2 + 10 * t);
        // Gentle swells on the valley floor, flat right under the route.
        const centre = 1 - smooth(0, half * 0.6, d);
        h +=
            (1 - t) *
            (1 - centre * 0.85) *
            Math.max(-0.25, fbm(x * 0.008 + 7, z * 0.008, 3)) *
            6;
        // The lake: a basin whose shore follows the valley's wobbly edge.
        let lake = 0;
        if (r.lake > 0.01) {
            const shore = half * 0.82;
            const basin = 1 - smooth(shore - 60, shore, d);
            lake = basin * r.lake;
            h = lerp(h, WATER - 7 - 4 * basin, lake);
        }
        // The river: a channel down the valley floor.
        let river = 0;
        const rh = riverHalf(r);
        if (rh > 0.5) {
            // Meander: the channel swings across the floor.
            const swing = n2(q.s * 0.006, 2.5) * Math.min(half * 0.4, 30);
            const side = sideOf(x, z, r);
            const dr = Math.abs(side - swing);
            river = 1 - smooth(rh * 0.6, rh + 5, dr);
            const bed = floor - riverDrop - 2.2;
            h = lerp(h, Math.min(h, bed), river * (1 - t));
        }
        // Terraces: step the lower slopes into flat paddies.
        let terrace = 0;
        if (r.zone === "terraces" || r.zone === "village") {
            const band =
                smooth(half * 0.15, half * 0.45, d) *
                (1 - smooth(half + 90, half + 170, d));
            const amount = r.zone === "terraces" ? 1 : 0.55;
            if (band > 0.01 && river < 0.1) {
                const stepH = 3.2;
                const k = (h - floor) / stepH;
                const f = k - Math.floor(k);
                const stepped =
                    floor + stepH * (Math.floor(k) + smooth(0.78, 1, f));
                terrace = band * amount;
                h = lerp(h, stepped, terrace);
                // Paddy fields read as such only on the flat part of a step.
                terrace *= 1 - smooth(0.7, 0.9, f);
            }
        }
        out.h = h;
        out.d = d;
        out.s = q.s;
        out.slope01 = t;
        out.lake = lake;
        out.river = river;
        out.terrace = terrace;
        out.floor = floor;
        out.zone = r.zone;
        out.half = half;
        return out;
    }
    const tmp = {};
    const height = (x, z) => sample(x, z, tmp).h;
    /** Which side of the route, in metres: + to the route's right. */
    function sideOf(x, z, r) {
        return (x - r.x) * r.rx + (z - r.z) * r.rz;
    }
    /** The water surface level near `s` (river or lake). */
    function waterLevel(s) {
        const r = atS(s);
        return r.lake > 0.5 ? WATER : Math.max(WATER, floorAt(r) - riverDrop);
    }
    /** The river's centre line offset (metres right of the route) at s. */
    function riverSwing(s) {
        const r = atS(s);
        return n2(s * 0.006, 2.5) * Math.min(Math.max(12, r.half) * 0.4, 30);
    }
    function normal(x, z, e = 2) {
        const hx = height(x + e, z) - height(x - e, z);
        const hz = height(x, z + e) - height(x, z - e);
        const l = Math.hypot(hx, 2 * e, hz);
        return [-hx / l, (2 * e) / l, -hz / l];
    }
    return {
        sample,
        height,
        normal,
        waterLevel,
        riverSwing,
        riverHalf: (s) => riverHalf(atS(s)),
        sideOf,
        atS,
        noise: { n2, fbm, ridged },
    };
}

export { clamp, smooth };
