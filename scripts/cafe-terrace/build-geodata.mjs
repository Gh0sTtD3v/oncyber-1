#!/usr/bin/env node
// Builds frontend/public/worlds/cafe-terrace/arles.json: the old town of Arles
// around the Place du Forum, in metres from the square (x east, z south).
//
//   node scripts/cafe-terrace/build-geodata.mjs            # from the cached extracts
//   node scripts/cafe-terrace/build-geodata.mjs --fetch    # re-download them first
//
// Sources (see data/README.md):
//   data/osm.json  OpenStreetMap, © OpenStreetMap contributors, ODbL (Overpass extract)
//   data/dem.json  IGN RGE ALTI ground elevation, Licence Ouverte 2.0 (Géoplateforme)
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const DATA = join(here, "data");
const OUT = join(
    here,
    "..",
    "..",
    "frontend",
    "public",
    "worlds",
    "cafe-terrace"
);

// Centre of the Place du Forum.
export const ORIGIN = { lat: 43.67765, lon: 4.62705 };
const BBOX = [43.673, 4.6205, 43.6822, 4.634]; // south, west, north, east
const TOWN_RADIUS = 430; // buildings kept within this distance of the square
const DEM_HALF = 560; // half-size of the elevation grid, metres
const DEM_STEP = 14; // metres between elevation samples
const RIVER_HALF_WIDTH = 85;

const X = (lon) =>
    (lon - ORIGIN.lon) * 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180);
const Z = (lat) => -(lat - ORIGIN.lat) * 110950;
const round = (v, digits = 2) => +v.toFixed(digits);

async function fetchOsm() {
    const b = BBOX.join(",");
    const query = `[out:json][timeout:90];(way["building"](${b});relation["building"](${b});way["highway"](${b});way["waterway"="river"](${b});way["leisure"="outdoor_seating"](${b});node["natural"="tree"](${b}););out body;>;out skel qt;`;
    const response = await fetch("https://overpass-api.de/api/interpreter", {
        method: "POST",
        headers: { "User-Agent": "geodata-build/1.0" },
        body: new URLSearchParams({ data: query }),
    });
    if (!response.ok) throw new Error(`Overpass: HTTP ${response.status}`);
    await writeFile(join(DATA, "osm.json"), await response.text());
}

async function fetchDem() {
    const n = Math.round((2 * DEM_HALF) / DEM_STEP) + 1;
    const heights = new Array(n * n).fill(0);
    const toLon = (x) =>
        ORIGIN.lon + x / (111320 * Math.cos((ORIGIN.lat * Math.PI) / 180));
    const toLat = (z) => ORIGIN.lat - z / 110950;
    const CHUNK = 150;
    for (let start = 0; start < n * n; start += CHUNK) {
        const lons = [];
        const lats = [];
        for (let i = start; i < Math.min(n * n, start + CHUNK); i++) {
            lons.push(toLon(-DEM_HALF + (i % n) * DEM_STEP).toFixed(6));
            lats.push(
                toLat(-DEM_HALF + Math.floor(i / n) * DEM_STEP).toFixed(6)
            );
        }
        const url = `https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json?lon=${lons.join(
            "|"
        )}&lat=${lats.join("|")}&resource=ign_rge_alti_wld&zonly=true`;
        let result;
        for (let attempt = 0; attempt < 4 && !result; attempt++) {
            const response = await fetch(url).catch(() => null);
            if (response?.ok) result = await response.json();
            else
                await new Promise((resolve) =>
                    setTimeout(resolve, 1500 * (attempt + 1))
                );
        }
        if (!result?.elevations)
            throw new Error("IGN elevation service unavailable");
        result.elevations.forEach((value, i) => {
            heights[start + i] = value > -100 ? value : 0;
        });
        process.stdout.write(
            `\rdem ${Math.min(n * n, start + CHUNK)}/${n * n}`
        );
    }
    process.stdout.write("\n");
    await writeFile(
        join(DATA, "dem.json"),
        JSON.stringify({ n, half: DEM_HALF, step: DEM_STEP, heights })
    );
}

if (process.argv.includes("--fetch") || !existsSync(join(DATA, "osm.json")))
    await fetchOsm();
if (process.argv.includes("--fetch") || !existsSync(join(DATA, "dem.json")))
    await fetchDem();

const osm = JSON.parse(await readFile(join(DATA, "osm.json"), "utf8"));
const dem = JSON.parse(await readFile(join(DATA, "dem.json"), "utf8"));

const nodes = new Map();
const ways = new Map();
for (const e of osm.elements) {
    if (e.type === "node") nodes.set(e.id, e);
    else if (e.type === "way") ways.set(e.id, e);
}
const wayPoints = (way) =>
    way.nodes
        .map((id) => nodes.get(id))
        .filter(Boolean)
        .map((p) => [X(p.lon), Z(p.lat)]);

// ---- rings ---------------------------------------------------------------

function area(ring) {
    let sum = 0;
    for (let i = 0; i < ring.length; i++) {
        const [x1, z1] = ring[i];
        const [x2, z2] = ring[(i + 1) % ring.length];
        sum += x1 * z2 - x2 * z1;
    }
    return sum / 2;
}

/** Open ring (no repeated last point), positive area in (x, z), near-collinear points dropped. */
function cleanRing(points) {
    let ring = points.slice();
    if (ring.length > 1) {
        const [a, b] = [ring[0], ring[ring.length - 1]];
        if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.02) ring.pop();
    }
    ring = ring.filter((p, i) => {
        const q = ring[(i + 1) % ring.length];
        return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.05;
    });
    for (let pass = 0; pass < 2; pass++)
        ring = ring.filter((p, i) => {
            const a = ring[(i + ring.length - 1) % ring.length];
            const b = ring[(i + 1) % ring.length];
            const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
            const offset =
                Math.abs(
                    (b[0] - a[0]) * (a[1] - p[1]) -
                        (a[0] - p[0]) * (b[1] - a[1])
                ) / length;
            return offset > 0.12;
        });
    if (ring.length < 3) return null;
    if (area(ring) < 0) ring.reverse();
    return ring;
}

/** Stitch a relation's member ways into closed rings. */
function stitch(memberWays) {
    const pieces = memberWays.map((way) => way.nodes.slice());
    const rings = [];
    while (pieces.length) {
        let ring = pieces.shift();
        let grew = true;
        while (ring[0] !== ring[ring.length - 1] && grew) {
            grew = false;
            for (let i = 0; i < pieces.length; i++) {
                const piece = pieces[i];
                if (piece[0] === ring[ring.length - 1])
                    ring = ring.concat(piece.slice(1));
                else if (piece[piece.length - 1] === ring[ring.length - 1])
                    ring = ring.concat(piece.slice(0, -1).reverse());
                else continue;
                pieces.splice(i, 1);
                grew = true;
                break;
            }
        }
        if (ring[0] === ring[ring.length - 1] && ring.length > 3)
            rings.push(
                ring
                    .map((id) => nodes.get(id))
                    .filter(Boolean)
                    .map((p) => [X(p.lon), Z(p.lat)])
            );
    }
    return rings;
}

function inside(ring, x, z) {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, zi] = ring[i];
        const [xj, zj] = ring[j];
        if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi)
            hit = !hit;
    }
    return hit;
}

// ---- river ---------------------------------------------------------------

const riverWay = [...ways.values()].find(
    (way) => way.tags?.waterway === "river"
);
let river = riverWay ? wayPoints(riverWay) : [];
// Keep the reach near the town.
river = river.filter(([x, z]) => Math.hypot(x, z) < 4000);
function riverDistance(x, z) {
    let best = Infinity;
    for (let i = 0; i + 1 < river.length; i++) {
        const [ax, az] = river[i];
        const [bx, bz] = river[i + 1];
        const dx = bx - ax;
        const dz = bz - az;
        const t = Math.max(
            0,
            Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))
        );
        best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
    return best;
}
/** True on the town's side of the Rhône (the square's side). */
function townSide(x, z) {
    // Walk from the square to the point: crossing the centreline means the far bank.
    for (let i = 0; i + 1 < river.length; i++) {
        const [ax, az] = river[i];
        const [bx, bz] = river[i + 1];
        const d1 = (bx - ax) * (0 - az) - (bz - az) * (0 - ax);
        const d2 = (bx - ax) * (z - az) - (bz - az) * (x - ax);
        const d3 = (x - 0) * (az - 0) - (z - 0) * (ax - 0);
        const d4 = (x - 0) * (bz - 0) - (z - 0) * (bx - 0);
        if (d1 * d2 < 0 && d3 * d4 < 0) return false;
    }
    return true;
}

// ---- buildings -----------------------------------------------------------

const hash = (n) => {
    let h = (n ^ 0x9e3779b9) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

const KINDS = [
    [/amphith|arènes d'arles/i, "arena", 21],
    [/théâtre antique/i, "ruin", 6],
    [/cathédrale|église|chapelle|temple|cloître/i, "church", 15],
    [/obélisque/i, "obelisk", 20],
    [/remparts|porte d'auguste|tour des mourgues/i, "rampart", 9],
    [/hôtel de ville/i, "civic", 15],
];

const buildings = [];
function addBuilding(id, tags, outer, holes = []) {
    const ring = cleanRing(outer);
    if (!ring) return;
    const footprint = Math.abs(area(ring));
    if (footprint < 6) return;
    const cx = ring.reduce((sum, p) => sum + p[0], 0) / ring.length;
    const cz = ring.reduce((sum, p) => sum + p[1], 0) / ring.length;
    if (Math.hypot(cx, cz) > TOWN_RADIUS) return;
    if (!townSide(cx, cz) || riverDistance(cx, cz) < RIVER_HALF_WIDTH + 12)
        return;
    const name = tags.name || tags.alt_name || "";
    let kind = "house";
    let height = 0;
    for (const [pattern, k, h] of KINDS)
        if (pattern.test(name)) {
            kind = k;
            height = h;
            break;
        }
    let levels = parseInt(tags["building:levels"], 10);
    if (!(levels > 0)) {
        // Old-town houses are mostly three storeys; sheds and annexes are low.
        const r = hash(id);
        levels = footprint < 28 ? 1 : r < 0.18 ? 2 : r < 0.78 ? 3 : 4;
    }
    levels = Math.min(levels, 6);
    if (tags.height && parseFloat(tags.height) > 0)
        height = parseFloat(tags.height);
    if (!height) height = 1.1 + levels * 3.05 + hash(id * 7) * 0.9;
    buildings.push({
        id,
        ring,
        holes: holes.map(cleanRing).filter(Boolean),
        height: round(height, 1),
        levels,
        kind,
        name,
        cx,
        cz,
    });
}

for (const way of ways.values()) {
    const tags = way.tags;
    if (!tags?.building || tags.building === "no" || tags["building:part"])
        continue;
    if (way.nodes[0] !== way.nodes[way.nodes.length - 1]) continue;
    if (tags.layer && parseInt(tags.layer, 10) < 0) continue;
    addBuilding(way.id, tags, wayPoints(way));
}
for (const rel of osm.elements) {
    if (rel.type !== "relation" || !rel.tags?.building) continue;
    const member = (role) =>
        rel.members
            .filter(
                (m) => m.type === "way" && m.role === role && ways.has(m.ref)
            )
            .map((m) => ways.get(m.ref));
    const outers = stitch(member("outer"));
    const inners = stitch(member("inner"));
    outers.forEach((outer, i) =>
        addBuilding(
            rel.id * 10 + i,
            rel.tags,
            outer,
            inners.filter((hole) => inside(outer, hole[0][0], hole[0][1]))
        )
    );
}
// A way that is also a relation's outer would be built twice: drop exact repeats.
{
    const seen = new Set();
    for (let i = buildings.length - 1; i >= 0; i--) {
        const b = buildings[i];
        const key = `${b.cx.toFixed(1)},${b.cz.toFixed(1)},${b.ring.length}`;
        if (seen.has(key)) buildings.splice(i, 1);
        else seen.add(key);
    }
}

// Spatial grid of buildings for point-in-building tests.
const CELL = 24;
const grid = new Map();
const cellKey = (x, z) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
buildings.forEach((b, index) => {
    const xs = b.ring.map((p) => p[0]);
    const zs = b.ring.map((p) => p[1]);
    b.bounds = [
        Math.min(...xs),
        Math.min(...zs),
        Math.max(...xs),
        Math.max(...zs),
    ];
    for (
        let gx = Math.floor(b.bounds[0] / CELL);
        gx <= Math.floor(b.bounds[2] / CELL);
        gx++
    )
        for (
            let gz = Math.floor(b.bounds[1] / CELL);
            gz <= Math.floor(b.bounds[3] / CELL);
            gz++
        ) {
            const key = `${gx},${gz}`;
            if (!grid.has(key)) grid.set(key, []);
            grid.get(key).push(index);
        }
});
function buildingAt(x, z, except = -1) {
    for (const index of grid.get(cellKey(x, z)) || []) {
        if (index === except) continue;
        const b = buildings[index];
        if (
            x < b.bounds[0] ||
            x > b.bounds[2] ||
            z < b.bounds[1] ||
            z > b.bounds[3]
        )
            continue;
        if (inside(b.ring, x, z) && !b.holes.some((hole) => inside(hole, x, z)))
            return index;
    }
    return -1;
}

// Party walls: an edge whose outside is another building gets no windows.
// With positive area in (x, z), the outward normal of edge a→b is (dz, -dx).
buildings.forEach((b, index) => {
    b.party = b.ring.map((a, i) => {
        const c = b.ring[(i + 1) % b.ring.length];
        const dx = c[0] - a[0];
        const dz = c[1] - a[1];
        const length = Math.hypot(dx, dz) || 1;
        const nx = dz / length;
        const nz = -dx / length;
        let hits = 0;
        for (const t of [0.25, 0.5, 0.75]) {
            const px = a[0] + dx * t + nx * 0.7;
            const pz = a[1] + dz * t + nz * 0.7;
            const other = buildingAt(px, pz, index);
            // A lower neighbour still leaves the upper floors exposed.
            if (other >= 0 && buildings[other].height > b.height - 2.5) hits++;
        }
        return hits >= 2 ? 1 : 0;
    });
});

// ---- terrain -------------------------------------------------------------

function ground(x, z) {
    const fx = Math.max(0, Math.min(dem.n - 1.001, (x + dem.half) / dem.step));
    const fz = Math.max(0, Math.min(dem.n - 1.001, (z + dem.half) / dem.step));
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const h = (i, j) => dem.heights[j * dem.n + i];
    return (
        (h(ix, iz) * (1 - tx) + h(ix + 1, iz) * tx) * (1 - tz) +
        (h(ix, iz + 1) * (1 - tx) + h(ix + 1, iz + 1) * tx) * tz
    );
}
const FORUM_ALTITUDE = ground(0, 0);
for (const b of buildings) {
    const samples = b.ring.map(([x, z]) => ground(x, z));
    b.base = round(Math.min(...samples) - FORUM_ALTITUDE, 2);
    b.top = round(Math.max(...samples) - FORUM_ALTITUDE + b.height, 2);
}

// ---- streets, lamps, trees ----------------------------------------------

const STREETS = new Set([
    "living_street",
    "pedestrian",
    "residential",
    "service",
    "unclassified",
    "tertiary",
    "secondary",
    "footway",
]);
const streets = [];
for (const way of ways.values()) {
    const tags = way.tags;
    if (!tags?.highway || !STREETS.has(tags.highway) || tags.area === "yes")
        continue;
    if (tags.layer && parseInt(tags.layer, 10) < 0) continue;
    const points = wayPoints(way).filter(
        ([x, z]) => Math.hypot(x, z) < TOWN_RADIUS + 15
    );
    if (points.length > 1)
        streets.push({ name: tags.name || "", kind: tags.highway, points });
}

// A wall lantern every ~26 m of street, hung on the nearest house front.
const lamps = [];
function nearestWall(x, z, reach) {
    let best = null;
    for (
        let gx = Math.floor((x - reach) / CELL);
        gx <= Math.floor((x + reach) / CELL);
        gx++
    )
        for (
            let gz = Math.floor((z - reach) / CELL);
            gz <= Math.floor((z + reach) / CELL);
            gz++
        )
            for (const index of grid.get(`${gx},${gz}`) || []) {
                const b = buildings[index];
                b.ring.forEach((a, i) => {
                    if (b.party[i]) return;
                    const c = b.ring[(i + 1) % b.ring.length];
                    const dx = c[0] - a[0];
                    const dz = c[1] - a[1];
                    const len2 = dx * dx + dz * dz;
                    if (len2 < 4) return;
                    const t = Math.max(
                        0.15,
                        Math.min(
                            0.85,
                            ((x - a[0]) * dx + (z - a[1]) * dz) / len2
                        )
                    );
                    const px = a[0] + dx * t;
                    const pz = a[1] + dz * t;
                    const distance = Math.hypot(x - px, z - pz);
                    if (
                        distance < reach &&
                        (!best || distance < best.distance)
                    ) {
                        const length = Math.sqrt(len2);
                        best = {
                            distance,
                            px,
                            pz,
                            nx: dz / length,
                            nz: -dx / length,
                            base: b.base,
                        };
                    }
                });
            }
    return best;
}
for (const street of streets) {
    if (street.kind === "footway" && !street.name) continue;
    let carried =
        13 +
        hash(street.points.length * 31 + Math.round(street.points[0][0])) * 10;
    for (let i = 0; i + 1 < street.points.length; i++) {
        const [ax, az] = street.points[i];
        const [bx, bz] = street.points[i + 1];
        const length = Math.hypot(bx - ax, bz - az);
        while (carried < length) {
            const x = ax + ((bx - ax) * carried) / length;
            const z = az + ((bz - az) * carried) / length;
            carried += 26;
            if (Math.hypot(x, z) > TOWN_RADIUS - 6) continue;
            if (lamps.some((lamp) => Math.hypot(lamp[0] - x, lamp[1] - z) < 15))
                continue;
            const wall = nearestWall(x, z, 9);
            if (wall)
                lamps.push([
                    round(wall.px + wall.nx * 0.55),
                    round(wall.pz + wall.nz * 0.55),
                    round(wall.base + 3.7),
                    round(wall.nx, 3),
                    round(wall.nz, 3),
                ]);
        }
        carried -= length;
    }
}

const trees = [];
for (const node of nodes.values()) {
    if (node.tags?.natural !== "tree") continue;
    const x = X(node.lon);
    const z = Z(node.lat);
    if (Math.hypot(x, z) > TOWN_RADIUS + 20 || buildingAt(x, z) >= 0) continue;
    if (!townSide(x, z) || riverDistance(x, z) < RIVER_HALF_WIDTH + 4) continue;
    trees.push([round(x), round(z)]);
}

const seating = [];
for (const way of ways.values()) {
    if (way.tags?.leisure !== "outdoor_seating") continue;
    const ring = cleanRing(wayPoints(way));
    if (ring && Math.hypot(ring[0][0], ring[0][1]) < 80)
        seating.push(ring.map(([x, z]) => [round(x), round(z)]));
}
const forumWay = [...ways.values()].find(
    (way) => way.tags?.name === "Place du Forum" && way.tags.area === "yes"
);
const forum = forumWay
    ? cleanRing(wayPoints(forumWay)).map(([x, z]) => [round(x), round(z)])
    : [];

// ---- output --------------------------------------------------------------

const out = {
    attribution:
        "Map data © OpenStreetMap contributors (ODbL). Elevation: IGN RGE ALTI (Licence Ouverte 2.0).",
    origin: ORIGIN,
    townRadius: TOWN_RADIUS,
    riverHalfWidth: RIVER_HALF_WIDTH,
    buildings: buildings.map((b) => ({
        p: b.ring.flatMap(([x, z]) => [round(x), round(z)]),
        ...(b.holes.length
            ? {
                  holes: b.holes.map((hole) =>
                      hole.flatMap(([x, z]) => [round(x), round(z)])
                  ),
              }
            : {}),
        w: b.party.join(""),
        h: b.height,
        l: b.levels,
        b: b.base,
        ...(b.kind !== "house" ? { k: b.kind } : {}),
        ...(b.name ? { n: b.name } : {}),
    })),
    lamps,
    trees,
    seating,
    forum,
    river: river.map(([x, z]) => [round(x, 1), round(z, 1)]),
    terrain: {
        n: dem.n,
        half: dem.half,
        step: dem.step,
        heights: dem.heights.map((h) => round(h - FORUM_ALTITUDE, 2)),
    },
};
await mkdir(OUT, { recursive: true });
await writeFile(join(OUT, "arles.json"), JSON.stringify(out));
const exposed = buildings.reduce(
    (sum, b) => sum + b.party.filter((p) => !p).length,
    0
);
console.log(
    `arles.json: ${
        buildings.length
    } buildings (${exposed} street-facing walls), ${lamps.length} lamps, ${
        trees.length
    } trees, ${
        seating.length
    } terraces, forum altitude ${FORUM_ALTITUDE.toFixed(1)} m`
);
