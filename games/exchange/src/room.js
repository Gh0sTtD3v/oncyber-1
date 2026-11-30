// The hall as flat quads: floor, ceiling and its lit panels, walls, the
// screens' black frames, the trading post and the plinths. Everything that
// never moves is here, so it can be lit once, offline: scripts/bake.mjs
// traces light between these quads into one lightmap, and the game draws
// them with it. Each quad has a rectangle of that map (`rect`, in texels).
// Pure, no three.js: the bake runs it in Node.
// tokens-ok-file: paint for the 3D hall, in Jack Butcher's exchange inks.
import {
    BALANCE_PLINTH,
    CREDIT_PLINTH,
    DESK,
    DESKS,
    HALL,
    PANELS,
    PILASTERS,
    POST,
    SCREENS,
    TICKER,
} from "./layout.js";

/** Texels per metre of the lightmap, and its size. */
export const DENSITY = 16;
export const ATLAS = 1024;
const PAD = 2;

const srgb = (hex) =>
    [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((c) => {
        const v = c / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });

/** The hall's paints, as linear albedo; `key` groups quads into meshes. */
export const PAINT = {
    floor: { key: "floor", color: 0x6c6c70 },
    wall: { key: "wall", color: 0xf1f1f3 },
    ceiling: { key: "ceiling", color: 0xf4f4f5 },
    black: { key: "black", color: 0x161616 },
    white: { key: "white", color: 0xf7f7f7 },
    panel: { key: "panel", color: 0xffffff, emit: 3.4 },
    screen: { key: "screen", color: 0xf2f2f4, emit: 0.9 },
};

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
const length = (a) => Math.hypot(a[0], a[1], a[2]);

/**
 * A quad from its corner `o` and two edges `u`, `v`; it faces u × v.
 * `paint` is a PAINT entry. Screens and panels give light; nothing is
 * baked onto them (`lit: false`).
 */
function quad(o, u, v, paint, extra = {}) {
    const n = cross(u, v);
    const l = length(n);
    return {
        o,
        u,
        v,
        n: n.map((c) => c / l),
        w: length(u),
        h: length(v),
        paint: paint.key,
        albedo: srgb(paint.color),
        emit: paint.emit ? srgb(paint.color).map((c) => c * paint.emit) : null,
        lit: !paint.emit,
        ...extra,
    };
}

/** The faces of a box from min to max (skip: names of faces to leave out). */
function box(min, max, paint, skip = []) {
    const [x0, y0, z0] = min;
    const [x1, y1, z1] = max;
    const dx = x1 - x0,
        dy = y1 - y0,
        dz = z1 - z0;
    const faces = {
        top: () => quad([x0, y1, z1], [dx, 0, 0], [0, 0, -dz], paint),
        bottom: () => quad([x0, y0, z0], [dx, 0, 0], [0, 0, dz], paint),
        north: () => quad([x1, y0, z0], [-dx, 0, 0], [0, dy, 0], paint),
        south: () => quad([x0, y0, z1], [dx, 0, 0], [0, dy, 0], paint),
        west: () => quad([x0, y0, z0], [0, 0, dz], [0, dy, 0], paint),
        east: () => quad([x1, y0, z1], [0, 0, -dz], [0, dy, 0], paint),
    };
    return Object.entries(faces)
        .filter(([name]) => !skip.includes(name))
        .map(([, make]) => make());
}

/**
 * A box behind a screen of size w×h centred at (x, y, z), facing yaw:
 * the screen's frame, `depth` deep and `border` wider on each side.
 */
function frameBehind(s, border, depth, paint) {
    const cos = Math.cos(s.yaw),
        sin = Math.sin(s.yaw);
    // Axis-aligned yaws only: 0, ±π/2, π.
    const across = Math.abs(sin) > 0.5 ? "z" : "x";
    const half = s.w / 2 + border;
    const back = [s.x - sin * depth, s.z - cos * depth];
    const front = [s.x - sin * 0.005, s.z - cos * 0.005];
    const xs =
        across === "x"
            ? [s.x - half, s.x + half]
            : [Math.min(back[0], front[0]), Math.max(back[0], front[0])];
    const zs =
        across === "z"
            ? [s.z - half, s.z + half]
            : [Math.min(back[1], front[1]), Math.max(back[1], front[1])];
    return box(
        [xs[0], s.y - s.h / 2 - border, zs[0]],
        [xs[1], s.y + s.h / 2 + border, zs[1]],
        paint
    );
}

/** The glowing face of a screen, for the bake only (the game draws its own). */
function screenFace(s) {
    const cos = Math.cos(s.yaw),
        sin = Math.sin(s.yaw);
    // Right, as seen by someone facing the screen.
    const right = [cos, 0, -sin];
    const o = [
        s.x - (right[0] * s.w) / 2,
        s.y - s.h / 2,
        s.z - (right[2] * s.w) / 2,
    ];
    return quad(
        o,
        right.map((c) => c * s.w),
        [0, s.h, 0],
        PAINT.screen,
        {
            screen: true,
        }
    );
}

/** Every quad of the hall. */
export function hallQuads() {
    const { x: X, z: Z, height: H } = HALL;
    const quads = [];
    // Floor and ceiling.
    quads.push(quad([-X, 0, Z], [2 * X, 0, 0], [0, 0, -2 * Z], PAINT.floor));
    quads.push(quad([-X, H, -Z], [2 * X, 0, 0], [0, 0, 2 * Z], PAINT.ceiling));
    // The four walls, facing in.
    quads.push(quad([-X, 0, -Z], [2 * X, 0, 0], [0, H, 0], PAINT.wall));
    quads.push(quad([X, 0, Z], [-2 * X, 0, 0], [0, H, 0], PAINT.wall));
    quads.push(quad([-X, 0, Z], [0, 0, -2 * Z], [0, H, 0], PAINT.wall));
    quads.push(quad([X, 0, -Z], [0, 0, 2 * Z], [0, H, 0], PAINT.wall));
    // A black skirting round the walls.
    const skirt = 0.14,
        t = 0.03;
    quads.push(
        ...box([-X, 0, -Z], [X, skirt, -Z + t], PAINT.black, ["bottom"]),
        ...box([-X, 0, Z - t], [X, skirt, Z], PAINT.black, ["bottom"]),
        ...box([-X, 0, -Z + t], [-X + t, skirt, Z - t], PAINT.black, [
            "bottom",
        ]),
        ...box([X - t, 0, -Z + t], [X, skirt, Z - t], PAINT.black, ["bottom"])
    );
    // The ticker's black housing round the four walls.
    const y0 = TICKER.y - TICKER.h / 2 - 0.06,
        y1 = TICKER.y + TICKER.h / 2 + 0.06,
        d = 0.1;
    quads.push(
        ...box([-X, y0, -Z], [X, y1, -Z + d], PAINT.black),
        ...box([-X, y0, Z - d], [X, y1, Z], PAINT.black),
        ...box([-X, y0, -Z + d], [-X + d, y1, Z - d], PAINT.black),
        ...box([X - d, y0, -Z + d], [X, y1, Z - d], PAINT.black)
    );
    // The ceiling's panels, a hair below it.
    for (const p of PANELS)
        quads.push(
            quad(
                [p.x - p.w / 2, H - 0.02, p.z - p.d / 2],
                [p.w, 0, 0],
                [0, 0, p.d],
                PAINT.panel
            )
        );
    // Screens: a black frame each, and their light for the bake.
    for (const s of Object.values(SCREENS)) {
        if (!s.post && !s.desk)
            quads.push(...frameBehind(s, 0.12, 0.1, PAINT.black));
        quads.push(screenFace(s));
    }
    // The trading post: a white counter and the black housing on it.
    const P = POST;
    quads.push(
        ...box(
            [P.x - P.half, 0, P.z - P.half],
            [P.x + P.half, P.counter, P.z + P.half],
            PAINT.white,
            ["bottom"]
        ),
        ...box(
            [P.x - P.housing, P.counter, P.z - P.housing],
            [P.x + P.housing, P.housingTop, P.z + P.housing],
            PAINT.black,
            ["bottom"]
        )
    );
    // Trading desks: a white desk, a black back to the monitor.
    for (const d of DESKS) {
        quads.push(
            ...box(
                [d.x - DESK.depth / 2, 0, d.z - DESK.length / 2],
                [d.x + DESK.depth / 2, DESK.height, d.z + DESK.length / 2],
                PAINT.white,
                ["bottom"]
            ),
            ...box(
                [d.x - 0.06 + d.out * 0.04, DESK.height, d.z - 0.65],
                [d.x + 0.06 + d.out * 0.04, 1.58, d.z + 0.65],
                PAINT.black,
                ["bottom"]
            )
        );
    }
    // Pilasters, up to the ticker.
    const top = TICKER.y - TICKER.h / 2 - 0.08,
        half = 0.35,
        deep = 0.3;
    for (const x of PILASTERS.x)
        for (const z of [-Z, Z])
            quads.push(
                ...box(
                    [x - half, 0, Math.min(z, z - Math.sign(z) * deep)],
                    [x + half, top, Math.max(z, z - Math.sign(z) * deep)],
                    PAINT.wall,
                    ["bottom", z < 0 ? "north" : "south"]
                )
            );
    for (const z of PILASTERS.z)
        for (const x of [-X, X])
            quads.push(
                ...box(
                    [Math.min(x, x - Math.sign(x) * deep), 0, z - half],
                    [Math.max(x, x - Math.sign(x) * deep), top, z + half],
                    PAINT.wall,
                    ["bottom", x < 0 ? "west" : "east"]
                )
            );
    // Plinths.
    for (const p of [CREDIT_PLINTH, BALANCE_PLINTH])
        quads.push(
            ...box(
                [p.x - p.half, 0, p.z - p.half],
                [p.x + p.half, p.height, p.z + p.half],
                PAINT.white,
                ["bottom"]
            )
        );
    return pack(quads);
}

/**
 * Give each lit quad a rectangle of the lightmap: shelves, tallest first,
 * at DENSITY texels per metre, shrunk evenly if they do not fit.
 */
function pack(quads) {
    const lit = quads.filter((q) => q.lit);
    for (let density = DENSITY; density > 2; density *= 0.92) {
        const order = [...lit].sort(
            (a, b) => Math.ceil(b.h * density) - Math.ceil(a.h * density)
        );
        let x = 0,
            y = 0,
            shelf = 0,
            fits = true;
        for (const q of order) {
            const w = Math.max(2, Math.ceil(q.w * density)) + PAD * 2;
            const h = Math.max(2, Math.ceil(q.h * density)) + PAD * 2;
            if (x + w > ATLAS) {
                x = 0;
                y += shelf;
                shelf = 0;
            }
            if (y + h > ATLAS || w > ATLAS) {
                fits = false;
                break;
            }
            q.rect = [x + PAD, y + PAD, w - PAD * 2, h - PAD * 2];
            x += w;
            shelf = Math.max(shelf, h);
        }
        if (fits) return quads;
    }
    throw new Error("the hall does not fit its lightmap");
}
