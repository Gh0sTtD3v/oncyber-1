// The trading floor's plan, in metres: one hall, the big board on the north
// wall, the trading post in the middle, a section on each other wall, and
// the solid things a visitor walks around. Pure: the lightmap bake
// (scripts/hall.py, through scripts/layout-json.mjs) and the game read the same numbers.

/** Half the hall's width (x) and depth (z), and its height. */
export const HALL = { x: 18, z: 14, height: 8 };

/** Where a visitor arrives, facing the big board (down -z). */
export const SPAWN = { x: 0, z: 8 };
export const FACING = 0;

/** The ceiling's lit panels: a 4 by 3 grid, each 5.6 by 4 m. */
export const PANELS = (() => {
    const panels = [];
    for (let i = 0; i < 4; i++)
        for (let j = 0; j < 3; j++)
            panels.push({
                x: -13.5 + i * 9,
                z: -9 + j * 9,
                w: 5.6,
                d: 4,
            });
    return panels;
})();

/**
 * The trading post: a square counter, and a black housing on it that
 * carries the four market screens.
 */
export const POST = {
    x: 0,
    z: -2,
    half: 2.2,
    counter: 1.05,
    housing: 1.5,
    housingTop: 3.3,
};

/**
 * Trading desks either side of the post, backs to it, their monitors
 * facing the side aisles: x is the desk's middle, `out` the way its
 * monitor faces (+1 east, -1 west).
 */
export const DESK = { depth: 0.8, length: 2.6, height: 0.75 };
function deskList() {
    const desks = [];
    for (const out of [-1, 1])
        for (const z of [-7.5, -3, 1.5]) desks.push({ x: out * 7, z, out });
    return desks;
}
export const DESKS = deskList();
function deskScreen(d) {
    return {
        x: d.x + d.out * 0.12,
        y: 1.2,
        z: d.z,
        yaw: (d.out * Math.PI) / 2,
        w: 1.1,
        h: 0.62,
        px: [512, 288],
        desk: true,
    };
}

/**
 * White pilasters standing out from the walls, clear of the screens: along
 * the north and south walls at these x, along the east and west at these z.
 */
export const PILASTERS = { x: [-14.6, 14.6], z: [-11, 4.6, 9.6] };

/**
 * Every screen: where its middle is, which way it faces (yaw, 0 = +z), its
 * size in metres and in pixels. `wall` screens hang on a wall; the post's
 * four hang on its column.
 */
export const SCREENS = {
    board: {
        x: 0,
        y: 4.6,
        z: -HALL.z + 0.12,
        yaw: 0,
        w: 18,
        h: 4.8,
        px: [2400, 640],
    },
    listings: {
        x: -HALL.x + 0.12,
        y: 3.3,
        z: -3,
        yaw: Math.PI / 2,
        w: 8.4,
        h: 4.6,
        px: [1460, 800],
    },
    balance: {
        x: HALL.x - 0.12,
        y: 3.3,
        z: -3,
        yaw: -Math.PI / 2,
        w: 8.4,
        h: 4.6,
        px: [1460, 800],
    },
    statement: {
        x: -8.5,
        y: 3.2,
        z: HALL.z - 0.12,
        yaw: Math.PI,
        w: 8,
        h: 4.4,
        px: [1456, 800],
    },
    activity: {
        x: 8.5,
        y: 3.2,
        z: HALL.z - 0.12,
        yaw: Math.PI,
        w: 8,
        h: 4.4,
        px: [1456, 800],
    },
    // The post's four, one per market, facing out from the column.
    credits: postScreen(0),
    statements: postScreen(1),
    pool: postScreen(2),
    bars: postScreen(3),
    // The trading desks' monitors, facing the side aisles.
    ...Object.fromEntries(
        deskList().map((d, i) => [`desk${i}`, deskScreen(d)])
    ),
};

function postScreen(side) {
    const yaw = [Math.PI, -Math.PI / 2, 0, Math.PI / 2][side];
    const out = POST.housing + 0.03;
    return {
        x: POST.x + Math.sin(yaw) * out,
        y: 2.35,
        z: POST.z + Math.cos(yaw) * out,
        yaw,
        w: 2.7,
        h: 1.55,
        px: [1024, 588],
        post: true,
    };
}

/** The ticker band that runs round the four walls above the screens. */
export const TICKER = { y: 7.55, h: 0.42 };

/** The two sculptures: a giant Credit and the Balance's columns. */
export const CREDIT_PLINTH = { x: -11.5, z: 5, half: 0.8, height: 0.9 };
export const BALANCE_PLINTH = { x: 11.5, z: 5, half: 1.4, height: 0.3 };

/** Boxes a visitor cannot walk through: [minX, minZ, maxX, maxZ]. */
export const SOLIDS = [
    [
        POST.x - POST.half,
        POST.z - POST.half,
        POST.x + POST.half,
        POST.z + POST.half,
    ],
    [
        CREDIT_PLINTH.x - CREDIT_PLINTH.half,
        CREDIT_PLINTH.z - CREDIT_PLINTH.half,
        CREDIT_PLINTH.x + CREDIT_PLINTH.half,
        CREDIT_PLINTH.z + CREDIT_PLINTH.half,
    ],
    [
        BALANCE_PLINTH.x - BALANCE_PLINTH.half,
        BALANCE_PLINTH.z - BALANCE_PLINTH.half,
        BALANCE_PLINTH.x + BALANCE_PLINTH.half,
        BALANCE_PLINTH.z + BALANCE_PLINTH.half,
    ],
    ...DESKS.map((d) => [
        d.x - DESK.depth / 2,
        d.z - DESK.length / 2,
        d.x + DESK.depth / 2,
        d.z + DESK.length / 2,
    ]),
];

const RADIUS = 0.35;

/**
 * Keep a walker inside the hall and out of the solids: the locomotion
 * kit's wall hook. Mutates and returns `p` ({ x, z }).
 */
export function keepInHall(p) {
    p.x = Math.max(-HALL.x + RADIUS, Math.min(HALL.x - RADIUS, p.x));
    p.z = Math.max(-HALL.z + RADIUS, Math.min(HALL.z - RADIUS, p.z));
    for (const [x0, z0, x1, z1] of SOLIDS) {
        const ax = x0 - RADIUS,
            az = z0 - RADIUS,
            bx = x1 + RADIUS,
            bz = z1 + RADIUS;
        if (p.x <= ax || p.x >= bx || p.z <= az || p.z >= bz) continue;
        // Out by the nearest side.
        const out = [
            [p.x - ax, "x", ax],
            [bx - p.x, "x", bx],
            [p.z - az, "z", az],
            [bz - p.z, "z", bz],
        ].sort((a, b) => a[0] - b[0])[0];
        p[out[1]] = out[2];
    }
    return p;
}
