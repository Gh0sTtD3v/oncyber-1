// tokens-ok-file: paint for a 3D scene, not interface colours.
// The van, inside and out, and the roadside camp around it. Everything is
// made here from simple shapes and the look's one surface material.
//
// Axes: the van runs along z, its cab at -z and its open back doors at +z;
// x = +1 is its right side, where the sliding door stands open.
import * as THREE from "three/webgpu";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import {
    color,
    float,
    mix,
    normalWorld,
    positionWorld,
    smoothstep,
} from "three/tsl";
import { inkGroup } from "@oncyber/kit-look/webgpu";
import { mat } from "./material.ts";
import {
    PAINT,
    boltTexture,
    glassTexture,
    mapTexture,
    plateTexture,
    posterTexture,
    screenTexture,
} from "./paint.ts";

type V3 = [number, number, number];

export interface Van {
    root: THREE.Group;
    /** Points people use: seats, the keyboard, the lamp, the camp. */
    spots: Record<string, THREE.Vector3>;
    /** Things people hold. */
    props: Record<string, THREE.Object3D>;
    /** The interior lamp, which sways. */
    lamp: THREE.Object3D;
    lampLight: THREE.PointLight;
    fireLight: THREE.PointLight;
    flames: THREE.Object3D[];
    update(t: number): void;
    /** Takes the van and the camp out of the scene and frees them. */
    dispose(): void;
}

function mesh(
    geometry: THREE.BufferGeometry,
    material: THREE.Material | THREE.Material[],
    at: V3 = [0, 0, 0],
    parent?: THREE.Object3D
) {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(...at);
    m.castShadow = true;
    m.receiveShadow = true;
    parent?.add(m);
    return m;
}
const box = (
    size: V3,
    at: V3,
    material: THREE.Material | THREE.Material[],
    parent: THREE.Object3D,
    radius = 0
) =>
    mesh(
        radius
            ? new RoundedBoxGeometry(...size, 3, radius)
            : new THREE.BoxGeometry(...size),
        material,
        at,
        parent
    );

/** A wall slab: `inside` on the face toward the van's middle, `outside` on the rest. */
function slab(
    size: V3,
    at: V3,
    inward: "+x" | "-x" | "+z" | "-z" | "+y" | "-y",
    inside: THREE.Material,
    outside: THREE.Material,
    parent: THREE.Object3D
) {
    const order = ["+x", "-x", "+y", "-y", "+z", "-z"];
    const mats = order.map((f) => (f === inward ? inside : outside));
    return box(size, at, mats, parent);
}

const FLOOR = 0.62;
const ROOF = 2.5;
const HALF = 1.05;
const T = 0.07;
const FRONT = -1.2; // the partition behind the cab
const BACK = 2.45;

export { mat };

export function buildVan(scene: THREE.Scene): Van {
    const root = new THREE.Group();
    scene.add(root);
    const spots: Record<string, THREE.Vector3> = {};
    const props: Record<string, THREE.Object3D> = {};

    const wall = mat(PAINT.wallBlue, {
        pattern: "ribs",
        patternColor: PAINT.wallRib,
        scale: 3.2,
        grain: 0.45,
    });
    const ceiling = mat(PAINT.ceiling, {
        pattern: "ribs",
        patternColor: PAINT.ceilingRib,
        scale: 2.2,
    });
    const cream = mat(PAINT.cream, { grain: 0.3 });
    const body = mat(PAINT.body, { grain: 0.3 });
    const stripe = mat(PAINT.stripe);
    const trim = mat(PAINT.trim, { grain: 0.15 });
    const glass = mat(0xffffff, { map: glassTexture(), glow: 0.15, grain: 0 });
    const black = mat(PAINT.black, { grain: 0.2 });

    // ------------------------------------------------------------ shell
    // Two-tone outside: red below the waist, cream above; blue within.
    const WAIST = 1.45;
    const side = (
        x: number,
        inward: "+x" | "-x",
        z0: number,
        z1: number,
        y0: number,
        y1: number,
        outside: THREE.Material
    ) =>
        slab(
            [T, y1 - y0, z1 - z0],
            [x, (y0 + y1) / 2, (z0 + z1) / 2],
            inward,
            wall,
            outside,
            root
        );
    // Left wall, with a window between z 0.3 and 1.3.
    const LX = -HALF + T / 2;
    side(LX, "+x", FRONT, BACK, 0.45, WAIST, body);
    side(LX, "+x", FRONT, 0.3, WAIST, ROOF, cream);
    side(LX, "+x", 1.3, BACK, WAIST, ROOF, cream);
    side(LX, "+x", 0.3, 1.3, WAIST, 1.55, cream);
    side(LX, "+x", 0.3, 1.3, 2.05, ROOF, cream);
    box([0.02, 0.5, 1.0], [-HALF + 0.01, 1.8, 0.8], glass, root);
    // Right wall, with the sliding door's opening between z -0.35 and 0.95.
    const RX = HALF - T / 2;
    side(RX, "-x", FRONT, -0.35, 0.45, WAIST, body);
    side(RX, "-x", 0.95, BACK, 0.45, WAIST, body);
    side(RX, "-x", FRONT, -0.35, WAIST, ROOF, cream);
    side(RX, "-x", 0.95, BACK, WAIST, ROOF, cream);
    side(RX, "-x", -0.35, 0.95, 2.3, ROOF, cream);
    // Floor and roof.
    slab(
        [2 * HALF - 0.012, 0.17, BACK - FRONT],
        [0, FLOOR - 0.085, (FRONT + BACK) / 2],
        "+y",
        mat(PAINT.floor, {
            pattern: "planks",
            patternColor: PAINT.floorDark,
            scale: 5,
            grain: 0.5,
        }),
        body,
        root
    );
    slab(
        [2 * HALF + 0.04, 0.12, BACK - FRONT + 0.04],
        [0, ROOF + 0.02, (FRONT + BACK) / 2],
        "-y",
        ceiling,
        cream,
        root
    );
    // Roof ribs inside.
    for (let z = FRONT + 0.5; z < BACK; z += 0.9)
        box(
            [2 * HALF - 0.1, 0.05, 0.08],
            [0, ROOF - 0.06, z],
            mat(PAINT.ceilingRib),
            root
        );
    // The partition, with two windows into the cab.
    const PZ = FRONT + T / 2;
    const part = (x0: number, x1: number, y0: number, y1: number) =>
        slab(
            [x1 - x0, y1 - y0, T],
            [(x0 + x1) / 2, (y0 + y1) / 2, PZ],
            "+z",
            wall,
            black,
            root
        );
    part(-HALF, HALF, FLOOR, 1.5);
    part(-HALF, HALF, 2.0, ROOF);
    part(-HALF, -0.8, 1.5, 2.0);
    part(-0.12, 0.12, 1.5, 2.0);
    part(0.8, HALF, 1.5, 2.0);
    for (const x of [-0.46, 0.46]) {
        box([0.68, 0.5, 0.02], [x, 1.75, PZ + 0.02], glass, root);
        // A rounded frame, as the reference's windows have.
        const frame = new THREE.Mesh(
            new THREE.TorusGeometry(0.01, 0.025, 6, 4),
            trim
        );
        frame.visible = false;
        root.add(frame);
    }
    // A shelf ledge along both walls at window height.
    box(
        [0.12, 0.05, BACK - FRONT - 0.2],
        [-HALF + 0.12, 1.42, (FRONT + BACK) / 2],
        mat(PAINT.wallRib),
        root
    );

    // Rear frame (the doors are open).
    for (const x of [-HALF + 0.06, HALF - 0.06])
        box(
            [0.12, ROOF - 0.45, 0.1],
            [x, (ROOF + 0.45) / 2, BACK],
            cream,
            root
        );
    box([2 * HALF, 0.22, 0.1], [0, ROOF - 0.08, BACK], cream, root);
    box([2 * HALF + 0.1, 0.16, 0.18], [0, 0.42, BACK + 0.06], trim, root, 0.05); // bumper
    // Rear doors, swung out.
    for (const s of [-1, 1]) {
        const hinge = new THREE.Group();
        hinge.position.set(s * HALF, 0, BACK + 0.06);
        hinge.rotation.y = s * 1.75;
        root.add(hinge);
        const w = HALF;
        slab(
            [w, 1.0, 0.06],
            [(-s * w) / 2, 0.95, 0],
            "-z",
            mat(PAINT.wallBlue),
            body,
            hinge
        );
        slab(
            [w, 1.0, 0.06],
            [(-s * w) / 2, 1.95, 0],
            "-z",
            mat(PAINT.wallBlue),
            cream,
            hinge
        );
        box([w - 0.25, 0.42, 0.075], [(-s * w) / 2, 1.95, 0], glass, hinge);
        box([0.06, 0.05, 0.08], [-s * (w - 0.15), 1.3, 0.05], trim, hinge);
    }
    // Sliding door, run back along the right side.
    const door = new THREE.Group();
    door.position.set(HALF + 0.07, 0, 1.35);
    root.add(door);
    slab(
        [0.06, WAIST - 0.5, 1.3],
        [0, (WAIST + 0.5) / 2, 0],
        "-x",
        mat(PAINT.wallBlue),
        body,
        door
    );
    slab(
        [0.06, 2.3 - WAIST, 1.3],
        [0, (2.3 + WAIST) / 2, 0],
        "-x",
        mat(PAINT.wallBlue),
        cream,
        door
    );
    box([0.07, 0.42, 0.9], [0.0, 1.85, 0.05], glass, door);
    box([0.04, 0.05, 2.2], [HALF + 0.03, 2.33, 0.4], trim, root); // its rail

    // Stripe round the waist, and rounded trims on the roof edges.
    for (const s of [-1, 1])
        box(
            [0.02, 0.12, BACK - FRONT],
            [s * (HALF + 0.005), WAIST, (FRONT + BACK) / 2],
            stripe,
            root
        );
    for (const s of [-1, 1]) {
        const tube = new THREE.Mesh(
            new THREE.CapsuleGeometry(0.06, BACK - FRONT + 1.3, 4, 10),
            cream
        );
        tube.rotation.x = Math.PI / 2;
        tube.position.set(
            s * (HALF - 0.01),
            ROOF + 0.05,
            (FRONT + BACK) / 2 - 0.6
        );
        tube.castShadow = true;
        root.add(tube);
    }

    // ------------------------------------------------------------- cab
    const cab = new THREE.Group();
    root.add(cab);
    box([2 * HALF, 1.1, 1.4], [0, 1.0, FRONT - 0.7], body, cab, 0.22);
    box([2 * HALF - 0.02, 1.0, 1.2], [0, 1.95, FRONT - 0.55], cream, cab, 0.25);
    box([2 * HALF - 0.3, 0.6, 0.04], [0, 1.95, FRONT - 1.16], glass, cab); // windscreen
    for (const s of [-1, 1]) {
        box([0.04, 0.45, 0.6], [s * HALF, 1.92, FRONT - 0.55], glass, cab); // side windows
        box(
            [0.05, 0.16, 0.26],
            [s * (HALF + 0.2), 1.75, FRONT - 1.0],
            black,
            cab,
            0.04
        ); // mirrors
        box(
            [0.2, 0.03, 0.03],
            [s * (HALF + 0.1), 1.75, FRONT - 1.0],
            trim,
            cab
        );
        // Headlights.
        const light = mesh(
            new THREE.CylinderGeometry(0.14, 0.14, 0.06, 20),
            mat(PAINT.bulb, { glow: 1.6, grain: 0 }),
            [s * 0.68, 1.05, FRONT - 1.42],
            cab
        );
        light.rotation.x = Math.PI / 2;
        const ring = mesh(
            new THREE.TorusGeometry(0.15, 0.03, 8, 24),
            trim,
            [s * 0.68, 1.05, FRONT - 1.42],
            cab
        );
        ring.rotation.y = 0;
    }
    box([1.0, 0.26, 0.06], [0, 0.95, FRONT - 1.42], trim, cab, 0.03); // grille
    box([2 * HALF + 0.1, 0.16, 0.18], [0, 0.48, FRONT - 1.42], trim, cab, 0.05);
    // A round badge on the nose: an O, Oncyber's.
    const badge = mesh(
        new THREE.TorusGeometry(0.13, 0.035, 10, 28),
        cream,
        [0, 1.38, FRONT - 1.42],
        cab
    );
    badge.rotation.y = 0;
    // Seats seen through the partition windows.
    for (const s of [-1, 1]) {
        box(
            [0.7, 0.18, 0.6],
            [s * 0.48, 1.0, FRONT - 0.5],
            mat(PAINT.cushion, {
                pattern: "stripes",
                patternColor: 0xe4702a,
                scale: 8,
            }),
            cab,
            0.06
        );
        box(
            [0.7, 0.7, 0.16],
            [s * 0.48, 1.4, FRONT - 0.2],
            mat(PAINT.cushion, {
                pattern: "stripes",
                patternColor: 0xe4702a,
                scale: 8,
            }),
            cab,
            0.06
        );
    }
    const wheelRim = mat(PAINT.cream);
    const tyre = mat(PAINT.tyre, { grain: 0.15 });
    for (const z of [FRONT - 0.7, BACK - 0.9])
        for (const s of [-1, 1]) {
            const w = mesh(
                new THREE.CylinderGeometry(0.42, 0.42, 0.28, 28),
                tyre,
                [s * (HALF - 0.12), 0.42, z],
                root
            );
            w.rotation.z = Math.PI / 2;
            const hub = mesh(
                new THREE.CylinderGeometry(0.2, 0.2, 0.3, 20),
                wheelRim,
                [s * (HALF - 0.1), 0.42, z],
                root
            );
            hub.rotation.z = Math.PI / 2;
            const cap = mesh(
                new THREE.SphereGeometry(0.07, 12, 8),
                trim,
                [s * (HALF + 0.06), 0.42, z],
                root
            );
            cap.scale.x = 0.6;
        }
    // Under the floor: dark, so the wheels read as tucked in.
    box(
        [2 * HALF - 0.2, 0.2, BACK - FRONT + 1.2],
        [0, 0.4, (FRONT + BACK) / 2 - 0.6],
        black,
        root
    );
    // Plate and tail lights.
    box(
        [0.5, 0.13, 0.02],
        [0, 0.42, BACK + 0.16],
        mat(0xffffff, { map: plateTexture(), grain: 0 }),
        root
    );
    for (const s of [-1, 1])
        box(
            [0.1, 0.3, 0.05],
            [s * (HALF - 0.05), 1.0, BACK + 0.04],
            mat(PAINT.red, { glow: 0.8 }),
            root,
            0.03
        );
    // Ladder up the back right, and a roof rack with luggage.
    for (const x of [0.62, 0.92])
        box([0.04, 1.7, 0.04], [x, 1.7, BACK + 0.12], trim, root);
    for (let y = 1.05; y < 2.5; y += 0.28)
        box([0.34, 0.03, 0.03], [0.77, y, BACK + 0.12], trim, root);
    const rack = new THREE.Group();
    rack.position.y = ROOF + 0.12;
    root.add(rack);
    for (const s of [-1, 1])
        box([0.04, 0.06, 3.2], [s * 0.85, 0.06, 0.6], trim, rack);
    for (let z = -0.9; z <= 2.1; z += 0.5)
        box([1.74, 0.04, 0.04], [0, 0.06, z], trim, rack);
    box(
        [0.7, 0.35, 0.5],
        [-0.4, 0.26, 0.0],
        mat(PAINT.teal, { grain: 0.4 }),
        rack,
        0.08
    );
    box([0.5, 0.3, 0.45], [0.35, 0.24, -0.3], mat(PAINT.yellow), rack, 0.08);
    box(
        [0.62, 0.34, 0.62],
        [0.2, 0.25, 1.2],
        mat(PAINT.cardboard, { grain: 0.5 }),
        rack,
        0.02
    );
    const board = box(
        [0.5, 0.07, 2.6],
        [-0.35, 0.5, 0.9],
        mat(PAINT.cream, {
            pattern: "stripes",
            patternColor: PAINT.teal,
            scale: 2.2,
        }),
        rack,
        0.03
    );
    board.scale.set(1, 1, 1);
    board.rotation.z = 0.06;

    // ----------------------------------------------------------- inside
    const wood = mat(PAINT.wood, {
        pattern: "planks",
        patternColor: PAINT.woodDark,
        scale: 8,
    });
    // The table, mid-van.
    const TABLE = FLOOR + 0.72;
    box(
        [0.88, 0.06, 0.74],
        [-0.3, TABLE, -0.05],
        mat(PAINT.felt, { grain: 0.55 }),
        root,
        0.02
    );
    box([0.95, 0.06, 0.8], [-0.3, TABLE - 0.05, -0.05], wood, root, 0.02);
    box([0.1, 0.68, 0.1], [-0.3, FLOOR + 0.34, -0.05], mat(PAINT.steel), root);
    box([0.5, 0.03, 0.5], [-0.3, FLOOR + 0.015, -0.05], mat(PAINT.steel), root);
    // On it: a hard case, the map, mugs, a radio.
    box(
        [0.5, 0.16, 0.36],
        [-0.3, TABLE + 0.11, -0.2],
        mat(0x3a3530, { grain: 0.35 }),
        root,
        0.06
    );
    box(
        [0.52, 0.025, 0.38],
        [-0.3, TABLE + 0.11, -0.2],
        mat(0x55504a),
        root,
        0.01
    );
    box(
        [0.16, 0.04, 0.03],
        [-0.3, TABLE + 0.2, -0.02],
        mat(0x55504a),
        root,
        0.01
    );
    const map = mesh(
        new THREE.PlaneGeometry(0.42, 0.3),
        mat(0xffffff, { map: mapTexture(), grain: 0.2 }),
        [-0.42, TABLE + 0.032, 0.18],
        root
    );
    map.rotation.set(-Math.PI / 2, 0, 0.25);
    const mugMat = mat(PAINT.cream);
    const makeMug = (c: number) => {
        const g = new THREE.Group();
        mesh(
            new THREE.CylinderGeometry(0.045, 0.04, 0.1, 16),
            mat(c),
            [0, 0.05, 0],
            g
        );
        const h = mesh(
            new THREE.TorusGeometry(0.03, 0.01, 6, 12, Math.PI),
            mat(c),
            [0.045, 0.05, 0],
            g
        );
        h.rotation.z = -Math.PI / 2;
        mesh(
            new THREE.CircleGeometry(0.038, 14),
            mat(0x5a3218),
            [0, 0.095, 0],
            g
        ).rotation.x = -Math.PI / 2;
        inkGroup(g);
        return g;
    };
    const mugA = makeMug(PAINT.red);
    mugA.position.set(0.0, TABLE + 0.03, 0.16);
    root.add(mugA);
    const mugB = makeMug(PAINT.teal);
    mugB.position.set(HALF + 0.55, 1.02, 0.95);
    root.add(mugB);
    props.mugA = mugA;
    props.mugB = mugB;
    void mugMat;
    const radio = new THREE.Group();
    box([0.24, 0.14, 0.08], [0, 0.07, 0], mat(PAINT.yellow), radio, 0.025);
    mesh(
        new THREE.CylinderGeometry(0.035, 0.035, 0.09, 14),
        black,
        [-0.05, 0.07, 0.0],
        radio
    ).rotation.x = Math.PI / 2;
    box([0.01, 0.2, 0.01], [0.09, 0.22, 0], trim, radio);
    radio.position.set(-HALF + 0.3, FLOOR + 0.805, 1.25);
    radio.rotation.y = 1.3;
    root.add(radio);

    // The bench against the partition, facing the back doors.
    const SEAT = FLOOR + 0.44;
    box(
        [1.28, 0.12, 0.5],
        [-0.33, SEAT - 0.06, FRONT + 0.32],
        mat(PAINT.cushion, {
            pattern: "stripes",
            patternColor: 0xe4702a,
            scale: 7,
        }),
        root,
        0.05
    );
    box([1.28, 0.36, 0.44], [-0.33, FLOOR + 0.19, FRONT + 0.32], wood, root);
    box(
        [1.28, 0.5, 0.12],
        [-0.33, SEAT + 0.3, FRONT + 0.12],
        mat(PAINT.cushion, {
            pattern: "stripes",
            patternColor: 0xe4702a,
            scale: 7,
        }),
        root,
        0.05
    );
    spots.seatLeft = new THREE.Vector3(-0.64, SEAT, FRONT + 0.34);
    spots.seatRight = new THREE.Vector3(-0.04, SEAT, FRONT + 0.34);

    // Left counter: the old computer.
    const CTOP = FLOOR + 0.78;
    box([0.46, 0.05, 1.5], [-HALF + 0.3, CTOP, 1.15], wood, root, 0.015);
    box(
        [0.42, 0.74, 1.4],
        [-HALF + 0.28, FLOOR + 0.37, 1.15],
        mat(PAINT.wood, {
            pattern: "grid",
            patternColor: PAINT.woodDark,
            scale: 2.4,
        }),
        root
    );
    // The desk in the front right corner, by the bench.
    box([0.44, 0.05, 0.78], [HALF - 0.29, CTOP, -0.8], wood, root, 0.015);
    for (const z of [-1.12, -0.48])
        box(
            [0.05, CTOP - FLOOR, 0.05],
            [HALF - 0.47, (CTOP + FLOOR) / 2, z],
            mat(PAINT.steel),
            root
        );
    const pc = new THREE.Group();
    pc.position.set(HALF - 0.27, CTOP + 0.025, -0.82);
    pc.rotation.y = Math.PI;
    root.add(pc);
    box([0.42, 0.12, 0.36], [0, 0.06, 0], mat(PAINT.beige), pc, 0.03);
    box([0.4, 0.34, 0.34], [-0.02, 0.32, 0], mat(PAINT.beige), pc, 0.06);
    const screen = mesh(
        new THREE.PlaneGeometry(0.29, 0.22),
        mat(0xffffff, { map: screenTexture(), glow: 0.9, grain: 0 }),
        [0.185, 0.33, 0],
        pc
    );
    screen.rotation.y = Math.PI / 2;
    const keyboard = box(
        [0.16, 0.025, 0.4],
        [0.28, 0.015, 0.02],
        mat(PAINT.beige, {
            pattern: "grid",
            patternColor: 0xa9a28f,
            scale: 40,
        }),
        pc,
        0.008
    );
    keyboard.rotation.z = 0.06;
    spots.keys = new THREE.Vector3(HALF - 0.55, CTOP + 0.06, -0.84);
    spots.screen = new THREE.Vector3(HALF - 0.42, CTOP + 0.35, -0.82);
    // A bottle and the red can beside it.
    const bottle = new THREE.Group();
    mesh(
        new THREE.CylinderGeometry(0.04, 0.045, 0.16, 14),
        mat(PAINT.green),
        [0, 0.08, 0],
        bottle
    );
    mesh(
        new THREE.CylinderGeometry(0.015, 0.03, 0.08, 10),
        mat(PAINT.green),
        [0, 0.2, 0],
        bottle
    );
    mesh(
        new THREE.CylinderGeometry(0.03, 0.03, 0.05, 12),
        mat(PAINT.cream),
        [0, 0.08, 0.0],
        bottle
    ).scale.set(1.45, 1, 1.45);
    bottle.position.set(-HALF + 0.22, CTOP + 0.025, 0.62);
    inkGroup(bottle);
    root.add(bottle);
    const can = new THREE.Group();
    box([0.16, 0.36, 0.3], [0, 0.18, 0], mat(PAINT.red), can, 0.03);
    box([0.04, 0.06, 0.12], [0, 0.39, 0.06], mat(PAINT.red), can, 0.01);
    box([0.165, 0.2, 0.025], [0, 0.18, 0], mat(0x9e1f1a), can).rotation.x = 0.8;
    box([0.165, 0.2, 0.025], [0, 0.18, 0], mat(0x9e1f1a), can).rotation.x =
        -0.8;
    can.position.set(-HALF + 0.25, CTOP + 0.025, 0.82);
    root.add(can);
    // A stool for whoever types.
    box(
        [0.32, 0.06, 0.32],
        [0.3, FLOOR + 0.5, -0.72],
        mat(PAINT.teal),
        root,
        0.03
    );
    box([0.06, 0.48, 0.06], [0.3, FLOOR + 0.24, -0.72], mat(PAINT.steel), root);
    spots.stool = new THREE.Vector3(0.3, FLOOR + 0.53, -0.72);

    // Left wall: the poster and the warning sign.
    const poster = mesh(
        new THREE.PlaneGeometry(0.46, 0.58),
        mat(0xffffff, { map: posterTexture(), grain: 0.35 }),
        [-HALF + 0.08, 1.85, -0.45],
        root
    );
    poster.rotation.y = Math.PI / 2;
    poster.rotation.x = 0.0;
    for (const [dz, dy] of [
        [-0.21, 0.27],
        [0.21, -0.27],
    ]) {
        const tape = box(
            [0.012, 0.06, 0.14],
            [-HALF + 0.085, 1.85 + dy, -0.45 + dz],
            mat(PAINT.red),
            root
        );
        tape.rotation.x = 0.7;
    }
    const sign = mesh(
        new THREE.PlaneGeometry(0.42, 0.37),
        mat(0xffffff, { map: boltTexture(), grain: 0.2, transparent: true }),
        [-HALF + 0.09, 1.95, 0.25 - 0.55],
        root
    );
    sign.visible = false; // the window takes this spot; the sign goes right
    void sign;
    // Right wall, by the bench: the sign and the extinguisher.
    const sign2 = mesh(
        new THREE.PlaneGeometry(0.4, 0.35),
        mat(0xffffff, { map: boltTexture(), grain: 0.2 }),
        [HALF - 0.08, 1.95, -0.62],
        root
    );
    sign2.rotation.y = -Math.PI / 2;
    (sign2.material as THREE.Material).alphaTest = 0.5;
    const ext = new THREE.Group();
    mesh(
        new THREE.CapsuleGeometry(0.08, 0.32, 4, 16),
        mat(PAINT.red),
        [0, 0.25, 0],
        ext
    );
    mesh(
        new THREE.CylinderGeometry(0.03, 0.035, 0.08, 10),
        black,
        [0, 0.5, 0],
        ext
    );
    box([0.12, 0.03, 0.03], [0.04, 0.55, 0], black, ext);
    const hose = mesh(
        new THREE.TorusGeometry(0.1, 0.012, 6, 16, Math.PI * 1.2),
        black,
        [0.06, 0.38, 0.05],
        ext
    );
    hose.rotation.y = Math.PI / 2;
    box([0.03, 0.06, 0.2], [-0.085, 0.3, 0], mat(PAINT.steel), ext);
    ext.position.set(-HALF + 0.17, FLOOR, 0.15);
    root.add(ext);

    // Right counter at the back: an open tool case.
    box([0.46, 0.05, 1.3], [HALF - 0.3, CTOP, 1.75], wood, root, 0.015);
    box(
        [0.42, 0.74, 1.2],
        [HALF - 0.28, FLOOR + 0.37, 1.75],
        mat(PAINT.wood, {
            pattern: "grid",
            patternColor: PAINT.woodDark,
            scale: 2.4,
        }),
        root
    );
    const tools = new THREE.Group();
    tools.position.set(HALF - 0.3, CTOP + 0.025, 1.65);
    root.add(tools);
    box([0.36, 0.14, 0.7], [0, 0.07, 0], mat(PAINT.orange), tools, 0.03);
    box([0.36, 0.02, 0.62], [0, 0.135, 0], mat(PAINT.black), tools);
    const lid = new THREE.Group();
    lid.position.set(0.21, 0.14, 0);
    lid.rotation.z = 1.9;
    tools.add(lid);
    box([0.42, 0.05, 0.7], [-0.21, 0.025, 0], mat(PAINT.orange), lid, 0.02);
    box([0.36, 0.01, 0.6], [-0.21, -0.002, 0], mat(PAINT.steel), lid);
    // A wrench and a screwdriver lying in it.
    box([0.05, 0.03, 0.34], [-0.05, 0.16, -0.1], mat(PAINT.steel), tools, 0.01);
    box(
        [0.04, 0.04, 0.12],
        [0.08, 0.17, 0.15],
        mat(PAINT.yellow),
        tools,
        0.015
    );
    box([0.012, 0.012, 0.16], [0.08, 0.165, 0.29], mat(PAINT.steel), tools);
    // Rolled bedding and boxes on the floor at the back left.
    for (let i = 0; i < 3; i++) {
        const roll = mesh(
            new THREE.CylinderGeometry(0.12, 0.12, 0.5, 16),
            mat(i === 1 ? PAINT.teal : PAINT.canvasRed, {
                pattern: "ribs",
                patternColor: i === 1 ? 0x22948a : 0xb5332d,
                scale: 10,
            }),
            [
                -HALF + 0.35,
                FLOOR + 0.12 + (i === 2 ? 0.22 : 0),
                2.05 + (i === 2 ? 0.0 : i * 0.25 - 0.12),
            ],
            root
        );
        roll.rotation.z = Math.PI / 2;
    }
    box(
        [0.4, 0.3, 0.36],
        [HALF - 0.3, FLOOR + 0.15, 0.55],
        mat(PAINT.cardboard, { grain: 0.55 }),
        root,
        0.01
    );
    // The cable from the roof down the right wall.
    const cable = new THREE.Mesh(
        new THREE.TubeGeometry(
            new THREE.CatmullRomCurve3([
                new THREE.Vector3(0.6, ROOF - 0.02, -0.9),
                new THREE.Vector3(0.95, ROOF - 0.05, -0.6),
                new THREE.Vector3(0.98, 2.1, -0.3),
                new THREE.Vector3(0.98, 1.6, -0.45),
            ]),
            24,
            0.018,
            6
        ),
        black
    );
    cable.castShadow = true;
    root.add(cable);
    // Bunting, sagging from wall to wall.
    const bunting = (
        y: number,
        z0: number,
        z1: number,
        x0: number,
        x1: number,
        c: number
    ) => {
        const curve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(x0, y, z0),
            new THREE.Vector3((x0 + x1) / 2, y - 0.22, (z0 + z1) / 2),
            new THREE.Vector3(x1, y, z1),
        ]);
        const strip = new THREE.Mesh(
            new THREE.TubeGeometry(curve, 32, 0.03, 6),
            mat(c)
        );
        strip.scale.set(1, 1.0, 1);
        root.add(strip);
        strip.castShadow = true;
    };
    bunting(2.4, -0.7, -0.7, -0.98, 0.98, PAINT.green);
    bunting(2.42, -1.0, 1.8, -0.98, -0.98, PAINT.red);
    bunting(2.42, 1.9, 0.2, 0.98, 0.98, PAINT.yellow);

    // The lamp.
    const lamp = new THREE.Group();
    lamp.position.set(-0.3, ROOF - 0.04, -0.05);
    root.add(lamp);
    mesh(
        new THREE.CylinderGeometry(0.05, 0.07, 0.03, 16),
        mat(PAINT.lampCap),
        [0, -0.01, 0],
        lamp
    );
    mesh(
        new THREE.CylinderGeometry(0.012, 0.012, 0.36, 8),
        mat(PAINT.cord),
        [0, -0.2, 0],
        lamp
    );
    mesh(
        new THREE.CylinderGeometry(0.05, 0.07, 0.08, 16),
        mat(PAINT.lampCap),
        [0, -0.4, 0],
        lamp
    );
    const shade = mesh(
        new THREE.LatheGeometry(
            [
                new THREE.Vector2(0.07, 0),
                new THREE.Vector2(0.13, -0.03),
                new THREE.Vector2(0.24, -0.1),
                new THREE.Vector2(0.27, -0.15),
                new THREE.Vector2(0.265, -0.16),
            ],
            32
        ),
        mat(PAINT.lampShade, { side: THREE.DoubleSide }),
        [0, -0.42, 0],
        lamp
    );
    shade.castShadow = false;
    const shadeRim = mesh(
        new THREE.TorusGeometry(0.265, 0.018, 8, 40),
        mat(0xffb15a),
        [0, -0.575, 0],
        lamp
    );
    shadeRim.rotation.x = Math.PI / 2;
    const bulb = mesh(
        new THREE.SphereGeometry(0.075, 20, 14),
        mat(PAINT.bulb, { glow: 2.4, grain: 0, noInk: true }),
        [0, -0.54, 0],
        lamp
    );
    bulb.castShadow = false;
    lamp.traverse((o) => (o.castShadow = false));
    const lampLight = new THREE.PointLight(0xffc27a, 5.5, 6, 1.4);
    lampLight.position.set(0, -0.62, 0);
    lampLight.castShadow = true;
    lampLight.shadow.mapSize.set(1024, 1024);
    lampLight.shadow.bias = -0.002;
    lampLight.shadow.camera.near = 0.08;
    lamp.add(lampLight);
    spots.lamp = new THREE.Vector3(-0.3, ROOF - 0.6, -0.05);

    // ---------------------------------------------------------- outside
    const out = new THREE.Group();
    scene.add(out);
    const sand = new THREE.Mesh(
        new THREE.CircleGeometry(160, 64),
        mat(PAINT.sand, { grain: 0.8 })
    );
    sand.rotation.x = -Math.PI / 2;
    sand.receiveShadow = true;
    out.add(sand);
    const road = mesh(
        new THREE.PlaneGeometry(6, 300),
        mat(PAINT.road, { grain: 0.6 }),
        [-6.5, 0.01, 0],
        out
    );
    road.rotation.x = -Math.PI / 2;
    road.castShadow = false;
    for (let z = -140; z < 140; z += 5) {
        const dash = mesh(
            new THREE.PlaneGeometry(0.16, 2.2),
            mat(PAINT.stripe, { grain: 0.2 }),
            [-6.5, 0.02, z],
            out
        );
        dash.rotation.x = -Math.PI / 2;
        dash.castShadow = false;
    }
    // A worn patch the van is parked on.
    const patch = mesh(
        new THREE.CircleGeometry(6, 40),
        mat(PAINT.sandDark, { grain: 0.8 }),
        [0.8, 0.012, 0.5],
        out
    );
    patch.rotation.x = -Math.PI / 2;
    patch.scale.set(1, 1.5, 1);
    patch.castShadow = false;

    const rand = mulberry(7);
    // Grass tufts: a few cones each.
    const tuft = new THREE.ConeGeometry(0.06, 0.4, 5);
    const tufts = new THREE.InstancedMesh(
        tuft,
        mat(PAINT.grass, { grain: 0.2 }),
        1800
    );
    const m4 = new THREE.Matrix4();
    const qn = new THREE.Quaternion();
    let n = 0;
    for (let i = 0; i < 360; i++) {
        const r = 4 + rand() * 60,
            a = rand() * Math.PI * 2;
        const x = Math.cos(a) * r + 2,
            z = Math.sin(a) * r;
        if (Math.abs(x + 6.5) < 3.6) continue;
        for (let k = 0; k < 5 && n < 1800; k++) {
            qn.setFromEuler(
                new THREE.Euler((rand() - 0.5) * 0.6, 0, (rand() - 0.5) * 0.6)
            );
            const s = 0.6 + rand() * 0.9;
            m4.compose(
                new THREE.Vector3(
                    x + (rand() - 0.5) * 0.3,
                    0.15 * s,
                    z + (rand() - 0.5) * 0.3
                ),
                qn,
                new THREE.Vector3(s, s, s)
            );
            tufts.setMatrixAt(n++, m4);
        }
    }
    tufts.count = n;
    tufts.castShadow = true;
    tufts.receiveShadow = true;
    out.add(tufts);
    // Rocks.
    for (let i = 0; i < 40; i++) {
        const r = 6 + rand() * 50,
            a = rand() * Math.PI * 2;
        const x = Math.cos(a) * r + 2,
            z = Math.sin(a) * r;
        if (Math.abs(x + 6.5) < 3.6) continue;
        const s = 0.2 + rand() * 0.8;
        const rock = mesh(
            new THREE.DodecahedronGeometry(s, 0),
            mat(PAINT.rock, { grain: 0.5 }),
            [x, s * 0.4, z],
            out
        );
        rock.rotation.set(rand() * 3, rand() * 3, rand() * 3);
        rock.scale.y = 0.6;
    }
    // Trees: round ones and pointed ones.
    const trunkM = mat(PAINT.trunk, { grain: 0.5 });
    const leafM = mat(PAINT.leaf, { grain: 0.4 });
    const leafD = mat(PAINT.leafDark, { grain: 0.4 });
    for (let i = 0; i < 46; i++) {
        const r = 12 + rand() * 70,
            a = rand() * Math.PI * 2;
        const x = Math.cos(a) * r + 2,
            z = Math.sin(a) * r;
        if (Math.abs(x + 6.5) < 5) continue;
        const tree = new THREE.Group();
        tree.position.set(x, 0, z);
        const s = 0.8 + rand() * 0.9;
        tree.scale.setScalar(s);
        out.add(tree);
        mesh(
            new THREE.CylinderGeometry(0.14, 0.2, 1.6, 8),
            trunkM,
            [0, 0.8, 0],
            tree
        );
        if (rand() < 0.5) {
            mesh(
                new THREE.IcosahedronGeometry(1.1, 1),
                leafM,
                [0, 2.3, 0],
                tree
            );
            mesh(
                new THREE.IcosahedronGeometry(0.75, 1),
                leafD,
                [0.7, 1.9, 0.3],
                tree
            );
            mesh(
                new THREE.IcosahedronGeometry(0.7, 1),
                leafM,
                [-0.6, 2.0, -0.3],
                tree
            );
        } else {
            mesh(new THREE.ConeGeometry(1.1, 1.8, 8), leafD, [0, 2.0, 0], tree);
            mesh(
                new THREE.ConeGeometry(0.85, 1.5, 8),
                leafM,
                [0, 2.8, 0],
                tree
            );
            mesh(
                new THREE.ConeGeometry(0.55, 1.1, 8),
                leafD,
                [0, 3.5, 0],
                tree
            );
        }
        inkGroup(tree);
    }
    // Hills on the horizon.
    for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2 + rand() * 0.2;
        const r = 110 + rand() * 30;
        const hill = mesh(
            new THREE.SphereGeometry(1, 24, 12),
            mat(i % 2 ? PAINT.hill : PAINT.hillFar, { grain: 0.3 }),
            [Math.cos(a) * r, -2, Math.sin(a) * r],
            out
        );
        hill.scale.set(25 + rand() * 25, 10 + rand() * 14, 25 + rand() * 25);
        hill.castShadow = false;
    }
    // Sky: a painted gradient dome and a few chunky clouds.
    const skyMat = new THREE.MeshBasicNodeMaterial({
        side: THREE.BackSide,
        fog: false,
    });
    const h = positionWorld.y.div(300).clamp(0, 1);
    skyMat.colorNode = mix(
        color(PAINT.skyLow),
        color(PAINT.skyTop),
        smoothstep(0.0, 0.6, h)
    );
    skyMat.userData.noInk = true;
    void normalWorld;
    void float;
    const sky = new THREE.Mesh(new THREE.SphereGeometry(320, 32, 16), skyMat);
    out.add(sky);
    const cloudM = mat(0xffffff, { grain: 0.1, soft: 0.4 });
    for (let i = 0; i < 12; i++) {
        const a = rand() * Math.PI * 2,
            r = 90 + rand() * 60;
        const cloud = new THREE.Group();
        cloud.position.set(Math.cos(a) * r, 40 + rand() * 30, Math.sin(a) * r);
        cloud.lookAt(0, cloud.position.y, 0);
        for (let k = 0; k < 4; k++) {
            const puff = new THREE.Mesh(
                new THREE.SphereGeometry(1, 16, 10),
                cloudM
            );
            puff.position.set(
                (k - 1.5) * 5 + rand() * 2,
                rand() * 2,
                rand() * 2
            );
            puff.scale.setScalar(4 + rand() * 3);
            cloud.add(puff);
        }
        inkGroup(cloud);
        out.add(cloud);
    }

    // The camp beside the sliding door: a fire, two chairs, a cooler.
    const camp = new THREE.Vector3(3.6, 0, 0.6);
    const ring = new THREE.Group();
    ring.position.copy(camp);
    out.add(ring);
    for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const stone = mesh(
            new THREE.DodecahedronGeometry(0.14, 0),
            mat(PAINT.rock),
            [Math.cos(a) * 0.45, 0.07, Math.sin(a) * 0.45],
            ring
        );
        stone.scale.y = 0.7;
    }
    for (let i = 0; i < 3; i++) {
        const log = mesh(
            new THREE.CylinderGeometry(0.06, 0.06, 0.6, 8),
            trunkM,
            [0, 0.1, 0],
            ring
        );
        log.rotation.set(Math.PI / 2 - 0.35, (i / 3) * Math.PI * 2, 0);
    }
    const flames: THREE.Object3D[] = [];
    for (const [c, s, y] of [
        [0xff6a1f, 0.24, 0.32],
        [0xffc33a, 0.15, 0.3],
        [0xfff0a0, 0.08, 0.24],
    ] as [number, number, number][]) {
        const f = mesh(
            new THREE.ConeGeometry(s, s * 3.2, 7),
            mat(c, { glow: 1.8, grain: 0, noInk: true }),
            [0, y, 0],
            ring
        );
        f.castShadow = false;
        flames.push(f);
    }
    const fireLight = new THREE.PointLight(0xff8a3a, 4, 7, 1.6);
    fireLight.position.set(camp.x, 0.6, camp.z);
    out.add(fireLight);
    spots.fire = camp.clone().setY(0.45);
    const chair = (x: number, z: number, heading: number, c: number) => {
        const g = new THREE.Group();
        g.position.set(x, 0, z);
        g.rotation.y = heading;
        out.add(g);
        const cloth = mat(c, {
            pattern: "stripes",
            patternColor: PAINT.cream,
            scale: 7,
            side: THREE.DoubleSide,
        });
        box([0.5, 0.04, 0.45], [0, 0.42, 0], cloth, g, 0.01);
        const back = box([0.5, 0.48, 0.04], [0, 0.68, -0.24], cloth, g, 0.01);
        back.rotation.x = -0.18;
        for (const sx of [-0.24, 0.24])
            for (const sz of [-0.2, 0.2]) {
                const leg = box([0.03, 0.46, 0.03], [sx, 0.21, sz], trim, g);
                leg.rotation.x = sz > 0 ? 0.25 : -0.25;
            }
        for (const sx of [-0.27, 0.27])
            box([0.05, 0.04, 0.42], [sx, 0.6, -0.02], trim, g);
        inkGroup(g);
        return g;
    };
    chair(camp.x + 1.25, camp.z + 0.5, -2.0, PAINT.teal);
    spots.chairA = new THREE.Vector3(camp.x + 1.25, 0.44, camp.z + 0.5);
    spots.chairAHeading = new THREE.Vector3(-2.0, 0, 0);
    chair(camp.x + 0.1, camp.z + 1.4, -2.9 + Math.PI, PAINT.yellow);
    const cooler = new THREE.Group();
    box([0.6, 0.38, 0.38], [0, 0.19, 0], mat(PAINT.teal), cooler, 0.05);
    box([0.62, 0.08, 0.4], [0, 0.4, 0], mat(PAINT.cream), cooler, 0.03);
    cooler.position.set(camp.x + 0.9, 0, camp.z - 1.1);
    cooler.rotation.y = 0.4;
    out.add(cooler);
    // A string of lights from the van's roof to a pole.
    const pole = box(
        [0.06, 2.4, 0.06],
        [camp.x + 2.0, 1.2, camp.z - 0.6],
        trunkM,
        out
    );
    void pole;
    const from = new THREE.Vector3(HALF + 0.02, ROOF - 0.05, 0.2);
    const to = new THREE.Vector3(camp.x + 2.0, 2.35, camp.z - 0.6);
    const sag = from.clone().lerp(to, 0.5).add(new THREE.Vector3(0, -0.5, 0));
    const wire = new THREE.CatmullRomCurve3([from, sag, to]);
    out.add(new THREE.Mesh(new THREE.TubeGeometry(wire, 40, 0.01, 4), black));
    const bulbColours = [
        PAINT.yellow,
        PAINT.red,
        PAINT.teal,
        PAINT.orange,
        PAINT.green,
    ];
    for (let i = 1; i < 12; i++) {
        const p = wire.getPoint(i / 12);
        const b = mesh(
            new THREE.SphereGeometry(0.05, 10, 8),
            mat(bulbColours[i % 5], { glow: 1.6, grain: 0, noInk: true }),
            [p.x, p.y - 0.06, p.z],
            out
        );
        b.castShadow = false;
        b.scale.y = 1.3;
    }
    spots.door = new THREE.Vector3(HALF + 0.75, 0, 0.3);

    let t0 = 0;
    return {
        root,
        spots,
        props,
        lamp,
        lampLight,
        fireLight,
        flames,
        update(t) {
            t0 = t;
            lamp.rotation.z = Math.sin(t * 0.9) * 0.025;
            lamp.rotation.x = Math.sin(t * 0.63 + 1) * 0.018;
            flames.forEach((f, i) => {
                f.scale.y =
                    1 +
                    Math.sin(t * (9 + i * 3) + i) * 0.15 +
                    Math.sin(t * 23 + i) * 0.06;
                f.rotation.y = t * (1 + i);
            });
            fireLight.intensity =
                4 + Math.sin(t * 13) * 0.6 + Math.sin(t * 29) * 0.3;
            void t0;
        },
        dispose() {
            const freed = new Set<object>();
            for (const group of [root, out]) {
                group.removeFromParent();
                group.traverse((o: any) => {
                    const ms = Array.isArray(o.material)
                        ? o.material
                        : o.material
                        ? [o.material]
                        : [];
                    // Materials are shared (./material.ts) and stay; a
                    // material with its own picture was made for this van.
                    const own = ms.filter((m: any) => m.map);
                    for (const thing of [
                        o.geometry,
                        ...own,
                        ...own.map((m: any) => m.map),
                    ])
                        if (thing?.dispose && !freed.has(thing)) {
                            freed.add(thing);
                            thing.dispose();
                        }
                    o.shadow?.map?.dispose?.();
                });
            }
        },
    };
}

function mulberry(seed: number) {
    return () => {
        seed |= 0;
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
