/**
 * The carved antique-gold frame first made for the lobby's flash frame, as
 * plain triangles so the lobby and gallery spaces build the same relief.
 *
 * Centred in XY, facing +Z. Returns one flat position list (x, y, z per
 * vertex, three vertices per triangle) per tone: 0 antique gold, 1
 * highlights, 2 aged gold in the channels, 3 the dark backing behind the
 * opening. The relief's depth follows `unit` (by default the longer side).
 */

type Point = [number, number, number];

export interface OrnateFrameShape {
    /** Outer size. */
    width: number;
    height: number;
    /** Size of the opening the art shows through. */
    openingWidth: number;
    openingHeight: number;
    /** Width of the carved band, outer edge to opening. */
    band: number;
    /** Depth scale of the relief; defaults to the longer outer side. */
    unit?: number;
}

/** The surfaces' tones, in order. */
export const ORNATE_TONES = [
    "antique",
    "highlight",
    "aged",
    "backing",
] as const;

export function ornateFrameSurfaces(shape: OrnateFrameShape): number[][] {
    const surfaces: number[][] = [[], [], [], []];
    const triangle = (material: number, a: Point, b: Point, c: Point) => {
        surfaces[material].push(...a, ...b, ...c);
    };
    const quad = (material: number, a: Point, b: Point, c: Point, d: Point) => {
        triangle(material, a, b, c);
        triangle(material, a, c, d);
    };
    const { width, height, band } = shape;
    const unit = shape.unit ?? Math.max(width, height);
    const rectangle = (inset: number, z: number, chamfer: number) => {
        const x = width / 2 - inset;
        const y = height / 2 - inset;
        const c = Math.min(chamfer, x * 0.4, y * 0.4);
        return [
            [-x + c, -y, z],
            [x - c, -y, z],
            [x, -y + c, z],
            [x, y - c, z],
            [x - c, y, z],
            [-x + c, y, z],
            [-x, y - c, z],
            [-x, -y + c, z],
        ] as Point[];
    };
    // Each break is a real beveled ridge or recessed channel, not a decal.
    const profile = [
        [0, -0.036, 2],
        [0, 0.003, 0],
        [0.025, 0.018, 1],
        [0.07, 0.026, 1],
        [0.11, 0.016, 0],
        [0.145, 0.009, 2],
        [0.19, 0.014, 0],
        [0.25, 0.025, 1],
        [0.32, 0.019, 0],
        [0.39, 0.007, 2],
        [0.48, 0.005, 2],
        [0.56, 0.013, 0],
        [0.64, 0.031, 1],
        [0.71, 0.033, 1],
        [0.78, 0.022, 0],
        [0.84, 0.006, 2],
        [0.9, 0.008, 1],
        [0.96, 0.002, 1],
        [1, -0.012, 2],
    ];
    const rings = profile.map(([inset, z]) =>
        rectangle(inset * band, z * unit, inset === 1 ? 0 : band * 0.045)
    );
    for (let row = 1; row < rings.length; row++) {
        for (let side = 0; side < 8; side++) {
            const following = (side + 1) % 8;
            quad(
                profile[row][2],
                rings[row - 1][side],
                rings[row - 1][following],
                rings[row][following],
                rings[row][side]
            );
        }
    }

    function leaf(
        x: number,
        y: number,
        angle: number,
        length: number,
        breadth: number,
        z: number,
        material = 0
    ) {
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const transform = (u: number, v: number, depth: number): Point => [
            x + u * cos - v * sin,
            y + u * sin + v * cos,
            depth,
        ];
        const outline = [
            [0, 0],
            [0.22, -0.34],
            [0.56, -0.5],
            [0.85, -0.26],
            [1, 0],
            [0.75, 0.32],
            [0.4, 0.5],
            [0.12, 0.24],
        ].map(([u, v]) => transform(u * length, v * breadth, z));
        const ridge = transform(length * 0.48, 0, z + breadth * 0.3);
        for (let i = 0; i < outline.length; i++) {
            const a = outline[i];
            const b = outline[(i + 1) % outline.length];
            // Broad triangular faces read as carved, faceted acanthus.
            triangle(i < 4 ? 1 : material, a, b, ridge);
            quad(
                material,
                b,
                a,
                [a[0], a[1], z - unit * 0.004],
                [b[0], b[1], z - unit * 0.004]
            );
        }
    }

    function tube(points: Point[], radius: number, material = 0) {
        const sides = 5;
        const loops = points.map((point, i) => {
            const before = points[Math.max(0, i - 1)];
            const after = points[Math.min(points.length - 1, i + 1)];
            const dx = after[0] - before[0];
            const dy = after[1] - before[1];
            const length = Math.hypot(dx, dy) || 1;
            return Array.from({ length: sides }, (_, side): Point => {
                const theta = (side / sides) * Math.PI * 2;
                return [
                    point[0] - (dy / length) * Math.cos(theta) * radius,
                    point[1] + (dx / length) * Math.cos(theta) * radius,
                    point[2] + Math.sin(theta) * radius,
                ];
            });
        });
        for (let i = 1; i < loops.length; i++) {
            for (let side = 0; side < sides; side++) {
                const next = (side + 1) % sides;
                quad(
                    material,
                    loops[i - 1][side],
                    loops[i - 1][next],
                    loops[i][next],
                    loops[i][side]
                );
            }
        }
    }

    function scroll(
        x: number,
        y: number,
        angle: number,
        mirror: number,
        radius: number,
        z: number
    ) {
        const points = Array.from({ length: 14 }, (_, i): Point => {
            const t = i / 13;
            const theta = t * Math.PI * 2.1 - Math.PI * 0.8;
            const r = radius * (1 - t * 0.78);
            const u = Math.cos(theta) * r;
            const v = Math.sin(theta) * r * mirror;
            return [
                x + u * Math.cos(angle) - v * Math.sin(angle),
                y + u * Math.sin(angle) + v * Math.cos(angle),
                z + t * unit * 0.004,
            ];
        });
        tube(points, band * 0.038);
    }

    for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
            const cx = sx * (width / 2 - band * 0.53);
            const cy = sy * (height / 2 - band * 0.53);
            const diagonal = Math.atan2(sy, sx);
            const baseX = cx - sx * band * 0.18;
            const baseY = cy - sy * band * 0.18;
            for (const turn of [-0.52, 0, 0.52])
                leaf(
                    baseX,
                    baseY,
                    diagonal + turn,
                    band * (turn === 0 ? 0.88 : 0.66),
                    band * (turn === 0 ? 0.42 : 0.31),
                    unit * (turn === 0 ? 0.039 : 0.03)
                );
            for (let i = 0; i < 3; i++) {
                const distance = band * (0.4 + i * 0.35);
                leaf(
                    cx - sx * distance,
                    cy - sy * band * 0.02,
                    Math.atan2(sy * 0.25, -sx),
                    band * 0.48,
                    band * 0.24,
                    unit * 0.029
                );
                leaf(
                    cx - sx * band * 0.02,
                    cy - sy * distance,
                    Math.atan2(-sy, sx * 0.25),
                    band * 0.48,
                    band * 0.24,
                    unit * 0.029
                );
            }
            scroll(
                cx - sx * band * 0.27,
                cy - sy * band * 0.27,
                diagonal,
                sx * sy,
                band * 0.3,
                unit * 0.036
            );
        }
    }

    // Four matching cartouches echo the reference frame's mid-side crests.
    for (const [cx, cy, angle] of [
        [0, height / 2 - band * 0.53, Math.PI / 2],
        [0, -height / 2 + band * 0.53, -Math.PI / 2],
        [width / 2 - band * 0.53, 0, 0],
        [-width / 2 + band * 0.53, 0, Math.PI],
    ]) {
        const nx = Math.cos(angle);
        const ny = Math.sin(angle);
        for (const turn of [-0.7, -0.35, 0, 0.35, 0.7])
            leaf(
                cx - nx * band * 0.25,
                cy - ny * band * 0.25,
                angle + turn,
                band * (turn === 0 ? 0.78 : 0.66),
                band * 0.28,
                unit * (turn === 0 ? 0.041 : 0.032)
            );
        for (const sign of [-1, 1])
            scroll(
                cx - ny * band * 0.63 * sign,
                cy + nx * band * 0.63 * sign,
                angle,
                sign,
                band * 0.24,
                unit * 0.029
            );
    }

    function bead(x: number, y: number) {
        const r = band * 0.023;
        const z = unit * 0.011;
        const points: Point[] = [
            [x - r, y, z],
            [x, y - r, z],
            [x + r, y, z],
            [x, y + r, z],
        ];
        for (let i = 0; i < 4; i++) {
            triangle(1, points[i], points[(i + 1) % 4], [x, y, z + r]);
            triangle(0, points[(i + 1) % 4], points[i], [x, y, z - r]);
        }
    }
    const beadX = width / 2 - band * 0.925;
    const beadY = height / 2 - band * 0.925;
    for (const sign of [-1, 1]) {
        for (const horizontal of [true, false]) {
            const extent = horizontal ? beadX : beadY;
            const count = Math.min(
                26,
                Math.floor((extent * 2) / (band * 0.22))
            );
            for (let i = 1; i < count; i++) {
                const coordinate = -extent + (extent * 2 * i) / count;
                bead(
                    horizontal ? coordinate : beadX * sign,
                    horizontal ? beadY * sign : coordinate
                );
            }
        }
    }

    const back = rectangle(0, -unit * 0.036, band * 0.045);
    for (let i = 0; i < 8; i++)
        triangle(3, [0, 0, -unit * 0.036], back[(i + 1) % 8], back[i]);
    const x = shape.openingWidth / 2;
    const y = shape.openingHeight / 2;
    const z = -unit * 0.013;
    quad(3, [-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]);

    return surfaces;
}
