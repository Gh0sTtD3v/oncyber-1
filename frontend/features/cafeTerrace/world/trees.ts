// tokens-ok-file: paint for a 3D scene (bark, leaves), not interface colours
// Trees with branches and leaves, like the one at the right of the painting:
// a brown trunk, limbs reaching up and out, and a crown made of drooping
// sprays of leaves, each spray a few long brush strokes of dark and light
// green. The sprays are real geometry (curved ribbons fixed to the limbs),
// not cards turned to the camera, so the tree has a front, a back and a
// silhouette from any side.
//
// One tree is made once, at unit height, and drawn as instances.
import * as THREE from "three/webgpu";
import {
    attribute,
    cameraPosition,
    dot,
    float as f32,
    Fn,
    hash,
    instanceIndex,
    mix,
    normalize,
    normalWorld,
    positionLocal,
    positionWorld,
    sin,
    smoothstep,
    step,
    abs,
    pow,
    texture,
    uv,
    vec2,
    vec3,
    vec4,
} from "three/tsl";
import { MOON, paintMaterial, type Paint } from "./paint";

type Node = any;

function seeded(seed: number) {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
    };
}

/**
 * One clump of leaves, painted: short curved dabs of dark green underneath
 * and lighter, yellower greens on top, packed into a ragged oval that hangs
 * a little, on a transparent ground. No midrib: Van Gogh's foliage is a mass
 * of strokes, not a drawing of a leaf. u runs across, v along.
 */
export function paintLeafTexture() {
    const W = 256;
    const H = 512;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const g = canvas.getContext("2d");
    const random = seeded(1888);
    const DARK = ["#13301f", "#1b3d24", "#20452b", "#173a33", "#25502c"];
    const MID = ["#2f6a2c", "#3a7a33", "#2c6040", "#4a8a34"];
    const LIGHT = ["#7aa83e", "#93bd4a", "#a9c95a", "#6c9a52", "#c0d46a"];
    const pick = (list: string[]) => list[Math.floor(random() * list.length)];
    g.lineCap = "round";
    const dabs = (
        colours: string[],
        count: number,
        width: [number, number],
        length: [number, number],
        fill: number,
        top: number
    ) => {
        for (let i = 0; i < count; i++) {
            // Somewhere in the clump: wider at the middle, ragged at the ends.
            const t = top + random() * (0.94 - top);
            const half = Math.sin(Math.PI * t) * W * 0.46 * fill;
            const x0 = W / 2 + (random() * 2 - 1) * half;
            const y0 = H * t;
            // Each dab curls out from the centre and down, like hanging leaves.
            const side = Math.sign(x0 - W / 2) || 1;
            const angle =
                Math.PI / 2 -
                side * (0.5 + random() * 0.7) +
                (random() - 0.5) * 0.5;
            const len = length[0] + random() * (length[1] - length[0]);
            const x1 = x0 + Math.cos(angle) * len;
            const y1 = y0 + Math.sin(angle) * len;
            g.strokeStyle = pick(colours);
            g.lineWidth = width[0] + random() * (width[1] - width[0]);
            g.beginPath();
            g.moveTo(x0, y0);
            g.quadraticCurveTo(
                (x0 + x1) / 2 + side * len * 0.25,
                (y0 + y1) / 2 - len * 0.15,
                x1,
                y1
            );
            g.stroke();
        }
    };
    dabs(DARK, 170, [10, 18], [30, 70], 1, 0.03);
    dabs(MID, 90, [7, 12], [22, 50], 0.9, 0.05);
    dabs(LIGHT, 46, [4, 8], [16, 36], 0.75, 0.04);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    return map;
}

type Shape = {
    trunkTop: number;
    trunkRadius: number;
    limbs: number;
    crownCentre: number;
    crownRadius: [number, number];
    sprays: number;
    sprayLength: [number, number];
    sprayWidth: [number, number];
    /** How far a spray hangs down, as a share of its length. */
    droop: number;
};

export const TREE_SHAPES: Record<"plane" | "round", Shape> = {
    // As Van Gogh paints them: almost all green. A short trunk disappears
    // into a full crown that comes down to head height and below.
    plane: {
        trunkTop: 0.2,
        trunkRadius: 0.03,
        limbs: 6,
        crownCentre: 0.58,
        crownRadius: [0.44, 0.4],
        sprays: 150,
        sprayLength: [0.1, 0.15],
        sprayWidth: [0.07, 0.1],
        droop: 0.45,
    },
    round: {
        trunkTop: 0.16,
        trunkRadius: 0.032,
        limbs: 4,
        crownCentre: 0.55,
        crownRadius: [0.4, 0.4],
        sprays: 80,
        sprayLength: [0.11, 0.17],
        sprayWidth: [0.08, 0.11],
        droop: 0.4,
    },
};

/**
 * Attributes: `part` 0 for bark, 1 for leaves; `bend` 0 where a spray joins
 * its limb, rising to 1 at its tip (only the leaves move in the wind).
 */
export function treeGeometry(kind: keyof typeof TREE_SHAPES, seed = 7) {
    const shape = TREE_SHAPES[kind];
    const random = seeded(seed);
    const position: number[] = [];
    const normal: number[] = [];
    const uvs: number[] = [];
    const part: number[] = [];
    const bend: number[] = [];
    const index: number[] = [];
    const v = new THREE.Vector3();

    /** A tapered tube along a polyline of [point, radius]. */
    const tube = (points: Array<[THREE.Vector3, number]>, sides = 6) => {
        const base = position.length / 3;
        const axis = new THREE.Vector3();
        const side = new THREE.Vector3();
        const up = new THREE.Vector3();
        points.forEach(([p, r], i) => {
            const a = points[Math.max(0, i - 1)][0];
            const b = points[Math.min(points.length - 1, i + 1)][0];
            axis.subVectors(b, a).normalize();
            side.set(0, 0, 1).cross(axis);
            if (side.lengthSq() < 1e-4) side.set(1, 0, 0).cross(axis);
            side.normalize();
            up.crossVectors(axis, side).normalize();
            for (let k = 0; k <= sides; k++) {
                const angle = (k / sides) * Math.PI * 2;
                v.copy(side)
                    .multiplyScalar(Math.cos(angle))
                    .addScaledVector(up, Math.sin(angle));
                normal.push(v.x, v.y, v.z);
                position.push(p.x + v.x * r, p.y + v.y * r, p.z + v.z * r);
                uvs.push(k / sides, i / (points.length - 1));
                part.push(0);
                bend.push(0);
            }
        });
        for (let i = 0; i + 1 < points.length; i++)
            for (let k = 0; k < sides; k++) {
                const a = base + i * (sides + 1) + k;
                const b = a + sides + 1;
                index.push(a, b, a + 1, a + 1, b, b + 1);
            }
    };

    // ---- trunk, with a slight lean and a flare at the foot ----
    const lean = new THREE.Vector3(
        (random() - 0.5) * 0.03,
        0,
        (random() - 0.5) * 0.03
    );
    const trunk: Array<[THREE.Vector3, number]> = [];
    for (let i = 0; i <= 4; i++) {
        const t = i / 4;
        trunk.push([
            new THREE.Vector3(lean.x * t, shape.trunkTop * t, lean.z * t),
            shape.trunkRadius * (1.35 - 0.5 * t) * (i === 0 ? 1.25 : 1),
        ]);
    }
    tube(trunk, 8);
    const top = trunk[trunk.length - 1][0];

    // ---- limbs, reaching up and out into the crown ----
    const limbEnds: THREE.Vector3[] = [];
    for (let l = 0; l < shape.limbs; l++) {
        const angle = (l / shape.limbs) * Math.PI * 2 + random() * 0.6;
        const reach = shape.crownRadius[0] * (0.55 + random() * 0.25);
        const start = top
            .clone()
            .add(new THREE.Vector3(0, -0.04 * random(), 0));
        const end = new THREE.Vector3(
            Math.cos(angle) * reach,
            shape.crownCentre + shape.crownRadius[1] * (0.1 + random() * 0.4),
            Math.sin(angle) * reach
        );
        const middle = start
            .clone()
            .lerp(end, 0.5)
            .add(new THREE.Vector3(0, 0.05, 0));
        tube(
            [
                [start, shape.trunkRadius * 0.7],
                [middle, shape.trunkRadius * 0.45],
                [end, shape.trunkRadius * 0.18],
            ],
            5
        );
        limbEnds.push(end);
    }

    // ---- sprays of leaves over the crown, hanging out and down ----
    const centre = new THREE.Vector3(0, shape.crownCentre, 0);
    const out = new THREE.Vector3();
    const across = new THREE.Vector3();
    const down = new THREE.Vector3(0, -1, 0);
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let s = 0; s < shape.sprays; s++) {
        // Spread evenly over the crown (a Fibonacci sphere, squashed), mostly
        // on top and round the sides.
        const y = 1 - ((s + 0.5) / shape.sprays) * 1.9;
        const ring = Math.sqrt(Math.max(0, 1 - y * y));
        const angle = s * golden + random() * 0.3;
        out.set(Math.cos(angle) * ring, y, Math.sin(angle) * ring).normalize();
        const depth = 0.62 + random() * 0.3;
        const base = new THREE.Vector3(
            out.x * shape.crownRadius[0] * depth,
            centre.y + out.y * shape.crownRadius[1] * depth,
            out.z * shape.crownRadius[0] * depth
        );
        const length =
            shape.sprayLength[0] +
            random() * (shape.sprayLength[1] - shape.sprayLength[0]);
        const width =
            shape.sprayWidth[0] +
            random() * (shape.sprayWidth[1] - shape.sprayWidth[0]);
        // Out from the crown, falling at the tip.
        const heading = out
            .clone()
            .setY(out.y * 0.3 + 0.25)
            .normalize();
        across.crossVectors(heading, down);
        if (across.lengthSq() < 1e-3) across.set(1, 0, 0);
        across.normalize().applyAxisAngle(heading, (random() - 0.5) * 1.1);
        const shade = out.clone(); // leaves are lit as the crown's surface
        const SEGMENTS = 4;
        const first = position.length / 3;
        for (let i = 0; i <= SEGMENTS; i++) {
            const t = i / SEGMENTS;
            const centreLine = base
                .clone()
                .addScaledVector(heading, length * t)
                .addScaledVector(down, length * shape.droop * t * t);
            // Narrow at the stem, widest two-thirds of the way out.
            const half =
                width *
                (0.35 +
                    0.65 * Math.sin(Math.min(1, t * 1.3) * Math.PI * 0.75)) *
                0.5;
            for (const k of [-1, 1]) {
                v.copy(centreLine).addScaledVector(across, half * k);
                position.push(v.x, v.y, v.z);
                normal.push(shade.x, shade.y, shade.z);
                uvs.push(k < 0 ? 0 : 1, t);
                part.push(1);
                bend.push(t);
            }
        }
        for (let i = 0; i < SEGMENTS; i++) {
            const a = first + i * 2;
            index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        }
    }
    void limbEnds;

    // ---- a solid green core, so the crown reads as one mass of leaves ----
    {
        const core = new THREE.IcosahedronGeometry(1, 2);
        const cp = core.getAttribute("position");
        const base = position.length / 3;
        for (let i = 0; i < cp.count; i++) {
            v.fromBufferAttribute(cp, i);
            const n = v.clone().normalize();
            const lumpy =
                1 +
                Math.sin(n.x * 7.1 + n.y * 5.3) *
                    Math.cos(n.z * 6.7 - n.y * 3.1) *
                    0.12;
            position.push(
                n.x * shape.crownRadius[0] * 0.8 * lumpy,
                shape.crownCentre + n.y * shape.crownRadius[1] * 0.8 * lumpy,
                n.z * shape.crownRadius[0] * 0.8 * lumpy
            );
            normal.push(n.x, n.y, n.z);
            // Spherical coordinates, for laying the painted foliage over it.
            uvs.push(
                Math.atan2(n.z, n.x) / (Math.PI * 2) + 0.5,
                Math.acos(n.y) / Math.PI
            );
            part.push(2);
            bend.push(0);
        }
        const ci = core.index;
        if (ci)
            for (let i = 0; i < ci.count; i++) index.push(base + ci.getX(i));
        else for (let i = 0; i < cp.count; i++) index.push(base + i);
        core.dispose();
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(position, 3)
    );
    geometry.setAttribute(
        "normal",
        new THREE.Float32BufferAttribute(normal, 3)
    );
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setAttribute("part", new THREE.Float32BufferAttribute(part, 1));
    geometry.setAttribute("bend", new THREE.Float32BufferAttribute(bend, 1));
    geometry.setIndex(index);
    geometry.computeBoundingSphere();
    return geometry;
}

/** Brown bark and painted leaves, lit by the moon and the gaslight. */
export function treeMaterial(paint: Paint, leaves: THREE.Texture) {
    const material = paintMaterial(
        Fn(() => {
            const part = attribute("part", "float");
            const id = hash(f32(instanceIndex).add(0.37));
            const p = positionWorld;
            const moon = smoothstep(-0.2, 0.7, dot(normalWorld, MOON));
            const lamp = smoothstep(0.05, 0.8, paint.warmth(p, normalWorld));
            // One brushwork for the whole crown: the painting's own foliage,
            // laid on in world space from three sides (as the far trees and
            // the woods are), so the sprays and the mass under them are the
            // same strokes. A spray's texture only cuts its shape out, and
            // lifts its upper strokes a little where they catch the light.
            const shift = vec2(id.mul(7.0), id.mul(3.0));
            const n = abs(normalWorld);
            const wx = pow(n.x, 4.0);
            const wy = pow(n.y, 4.0);
            const wz = pow(n.z, 4.0);
            const wrapped = paint
                .brush("foliage", p.zy.div(2.2).add(shift))
                .mul(wx)
                .add(paint.brush("foliage", p.xz.div(2.2).add(shift)).mul(wy))
                .add(paint.brush("foliage", p.xy.div(2.2).add(shift)).mul(wz))
                .div(wx.add(wy).add(wz));
            const spray = texture(leaves, uv());
            const isCore = step(1.5, part);
            const isSpray = step(0.5, part).mul(isCore.oneMinus());
            const catchLight = dot(spray.rgb, vec3(0.3, 0.59, 0.11))
                .mul(1.6)
                .add(0.75);
            const leaf = wrapped
                .mul(mix(f32(0.82), catchLight, isSpray))
                .mul(id.mul(0.18).add(0.91))
                .mul(moon.mul(0.55).add(0.75))
                .mul(mix(vec3(1.0), vec3(1.7, 1.5, 0.75), lamp));
            // Bark in the same strokes: the canvas's own brushwork stretched
            // up the trunk, between a violet-dark shadow and a warm umber,
            // so the trunk is painted like its crown and not smooth.
            const streak = dot(
                paint.brush(
                    "foliage",
                    vec2(p.x.add(p.z).mul(2.6), p.y.mul(0.5)).add(shift)
                ),
                vec3(0.3, 0.59, 0.11)
            );
            const grain = smoothstep(0.08, 0.32, streak);
            const bark = mix(
                vec3(0.05, 0.04, 0.08),
                vec3(0.24, 0.13, 0.06),
                grain
            )
                .mul(paint.relief(vec2(p.x.add(p.z).mul(1.4), p.y.mul(0.35))))
                .mul(moon.mul(0.55).add(0.55))
                .mul(mix(vec3(1.0), vec3(1.35, 1.15, 0.85), lamp));
            const leafy = step(0.5, part);
            const colour = mix(bark, leaf, leafy);
            // Alpha only cuts the sprays out (alphaTest). The last pass
            // draws no contour inside the green of a crown (post.ts).
            return vec4(
                paint.canvas(paint.haze(colour)),
                mix(f32(1.0), spray.a, isSpray)
            );
        })()
    );
    material.alphaTest = 0.45;
    material.side = THREE.DoubleSide;
    // Only the tips of the sprays stir; trunk and limbs stand still.
    const bend = attribute("bend", "float");
    const id = hash(f32(instanceIndex).add(0.37));
    const stir = sin(
        paint.time.mul(1.1).add(id.mul(6.283)).add(positionLocal.y.mul(9.0))
    )
        .mul(0.006)
        .mul(bend)
        .mul(bend);
    material.positionNode = positionLocal.add(
        vec3(stir, stir.mul(-0.4), stir.mul(0.7))
    );
    // For the easel's depth map: the same leaves, cut out the same way, so
    // the map keeps the sky seen between them (see world.ts).
    const depth = paintMaterial(
        Fn(() => {
            const isSpray = step(0.5, attribute("part", "float")).mul(
                step(1.5, attribute("part", "float")).oneMinus()
            );
            return vec4(
                paint.easelDistance,
                0.0,
                0.0,
                mix(f32(1.0), texture(leaves, uv()).a, isSpray)
            );
        })()
    );
    depth.alphaTest = material.alphaTest;
    depth.side = THREE.DoubleSide;
    depth.positionNode = material.positionNode;
    material.userData.easelDepth = depth;
    void cameraPosition;
    void normalize;
    return material;
}
