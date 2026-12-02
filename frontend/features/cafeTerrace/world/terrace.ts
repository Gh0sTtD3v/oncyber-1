// The subject of the painting, built by hand on the real café's footprint on
// the east side of the Place du Forum: the gas-lit terrace and its awning,
// the blue doorway in the left foreground, the lit shop across the street,
// the strollers, plus the lanterns and café furniture for the whole town
// (instanced).
import * as THREE from "three/webgpu";
import {
    attribute,
    cameraPosition,
    dot,
    float as f32,
    Fn,
    instanceIndex,
    mix,
    normalView,
    normalWorld,
    positionView,
    positionWorld,
    pow,
    sin,
    smoothstep,
    vec3,
    step,
    texture,
    uv,
    vec2,
} from "three/tsl";
import {
    applyPaint,
    hash11,
    paintMaterial,
    type HeroLight,
    surfacePlane,
    type Paint,
} from "./paint";
import type { Collider, Geo, Terrain } from "./terrain";
import type { Cafe } from "./cafes";

/** Width / height of the reference reproduction the view is fitted to. */
export const PAINTING_ASPECT = 794 / 1000;

// The café front, from its north corner along the square (metres, x east, z south).
const FRONT_A = new THREE.Vector2(14.49, 3.83);
const FRONT_C = new THREE.Vector2(13.24, 26.62);
const ALONG = FRONT_C.clone().sub(FRONT_A).normalize();
const OUT = new THREE.Vector2(ALONG.y, -ALONG.x).multiplyScalar(-1); // towards the square
/** A point `s` metres along the café front and `t` metres out from the wall. */
const front = (s: number, t: number) =>
    new THREE.Vector2(
        FRONT_A.x + ALONG.x * s + OUT.x * t,
        FRONT_A.y + ALONG.y * s + OUT.y * t
    );

// Everything below is read off the canvas: an image point gives a direction
// from the easel, and a known height (the ground, an eye-level horizon, a
// 2.4 m awning edge) turns it into a distance along the café front.
const PLATFORM = { s0: 5.9, s1: 21.6, depth: 2.46, lift: 0.16 };
const AWNING = { s0: 3.9, s1: 11.2, depth: 2.1, high: 3.35, low: 2.4 };
const LANTERN_S = 6.45;
const LANTERN = front(LANTERN_S, 1.2);
const LANTERN_Y = 2.0;
/** The blue pier and the shop window north of it, on the café's own wall. */
const PIER = { s0: 4.3, s1: 5.15, top: 3.0 };

/**
 * Van Gogh's easel: at the north-east corner of the square, 2.2 m out from
 * the café's wall and 5.5 m short of the terrace, looking south along the
 * wall into the rue du Palais. `fov` is the vertical angle the canvas spans;
 * the canvas is PAINTING_ASPECT wide. The façade's vanishing point sits a
 * little right of centre and the horizon a little below it, as painted.
 */
export const EASEL = (() => {
    const at = front(0.45, 2.2);
    const position = new THREE.Vector3(at.x, 1.6, at.y);
    const yaw = Math.atan2(ALONG.x, ALONG.y) + (3.2 * Math.PI) / 180;
    const pitch = (4.8 * Math.PI) / 180;
    const target = position
        .clone()
        .add(
            new THREE.Vector3(
                Math.sin(yaw) * 30,
                Math.tan(pitch) * 30,
                Math.cos(yaw) * 30
            )
        );
    return { position, target, fov: 62 };
})();

/**
 * The painting's right-hand side is the corner of today's Hôtel Nord-Pinus
 * and the mouth of the rue du Palais. On the canvas that corner comes a few
 * metres further into the street, with a lit shop on its ground floor and a
 * plane tree's branches above. One house and one tree stand in for 1888:
 * the house on the hotel's corner, the tree as [x, z, height, width].
 */
export const PAINTED_HOUSES = [
    {
        p: [4.3, 20.5, 7.9, 20.5, 7.4, 33.5, 4.3, 33.5],
        w: "0000",
        h: 11.2,
        l: 3,
        b: 0.2,
        c: [0.3, 0.36, 0.4],
    },
];
export const PAINTED_TREE = [5.3, 15, 14.5, 11.5];
/** The lit doorway at the left of the canvas, on the corner house (s along the café front, metres). */
const SHOP_DOOR = { s0: 3.25, s1: PIER.s0 - 0.08, height: 2.5 };
/** The café's first door, where the canvas paints it. */
const CAFE_DOOR = { s0: 7.12, s1: 7.86, height: 2.6 };

/**
 * Rooms behind the doors the painting shows, so they are doors and not paint:
 * the corner house's lit doorway opens into an apothecary, and the café's
 * first door into its saloon. Each is a doorway in the real house front (see
 * cafes.ts), found by looking just inside the wall where the door is painted.
 */
export function heroRooms(geo: Geo, terrain: Terrain): Cafe[] {
    const contains = (ring: number[], x: number, z: number) => {
        let hit = false;
        for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
            const [xi, zi, xj, zj] = [
                ring[i],
                ring[i + 1],
                ring[j],
                ring[j + 1],
            ];
            if (
                zi > z !== zj > z &&
                x < ((xj - xi) * (z - zi)) / (zj - zi) + xi
            )
                hit = !hit;
        }
        return hit;
    };
    const street = terrain.height(front(10, 2.5).x, front(10, 2.5).y);
    const buildingAt = (s: number, t: number) => {
        const p = front(s, t);
        return geo.buildings.findIndex((b) => contains(b.p, p.x, p.y));
    };
    /** The edge of a footprint nearest a point, and how far along it the point lies. */
    const nearestEdge = (building: number, x: number, z: number) => {
        const ring = geo.buildings[building].p;
        const n = ring.length / 2;
        let best = { edge: -1, u: 0, distance: Infinity, along: [1, 0] };
        for (let e = 0; e < n; e++) {
            const ax = ring[e * 2];
            const az = ring[e * 2 + 1];
            const dx = ring[((e + 1) % n) * 2] - ax;
            const dz = ring[((e + 1) % n) * 2 + 1] - az;
            const length = Math.hypot(dx, dz);
            const k = THREE.MathUtils.clamp(
                ((x - ax) * dx + (z - az) * dz) / (length * length),
                0,
                1
            );
            const distance = Math.hypot(ax + dx * k - x, az + dz * k - z);
            if (distance < best.distance)
                best = {
                    edge: e,
                    u: k * length,
                    distance,
                    along: [dx / length, dz / length],
                };
        }
        const ax = ring[best.edge * 2];
        const az = ring[best.edge * 2 + 1];
        return { ...best, ax, az, along: best.along as [number, number] };
    };
    const room = (
        door: { s0: number; s1: number; height: number },
        /** How far the room may run along the front, in café-front s. */
        reach: [number, number],
        depth: number,
        floor: number,
        style: Cafe["style"]
    ): Cafe | null => {
        const mid = (door.s0 + door.s1) / 2;
        const building = buildingAt(mid, -1);
        if (building < 0) return null;
        const at = front(mid, 0);
        const edge = nearestEdge(building, at.x, at.y);
        const { along, u } = edge;
        // Along the edge, s on the café front runs one way or the other.
        const sign = along[0] * ALONG.x + along[1] * ALONG.y > 0 ? 1 : -1;
        const half = (door.s1 - door.s0) / 2;
        const toLocal = (s: number) => (s - mid) * sign;
        const ends = [toLocal(reach[0]), toLocal(reach[1])].sort(
            (a, b) => a - b
        );
        // A room that runs on into the house next door goes through the
        // wall between them: that wall is opened from the front to the back.
        const through: NonNullable<Cafe["through"]> = [];
        for (let s = reach[0]; s < reach[1]; s += 0.25) {
            const a = buildingAt(s, -1.5);
            const b = buildingAt(s + 0.25, -1.5);
            // Only from one house into the next: never out to a street.
            if (a === b || a < 0 || b < 0) continue;
            const wallAt = front(s + 0.125, -depth / 2);
            // Both houses draw their side of the shared wall: open both.
            for (const house of [a, b]) {
                const shared = nearestEdge(house, wallAt.x, wallAt.y);
                const along2 = (p: THREE.Vector2) =>
                    (p.x - shared.ax) * shared.along[0] +
                    (p.y - shared.az) * shared.along[1];
                const ua = along2(front(s + 0.125, 0.2));
                const ub = along2(front(s + 0.125, -depth - 0.3));
                through.push({
                    building: house,
                    edge: shared.edge,
                    u0: Math.min(ua, ub),
                    u1: Math.max(ua, ub),
                });
            }
        }
        return {
            building,
            edge: edge.edge,
            u0: u - half,
            u1: u + half,
            x: edge.ax + along[0] * u,
            z: edge.az + along[1] * u,
            along,
            inward: [-along[1], along[0]],
            width: ends[1] - ends[0],
            depth,
            floor: floor + 0.04,
            door: { halfWidth: half, height: door.height },
            room: [ends[0], ends[1]],
            style,
            bare: true,
            through,
        };
    };
    return [
        room(SHOP_DOOR, [1.95, 6.55], 5.0, street, "pharmacy"),
        // The café's door is painted at the very end of the corner house's
        // front; its saloon runs on behind the café's own front.
        room(CAFE_DOOR, [6.75, 13.6], 7.0, street + PLATFORM.lift, "saloon"),
    ].filter((r): r is Cafe => !!r);
}

/**
 * Houses the painting shows lower than the map does: [x, z] inside each, and
 * the height to give it. At the far end of the rue du Palais the canvas has
 * sky where today's house would stand.
 */
export const LOWERED: Array<[number, number, number]> = [];
const SHOP = { z: 20.5, x0: 4.3, x1: 7.9 };

export const HERO_LIGHTS: HeroLight[] = [
    {
        position: new THREE.Vector3(LANTERN.x, 2.1, LANTERN.y),
        radius: 2.7,
        power: 1.7,
        ceiling: 3.1,
    },
    {
        position: new THREE.Vector3(
            front(11.2, 1.1).x,
            2.2,
            front(11.2, 1.1).y
        ),
        radius: 3.3,
        power: 0.95,
        ceiling: 3.1,
    },
    // The lit shop across the street.
    {
        position: new THREE.Vector3(6.0, 1.4, SHOP.z - 1.2),
        radius: 2.8,
        power: 0.7,
        ceiling: 3.2,
    },
];

type Rgb = [number, number, number];

/** Static props merged into one geometry: vertex colour is the albedo, `emit` its own light. */
class Batch {
    position: number[] = [];
    normal: number[] = [];
    color: number[] = [];
    emit: number[] = [];
    /** Which of the painting's textures the piece wears (see SKIN). */
    skin: number[] = [];
    /** Applied to everything added until it is changed. */
    wearing = 0;
    private matrix = new THREE.Matrix4();
    private normalMatrix = new THREE.Matrix3();
    private v = new THREE.Vector3();

    add(
        geometry: THREE.BufferGeometry,
        matrix: THREE.Matrix4,
        color: Rgb,
        emit = 0
    ) {
        const flat = geometry.index ? geometry.toNonIndexed() : geometry;
        const position = flat.getAttribute("position");
        const normal = flat.getAttribute("normal");
        this.normalMatrix.getNormalMatrix(matrix);
        for (let i = 0; i < position.count; i++) {
            this.v.fromBufferAttribute(position, i).applyMatrix4(matrix);
            this.position.push(this.v.x, this.v.y, this.v.z);
            this.v
                .fromBufferAttribute(normal, i)
                .applyMatrix3(this.normalMatrix)
                .normalize();
            this.normal.push(this.v.x, this.v.y, this.v.z);
            this.color.push(color[0], color[1], color[2]);
            this.emit.push(emit);
            this.skin.push(this.wearing);
        }
        if (flat !== geometry) flat.dispose();
        geometry.dispose();
    }

    /** A box centred at (x, y, z), turned `yaw` about the vertical. */
    box(
        x: number,
        y: number,
        z: number,
        sx: number,
        sy: number,
        sz: number,
        yaw: number,
        color: Rgb,
        emit = 0
    ) {
        this.matrix.makeRotationY(yaw).setPosition(x, y, z);
        this.add(new THREE.BoxGeometry(sx, sy, sz), this.matrix, color, emit);
    }

    build() {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute(
            "position",
            new THREE.Float32BufferAttribute(this.position, 3)
        );
        geometry.setAttribute(
            "normal",
            new THREE.Float32BufferAttribute(this.normal, 3)
        );
        geometry.setAttribute(
            "color",
            new THREE.Float32BufferAttribute(this.color, 3)
        );
        geometry.setAttribute(
            "emit",
            new THREE.Float32BufferAttribute(this.emit, 1)
        );
        geometry.setAttribute(
            "skin",
            new THREE.Float32BufferAttribute(this.skin, 1)
        );
        return geometry;
    }
}

const ORANGE: Rgb = [1.0, 0.42, 0.12];
const RED: Rgb = [0.86, 0.22, 0.12];
const YELLOW: Rgb = [1.0, 0.88, 0.34];
const IRON: Rgb = [0.1, 0.28, 0.2];
const BLUE: Rgb = [0.07, 0.13, 0.4];
const DEEP: Rgb = [0.05, 0.07, 0.16];
/** The furniture's colours, from the canvas. */
const MARBLE: Rgb = [0.72, 0.92, 0.74];
const FRAME: Rgb = [0.78, 0.3, 0.1];
const SEAT: Rgb = [0.98, 0.72, 0.26];
const CAST_IRON: Rgb = [0.05, 0.1, 0.08];

/** Pieces either keep their own colour (painted with brush relief) or wear a patch of the canvas. */
const SKIN = { colour: 0, awning: 1, floor: 2, pier: 3 };

function propMaterial(
    paint: Paint,
    tintAttribute?: string,
    /** False for things that move about or that the canvas no longer shows (furniture). */
    projected = true
) {
    return paintMaterial(
        Fn(() => {
            const base = attribute("color", "vec3");
            const albedo = tintAttribute
                ? base.mul(attribute(tintAttribute, "vec3"))
                : base;
            const emit = attribute("emit", "float");
            const skin = attribute("skin", "float");
            const at = surfacePlane(positionWorld, normalWorld).mul(0.42);
            const lamp = paint.warmth(positionWorld, normalWorld);
            const light = smoothstep(0.0, 0.8, lamp);
            const relief = paint.relief(at.mul(1.6));
            // Own colour: the night/gaslight palette, textured by real strokes.
            const plain = paint.shade(albedo, lamp).mul(relief);
            // A patch of the canvas, a little dimmer where the lamps do not reach.
            const awning = paint
                .brush("awning", at)
                .mul(light.mul(0.5).add(0.55));
            const floor = paint
                .brush("floor", at.mul(1.5))
                .mul(light.mul(0.55).add(0.5));
            const pier = paint.brush("pier", at.mul(1.4)).mul(base.mul(1.6));
            const is = (id: number) =>
                step(id - 0.5, skin).mul(step(skin, id + 0.5));
            const painted = plain
                .mul(is(SKIN.colour))
                .add(awning.mul(is(SKIN.awning)))
                .add(floor.mul(is(SKIN.floor)))
                .add(pier.mul(is(SKIN.pier)));
            const glow = albedo.mul(relief.mul(0.5).add(0.5));
            // Things that give light keep most of it through the haze.
            const own = mix(
                paint.haze(painted),
                mix(paint.haze(glow), glow, 0.6),
                emit
            );
            return projected ? paint.canvas(own) : own;
        })()
    );
}

export function createTerrace(
    geo: Geo,
    terrain: Terrain,
    paint: Paint,
    collider: Collider,
    /** Tables and chairs placed by others (the cafés' interiors). */
    furniture?: {
        tables: Array<{ x: number; z: number; y: number; turn: number }>;
        chairs: Array<{ x: number; z: number; y: number; turn: number }>;
    }
) {
    const group = new THREE.Group();
    group.name = "Terrace";
    const disposables: Array<{ dispose(): void }> = [];
    /** Things the easel's depth map must not see (they move, or only glow). */
    const unseen: THREE.Object3D[] = [];
    const yaw = Math.atan2(ALONG.x, ALONG.y); // turns local +z along the café front
    const floor = terrain.height(front(10, 2.5).x, front(10, 2.5).y);
    const batch = new Batch();

    /** A box given in café-front coordinates: s along, t out, y up from the square. */
    const piece = (
        s: number,
        t: number,
        y: number,
        along: number,
        out: number,
        high: number,
        color: Rgb,
        emit = 0
    ) => {
        const p = front(s, t);
        batch.box(p.x, floor + y, p.y, out, high, along, yaw, color, emit);
    };

    // ---- the terrace floor: orange boards with a red border ----
    const midS = (PLATFORM.s0 + PLATFORM.s1) / 2;
    const lenS = PLATFORM.s1 - PLATFORM.s0;
    batch.wearing = SKIN.floor;
    piece(
        midS,
        PLATFORM.depth / 2,
        PLATFORM.lift / 2,
        lenS,
        PLATFORM.depth,
        PLATFORM.lift,
        ORANGE
    );
    batch.wearing = SKIN.colour;
    piece(
        PLATFORM.s0 - 0.09,
        PLATFORM.depth / 2,
        PLATFORM.lift / 2,
        0.18,
        PLATFORM.depth + 0.2,
        PLATFORM.lift + 0.02,
        RED
    );
    piece(
        midS,
        PLATFORM.depth + 0.09,
        PLATFORM.lift / 2,
        lenS,
        0.18,
        PLATFORM.lift + 0.02,
        RED
    );

    // ---- the awning: a sloping yellow sheet, lit from below ----
    {
        batch.wearing = SKIN.awning;
        const p = front((AWNING.s0 + AWNING.s1) / 2, AWNING.depth / 2 + 0.1);
        const slope = Math.atan2(AWNING.high - AWNING.low, AWNING.depth);
        const sheet = new THREE.BoxGeometry(
            Math.hypot(AWNING.depth, AWNING.high - AWNING.low),
            0.05,
            AWNING.s1 - AWNING.s0
        );
        // Local +x runs out from the wall (downhill).
        const matrix = new THREE.Matrix4()
            .makeRotationY(Math.atan2(-OUT.y, OUT.x))
            .multiply(new THREE.Matrix4().makeRotationZ(-slope))
            .setPosition(p.x, floor + (AWNING.high + AWNING.low) / 2, p.y);
        batch.add(sheet, matrix, YELLOW, 0.12);
        // The valance hanging from its outer edge.
        piece(
            (AWNING.s0 + AWNING.s1) / 2,
            AWNING.depth + 0.1,
            AWNING.low - 0.1,
            AWNING.s1 - AWNING.s0,
            0.04,
            0.22,
            YELLOW,
            0.1
        );
        batch.wearing = SKIN.colour;
        // Iron stays from the wall down to the outer edge.
        for (const s of [AWNING.s0 + 0.12, 6.1, 8.7, AWNING.s1 - 0.12]) {
            const a = front(s, 0.05);
            const b = front(s, AWNING.depth + 0.1);
            const from = new THREE.Vector3(a.x, floor + 4.5, a.y);
            const to = new THREE.Vector3(b.x, floor + AWNING.low + 0.05, b.y);
            const rod = new THREE.CylinderGeometry(
                0.022,
                0.022,
                from.distanceTo(to),
                4
            );
            const m = new THREE.Matrix4()
                .makeRotationFromQuaternion(
                    new THREE.Quaternion().setFromUnitVectors(
                        new THREE.Vector3(0, 1, 0),
                        to.clone().sub(from).normalize()
                    )
                )
                .setPosition(from.clone().add(to).multiplyScalar(0.5));
            batch.add(rod, m, IRON);
        }
    }

    // ---- the balcony over the awning ----
    {
        const mid = (AWNING.s0 + AWNING.s1) / 2;
        const len = AWNING.s1 - AWNING.s0;
        piece(mid, 0.78, 4.45, len, 0.05, 0.05, IRON);
        for (let s = AWNING.s0; s <= AWNING.s1 + 0.05; s += 0.3)
            piece(s, 0.78, 3.98, 0.03, 0.03, 0.92, IRON);
    }

    // ---- the gas lantern on the end of its iron bracket ----
    {
        const wall = front(LANTERN_S, 0);
        const RUST: Rgb = [0.9, 0.42, 0.14];
        piece(LANTERN_S, 0.62, LANTERN_Y - 0.24, 0.04, 1.24, 0.04, RUST, 0.4);
        batch.box(
            wall.x,
            floor + LANTERN_Y - 0.1,
            wall.y,
            0.08,
            0.5,
            0.08,
            yaw,
            RUST,
            0.4
        );
        // A curl of iron under the arm, as painted.
        piece(LANTERN_S, 0.9, LANTERN_Y - 0.42, 0.03, 0.03, 0.36, RUST, 0.4);
        batch.box(
            LANTERN.x,
            floor + LANTERN_Y,
            LANTERN.y,
            0.22,
            0.34,
            0.22,
            yaw,
            [1.0, 0.96, 0.66],
            1
        );
        batch.box(
            LANTERN.x,
            floor + LANTERN_Y + 0.21,
            LANTERN.y,
            0.3,
            0.05,
            0.3,
            yaw,
            IRON
        );
        batch.box(
            LANTERN.x,
            floor + LANTERN_Y - 0.19,
            LANTERN.y,
            0.16,
            0.04,
            0.16,
            yaw,
            IRON
        );
    }

    // ---- the left foreground: the corner shop's lit doorway framed in red
    // (a real door: the apothecary is behind it, see heroRooms), the blue
    // pier beside it, and the dark lintel over both ----
    {
        const WIN = {
            s0: SHOP_DOOR.s0,
            s1: SHOP_DOOR.s1,
            y1: SHOP_DOOR.height,
        };
        const winMid = (WIN.s0 + WIN.s1) / 2;
        const winLen = WIN.s1 - WIN.s0;
        batch.wearing = SKIN.colour;
        // The red frame: two posts and a head, and a glazed fanlight above.
        for (const s of [WIN.s0 - 0.05, WIN.s1 + 0.05])
            piece(s, 0.06, WIN.y1 / 2, 0.1, 0.16, WIN.y1 + 0.1, RED, 0.5);
        piece(winMid, 0.06, WIN.y1 + 0.05, winLen + 0.2, 0.16, 0.1, RED, 0.5);
        piece(
            winMid,
            0.02,
            WIN.y1 + 0.32,
            winLen,
            0.06,
            0.42,
            [0.82, 0.92, 0.36],
            0.9
        );
        piece(winMid, 0.06, WIN.y1 + 0.56, winLen + 0.2, 0.16, 0.08, RED, 0.5);
        // The door leaf, folded back against the inside of the reveal.
        piece(
            WIN.s1 - 0.04,
            -0.55,
            WIN.y1 / 2,
            0.05,
            0.75,
            WIN.y1 - 0.1,
            RED,
            0.3
        );
        // The pier and lintel wear the painting's own blue pier; the colour
        // here only says how dark each piece is.
        batch.wearing = SKIN.pier;
        const pierMid = (PIER.s0 + PIER.s1) / 2;
        const pierLen = PIER.s1 - PIER.s0;
        piece(
            pierMid,
            0.13,
            PIER.top / 2,
            pierLen,
            0.26,
            PIER.top,
            [0.62, 0.62, 0.62]
        );
        piece(
            pierMid - 0.12,
            0.27,
            PIER.top / 2 - 0.1,
            pierLen * 0.45,
            0.04,
            PIER.top - 0.5,
            [0.22, 0.22, 0.26]
        );
        const lintelMid = (WIN.s0 - 0.5 + PIER.s1 + 0.12) / 2;
        const lintelLen = PIER.s1 + 0.12 - (WIN.s0 - 0.5);
        piece(
            lintelMid,
            0.22,
            Math.max(PIER.top, WIN.y1 + 0.6) + 0.13,
            lintelLen,
            0.44,
            0.26,
            [0.3, 0.3, 0.36]
        );
        piece(
            lintelMid,
            0.29,
            Math.max(PIER.top, WIN.y1 + 0.6) + 0.31,
            lintelLen + 0.14,
            0.58,
            0.1,
            [0.5, 0.5, 0.62]
        );
        batch.wearing = SKIN.colour;
    }

    // ---- the lit shop across the street, on the corner house ----
    {
        const mid = (SHOP.x0 + SHOP.x1) / 2;
        const len = SHOP.x1 - SHOP.x0;
        const z = SHOP.z - 0.06;
        batch.box(
            mid,
            floor + 1.7,
            z,
            len + 0.1,
            3.4,
            0.1,
            0,
            [0.05, 0.12, 0.11]
        );
        // From the corner inwards: a red and yellow post, a yellow pane, the green window, yellow again.
        batch.box(
            SHOP.x1 - 0.2,
            floor + 1.45,
            z - 0.05,
            0.28,
            2.3,
            0.08,
            0,
            [0.95, 0.4, 0.14],
            0.9
        );
        batch.box(
            SHOP.x1 - 0.75,
            floor + 1.5,
            z - 0.05,
            0.62,
            2.0,
            0.08,
            0,
            [1.0, 0.84, 0.26],
            0.92
        );
        batch.box(
            SHOP.x1 - 1.95,
            floor + 1.5,
            z - 0.05,
            1.6,
            2.0,
            0.08,
            0,
            [0.5, 0.8, 0.36],
            0.9
        );
        batch.box(
            SHOP.x1 - 2.98,
            floor + 1.5,
            z - 0.05,
            0.36,
            2.0,
            0.08,
            0,
            [1.0, 0.84, 0.26],
            0.92
        );
        for (const x of [SHOP.x1 - 1.45, SHOP.x1 - 1.95, SHOP.x1 - 2.45])
            batch.box(
                x,
                floor + 1.5,
                z - 0.1,
                0.07,
                2.0,
                0.06,
                0,
                [0.05, 0.12, 0.11]
            );
        batch.box(
            mid,
            floor + 2.75,
            z - 0.3,
            len + 0.5,
            0.2,
            0.7,
            0,
            [0.03, 0.07, 0.07]
        );
        batch.box(
            mid,
            floor + 0.22,
            z - 0.06,
            len + 0.1,
            0.44,
            0.1,
            0,
            [0.03, 0.07, 0.07]
        );
    }

    // ---- little terraces around town, in the spirit of the painting's own:
    // under some of the street lanterns a yellow awning hangs over a couple
    // of café tables. Only where the street is wide enough to walk past. ----
    const terraces: Array<{ x: number; z: number; nx: number; nz: number }> =
        [];
    {
        let pick = 3;
        for (const [x, z, y, nx, nz] of geo.lamps) {
            pick = (Math.imul(pick, 1103515245) + 12345) >>> 0;
            if (pick / 4294967296 > 0.3) continue;
            if (Math.hypot(x - LANTERN.x, z - LANTERN.y) < 55) continue;
            if (collider.raycast(x, z, nx, nz, 7) < 6.2) continue;
            if (terraces.some((t) => Math.hypot(t.x - x, t.z - z) < 22))
                continue;
            terraces.push({ x, z, nx, nz });
            const turn = Math.atan2(-nz, nx); // local +z along the wall, +x out of it
            const WIDTH = 4.2;
            const DEPTH = 1.7;
            const top = y - 0.75;
            batch.wearing = SKIN.awning;
            batch.box(
                x + nx * (DEPTH / 2 - 0.5),
                top,
                z + nz * (DEPTH / 2 - 0.5),
                DEPTH,
                0.06,
                WIDTH,
                turn,
                YELLOW,
                0.12
            );
            batch.box(
                x + nx * (DEPTH - 0.5),
                top - 0.14,
                z + nz * (DEPTH - 0.5),
                0.04,
                0.28,
                WIDTH,
                turn,
                YELLOW,
                0.1
            );
            batch.wearing = SKIN.colour;
            for (const side of [-1, 1])
                batch.box(
                    x + nx * (DEPTH - 0.55) - nz * side * (WIDTH / 2 - 0.08),
                    top - 1.35,
                    z + nz * (DEPTH - 0.55) + nx * side * (WIDTH / 2 - 0.08),
                    0.05,
                    2.7,
                    0.05,
                    turn,
                    IRON
                );
        }
    }

    const propsGeometry = batch.build();
    const props = new THREE.Mesh(propsGeometry, propMaterial(paint));
    props.matrixAutoUpdate = false;
    group.add(props);
    disposables.push(propsGeometry, props.material as THREE.Material);

    // ---- furniture: every café terrace mapped around the square, instanced ----
    const tables: Array<{ x: number; z: number; y: number; turn: number }> = [];
    const chairs: Array<{ x: number; z: number; y: number; turn: number }> = [];
    let seed = 7;
    const random = () => {
        seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
        return seed / 4294967296;
    };
    const seat = (x: number, z: number, y: number, count: number) => {
        tables.push({ x, z, y, turn: random() * 6.28 });
        const start = random() * 6.28;
        for (let i = 0; i < count; i++) {
            const angle =
                start + (i * Math.PI * 2) / count + (random() - 0.5) * 0.5;
            chairs.push({
                x: x + Math.cos(angle) * 0.72,
                z: z + Math.sin(angle) * 0.72,
                y,
                // The chair's back faces away from the table.
                turn: Math.atan2(Math.cos(angle), Math.sin(angle)),
            });
        }
    };
    // The painting's own terrace. The tables and chairs Van Gogh painted
    // stand where he painted them: each foot, read off the canvas, is
    // followed from the easel down to the boards or the cobbles (the canvas
    // itself has had them painted out, see build-textures.cjs). Further back,
    // beyond what the canvas shows, two files of tables fill the terrace.
    const heroChairs: number[] = [];
    /** The first hero chairs are the painted (empty) ones, then the patrons'. */
    let paintedEmpty = 0;
    const PATRON_CHAIRS = 8;
    const heroTables: Array<{
        x: number;
        z: number;
        y: number;
        turn: number;
        scale: THREE.Vector3;
    }> = [];
    {
        const forward = EASEL.target.clone().sub(EASEL.position).normalize();
        const right = forward
            .clone()
            .cross(new THREE.Vector3(0, 1, 0))
            .normalize();
        const upward = right.clone().cross(forward);
        const tanY = Math.tan((EASEL.fov * Math.PI) / 360);
        const tanX = tanY * PAINTING_ASPECT;
        const ray = new THREE.Vector3();
        /** Where a point of the canvas (percent) meets the floor, and how high that floor is. */
        const onFloor = (u: number, v: number) => {
            ray.copy(forward)
                .addScaledVector(right, (u / 50 - 1) * tanX)
                .addScaledVector(upward, (1 - v / 50) * tanY);
            let y = floor;
            let x = 0;
            let z = 0;
            for (let pass = 0; pass < 3; pass++) {
                const depth = (y - EASEL.position.y) / ray.y;
                x = EASEL.position.x + ray.x * depth;
                z = EASEL.position.z + ray.z * depth;
                const s = (x - FRONT_A.x) * ALONG.x + (z - FRONT_A.y) * ALONG.y;
                const t = (x - FRONT_A.x) * OUT.x + (z - FRONT_A.y) * OUT.y;
                y =
                    s > PLATFORM.s0 && s < PLATFORM.s1 && t < PLATFORM.depth
                        ? floor + PLATFORM.lift
                        : terrain.height(x, z);
            }
            return { x, z, y };
        };
        // Feet of the painted tables, and the width of each top (percent).
        const PAINTED_TABLES: Record<string, [number, number, number]> = {
            frontLeft: [24.5, 82.5, 6],
            front: [44.5, 83.5, 12],
            byTheWall: [28.5, 75.8, 7],
            middle: [48.5, 72.5, 9],
            back: [34, 70, 5.5],
            farBack: [38, 67, 4],
            street: [69.5, 77.5, 14],
            streetBack: [63.5, 72.5, 8],
            edge: [58.5, 68.5, 6],
            edgeFar: [56.5, 64.5, 3],
        };
        // Feet of the painted chairs, and the table each one faces.
        const PAINTED_CHAIRS: Array<[number, number, string]> = [
            [35, 82.5, "front"],
            [54.5, 82.5, "front"],
            [63.5, 79, "street"],
            [60, 71.5, "streetBack"],
            [24.5, 75.8, "byTheWall"],
            [53, 72.5, "middle"],
        ];
        const placed: Record<string, { x: number; z: number; y: number }> = {};
        for (const [name, [u, v, width]] of Object.entries(PAINTED_TABLES)) {
            const at = onFloor(u, v);
            placed[name] = at;
            // The top as wide as painted, within what a café table can be.
            const depth = Math.hypot(
                at.x - EASEL.position.x,
                at.z - EASEL.position.z
            );
            const radius = THREE.MathUtils.clamp(
                (width / 100) * tanX * depth,
                0.26,
                0.36
            );
            heroTables.push({
                ...at,
                turn: random() * 6.28,
                scale: new THREE.Vector3(radius / 0.4, 0.86, radius / 0.4),
            });
        }
        const chairAt = (
            x: number,
            z: number,
            y: number,
            table: { x: number; z: number }
        ) =>
            chairs.push({
                x,
                z,
                y,
                // The chair's back faces away from its table.
                turn: Math.atan2(x - table.x, z - table.z),
            });
        const before = chairs.length;
        paintedEmpty = PAINTED_CHAIRS.length;
        for (const [u, v, name] of PAINTED_CHAIRS) {
            const at = onFloor(u, v);
            chairAt(at.x, at.z, at.y, placed[name]);
        }
        // The patrons' chairs: around the tables behind the front ones, on
        // the side away from the easel, where the painting seats its people.
        for (const name of ["middle", "back", "farBack", "edge"]) {
            const table = placed[name];
            const away = Math.atan2(
                table.z - EASEL.position.z,
                table.x - EASEL.position.x
            );
            for (const offset of [-0.9, 0.9]) {
                const angle = away + offset + (random() - 0.5) * 0.3;
                chairAt(
                    table.x + Math.cos(angle) * 0.62,
                    table.z + Math.sin(angle) * 0.62,
                    table.y,
                    table
                );
            }
        }
        // Beyond the painted ones, the rest of the terrace.
        for (const t of [0.72, 1.82])
            for (let s = 11.6; s < PLATFORM.s1 - 0.8; s += 1.95) {
                if (random() < 0.1) continue;
                const p = front(
                    s + (random() - 0.5) * 0.3,
                    t + (random() - 0.5) * 0.16
                );
                seat(
                    p.x,
                    p.y,
                    floor + PLATFORM.lift,
                    2 + (random() < 0.4 ? 1 : 0)
                );
            }
        for (const s of [11.6, 14.4, 17.6]) {
            const p = front(s, PLATFORM.depth + 0.75 + random() * 0.3);
            seat(p.x, p.y, terrain.height(p.x, p.y), 2);
        }
        for (let i = before; i < chairs.length; i++) heroChairs.push(i);
    }
    tables.push(...heroTables);
    // The other terraces OpenStreetMap knows about.
    for (const ring of geo.seating) {
        const xs = ring.map((p) => p[0]);
        const zs = ring.map((p) => p[1]);
        const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
        const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
        if (Math.hypot(cx - 12, cz - 15) < 14) continue; // the café itself, done above
        for (let x = Math.min(...xs) + 0.9; x < Math.max(...xs) - 0.5; x += 2.2)
            for (
                let z = Math.min(...zs) + 0.9;
                z < Math.max(...zs) - 0.5;
                z += 2.2
            )
                seat(x, z, terrain.height(x, z), 2);
    }

    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    if (furniture) {
        tables.push(...furniture.tables);
        chairs.push(...furniture.chairs);
    }
    for (const t of terraces)
        for (const side of [-1.1, 1.1]) {
            const x = t.x + t.nx * 0.45 - t.nz * side;
            const z = t.z + t.nz * 0.45 + t.nx * side;
            seat(x, z, terrain.height(x, z), 2);
        }
    const place = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const instanced = (
        name: string,
        build: (b: Batch) => void,
        items: Array<{
            x: number;
            z: number;
            y: number;
            turn: number;
            scale?: THREE.Vector3;
            tint?: Rgb;
        }>,
        tinted = false,
        projected = true
    ) => {
        const b = new Batch();
        build(b);
        const geometry = b.build();
        if (tinted) {
            const tints = new Float32Array(items.length * 3);
            items.forEach((item, i) =>
                tints.set(item.tint || [1, 1, 1], i * 3)
            );
            geometry.setAttribute(
                "tintI",
                new THREE.InstancedBufferAttribute(tints, 3)
            );
        }
        const material = propMaterial(
            paint,
            tinted ? "tintI" : undefined,
            projected
        );
        const mesh = new THREE.InstancedMesh(geometry, material, items.length);
        items.forEach((item, i) => {
            quaternion.setFromAxisAngle(up, item.turn);
            place.set(item.x, item.y, item.z);
            matrix.compose(place, quaternion, item.scale || one);
            mesh.setMatrixAt(i, matrix);
        });
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        mesh.name = name;
        group.add(mesh);
        disposables.push(geometry, material);
        return mesh;
    };

    // The café's furniture, as Van Gogh painted it: round marble-topped
    // tables, pale green under the gaslight, on a thin dark iron foot; and
    // bentwood chairs, an orange frame with a hooped back and a yellow seat.
    // Real 3D, wearing its own colours (the canvas has it painted out).
    instanced(
        "Tables",
        (b) => {
            b.add(
                new THREE.CylinderGeometry(0.4, 0.4, 0.045, 14),
                new THREE.Matrix4().setPosition(0, 0.74, 0),
                MARBLE,
                0.22
            );
            b.add(
                new THREE.CylinderGeometry(0.36, 0.34, 0.035, 10),
                new THREE.Matrix4().setPosition(0, 0.705, 0),
                CAST_IRON
            );
            b.add(
                new THREE.CylinderGeometry(0.022, 0.03, 0.66, 6),
                new THREE.Matrix4().setPosition(0, 0.37, 0),
                CAST_IRON
            );
            // Three feet, curving out and down to the floor.
            for (let i = 0; i < 3; i++) {
                const a = (i * Math.PI * 2) / 3;
                const curve = new THREE.QuadraticBezierCurve3(
                    new THREE.Vector3(0, 0.12, 0),
                    new THREE.Vector3(
                        Math.cos(a) * 0.12,
                        0.08,
                        Math.sin(a) * 0.12
                    ),
                    new THREE.Vector3(
                        Math.cos(a) * 0.24,
                        0.01,
                        Math.sin(a) * 0.24
                    )
                );
                b.add(
                    new THREE.TubeGeometry(curve, 4, 0.018, 3),
                    new THREE.Matrix4(),
                    CAST_IRON
                );
            }
        },
        tables,
        false,
        false
    );
    instanced(
        "Chairs",
        (b) => {
            // Local +z is the back of the chair.
            b.add(
                new THREE.CylinderGeometry(0.2, 0.19, 0.04, 10),
                new THREE.Matrix4().setPosition(0, 0.45, 0.01),
                SEAT
            );
            b.add(
                new THREE.TorusGeometry(0.19, 0.016, 3, 10),
                new THREE.Matrix4()
                    .makeRotationX(Math.PI / 2)
                    .setPosition(0, 0.43, 0.01),
                FRAME
            );
            // Four legs, splayed a little.
            for (const [x, z] of [
                [-0.15, -0.14],
                [0.15, -0.14],
                [-0.14, 0.15],
                [0.14, 0.15],
            ]) {
                const leg = new THREE.Matrix4()
                    .makeRotationFromEuler(
                        new THREE.Euler(z * 0.35, 0, -x * 0.35)
                    )
                    .setPosition(x * 1.06, 0.22, z * 1.06);
                b.add(
                    new THREE.CylinderGeometry(0.02, 0.017, 0.45, 4),
                    leg,
                    FRAME
                );
            }
            // A ring between the legs, as bentwood chairs have.
            b.add(
                new THREE.TorusGeometry(0.155, 0.012, 3, 8),
                new THREE.Matrix4()
                    .makeRotationX(Math.PI / 2)
                    .setPosition(0, 0.17, 0.005),
                FRAME
            );
            // The back: two uprights that bend over into one hoop.
            const hoop = new THREE.CatmullRomCurve3([
                new THREE.Vector3(-0.16, 0.45, 0.16),
                new THREE.Vector3(-0.18, 0.68, 0.2),
                new THREE.Vector3(-0.13, 0.86, 0.22),
                new THREE.Vector3(0, 0.9, 0.23),
                new THREE.Vector3(0.13, 0.86, 0.22),
                new THREE.Vector3(0.18, 0.68, 0.2),
                new THREE.Vector3(0.16, 0.45, 0.16),
            ]);
            b.add(
                new THREE.TubeGeometry(hoop, 10, 0.022, 4),
                new THREE.Matrix4(),
                FRAME
            );
            const inner = new THREE.CatmullRomCurve3([
                new THREE.Vector3(-0.1, 0.56, 0.19),
                new THREE.Vector3(-0.11, 0.72, 0.21),
                new THREE.Vector3(0, 0.79, 0.22),
                new THREE.Vector3(0.11, 0.72, 0.21),
                new THREE.Vector3(0.1, 0.56, 0.19),
            ]);
            b.add(
                new THREE.TubeGeometry(inner, 6, 0.015, 3),
                new THREE.Matrix4(),
                FRAME
            );
        },
        chairs,
        false,
        false
    );

    // ---- where the painting's people are: real townsfolk stand there ----
    // The strollers' feet, read off the canvas and followed down to the
    // street from the easel, place real figures where Van Gogh painted them.
    // The patrons sit on the real terrace chairs; the waiter stands among them.
    const standing: Array<{
        x: number;
        y: number;
        z: number;
        heading: number;
        who?: string;
    }> = [];
    const seatedPatrons: Array<{
        x: number;
        y: number;
        z: number;
        heading: number;
    }> = [];
    {
        const forward = EASEL.target.clone().sub(EASEL.position).normalize();
        const right = forward.clone().cross(up).normalize();
        const upward = right.clone().cross(forward);
        const tanY = Math.tan((EASEL.fov * Math.PI) / 360);
        const tanX = tanY * PAINTING_ASPECT;
        const ray = new THREE.Vector3();
        const hit = new THREE.Vector3();
        const WHO: Record<string, string> = {
            manYellow: "lady-ochre",
            couple: "gentleman-bowler",
            womanRed: "lady-red",
            byTheDoor: "gentleman-top-hat",
        };
        for (const source of paint.brushes.cardSources) {
            if (source.kind !== "figure") continue;
            ray.copy(forward)
                .addScaledVector(right, (source.foot[0] * 2 - 1) * tanX)
                .addScaledVector(upward, (1 - source.foot[1] * 2) * tanY);
            let ground = floor;
            let depth = 0;
            for (let pass = 0; pass < 3; pass++) {
                depth = (ground - EASEL.position.y) / ray.y;
                hit.copy(EASEL.position).addScaledVector(ray, depth);
                ground = terrain.height(hit.x, hit.z);
            }
            // Turned three-quarters to the easel, as strollers are on the canvas.
            const heading =
                Math.atan2(EASEL.position.x - hit.x, EASEL.position.z - hit.z) +
                (random() - 0.5) * 1.2;
            standing.push({
                x: hit.x,
                y: ground,
                z: hit.z,
                heading,
                who: WHO[source.name],
            });
            if (source.name === "couple")
                standing.push({
                    x: hit.x + right.x * 0.55,
                    y: ground,
                    z: hit.z + right.z * 0.55,
                    heading: heading - 0.3,
                    who: "lady-blue",
                });
        }
        const waiter = front(11.8, 1.25);
        standing.push({
            x: waiter.x,
            y: floor + PLATFORM.lift,
            z: waiter.y,
            heading: Math.atan2(-OUT.x, -OUT.y) + 0.9,
            who: "waiter",
        });
        // The chairs Van Gogh painted empty stay empty; patrons fill the
        // ones behind (as he seats them) and some of the rest of the terrace.
        heroChairs.forEach((i, n) => {
            const chair = chairs[i];
            if (n < paintedEmpty) return;
            const patrons = n < paintedEmpty + PATRON_CHAIRS;
            if (random() < (patrons ? 0.15 : 0.5)) return;
            seatedPatrons.push({
                x: chair.x,
                y: chair.y,
                z: chair.z,
                heading: chair.turn + Math.PI,
            });
        });
    }

    // ---- every street lantern in town: one instanced mesh and one of glows ----
    const lanterns = geo.lamps
        .filter(([x, z]) => Math.hypot(x - LANTERN.x, z - LANTERN.y) >= 30)
        .map(([x, z, y, nx, nz]) => ({
            x,
            z,
            y,
            turn: Math.atan2(nx, nz), // local +z points out from the wall
        }));
    instanced(
        "Lanterns",
        (b) => {
            b.box(0, 0.26, -0.27, 0.03, 0.03, 0.56, 0, IRON);
            b.box(0, 0, 0, 0.22, 0.34, 0.22, 0, [1.0, 0.9, 0.55], 1);
            b.box(0, 0.2, 0, 0.28, 0.05, 0.28, 0, IRON);
        },
        lanterns
    );
    {
        const glowGeometry = new THREE.IcosahedronGeometry(1, 1);
        const glowMaterial = new THREE.MeshBasicNodeMaterial();
        glowMaterial.transparent = true;
        glowMaterial.depthWrite = false;
        glowMaterial.blending = THREE.AdditiveBlending;
        glowMaterial.fog = false;
        // Brightest where the sphere faces us: a soft round halo from any side.
        const facing = dot(normalView, positionView.normalize().negate()).max(
            0.0
        );
        glowMaterial.colorNode = vec3(1.0, 0.74, 0.26)
            .mul(pow(facing, 3.2))
            .mul(0.34)
            .mul(
                smoothstep(1.2, 3.0, positionWorld.sub(cameraPosition).length())
            );
        // The painting has its own light: no halos where the easel looks.
        const glows = lanterns
            .filter(
                (lamp) =>
                    Math.hypot(lamp.x - LANTERN.x, lamp.z - LANTERN.y) >= 80
            )
            .map((lamp) => ({ ...lamp, r: 0.95 }));
        const mesh = new THREE.InstancedMesh(
            glowGeometry,
            glowMaterial,
            glows.length
        );
        glows.forEach((glow, i) => {
            place.set(glow.x, glow.y, glow.z);
            matrix.compose(
                place,
                quaternion.identity(),
                new THREE.Vector3(glow.r, glow.r, glow.r)
            );
            mesh.setMatrixAt(i, matrix);
        });
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        mesh.name = "LanternGlows";
        mesh.renderOrder = 5;
        group.add(mesh);
        unseen.push(mesh);
        disposables.push(glowGeometry, glowMaterial);
    }

    // The terrace's furniture is waist-high clutter; only the blue pier
    // blocks the way (the shop door beside it is open).
    {
        const a = front(PIER.s0, 0.3);
        const b = front(PIER.s1, 0.3);
        const wa = front(PIER.s0, 0);
        collider.add(a.x, a.y, b.x, b.y);
        collider.add(wa.x, wa.y, a.x, a.y);
    }
    void hash11;

    return {
        group,
        unseen,
        /** Every chair in town, for sitting on. */
        chairs,
        counts: { tables: tables.length, chairs: chairs.length },
        /** Where the painting's people stand and sit, for the townsfolk. */
        people: { standing, seated: seatedPatrons },
        update(_dt: number, _camera: THREE.Camera) {},
        dispose() {
            disposables.forEach((item) => item.dispose());
        },
    };
}
