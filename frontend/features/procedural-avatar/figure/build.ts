import * as THREE from "three/webgpu";
import { renewNormals } from "./shape";
import type { FigureBuild } from "./style";

/**
 * A figure's build: how its body is proportioned. A style can give a
 * character another one, and the figure is rebuilt to it part by part:
 * each bone's share of the body is made longer, thicker or larger about
 * the bone, and the bones move with it, so the figure is still a figure
 * that stands and moves as before, only of another build.
 *
 * Lengths that show on a picture of a clothed character (how many heads
 * tall it is, how far its arms reach, how broad its shoulders are) are
 * given as they are read off one, as parts of its height. What clothes
 * hide (how thick a limb is under a sleeve) is given as a multiple of the
 * figure's own.
 */

type V3 = [number, number, number];

/** A figure's build as it stands, in the lengths a style gives one in. */
export interface BuildNow {
    /** From the floor to the crown of its head, metres. */
    height: number;
    /** How many of its own heads tall that is. */
    heads: number;
    /** Middle fingertip to middle fingertip, as a part of its height. */
    span: number;
    /** One arm's joint to the other's, as a part of its height. */
    shoulders: number;
}

/**
 * Where a rebuilt figure's head went: a point of the head as the figure
 * came is now at `to + (point - from) * scale`. What is drawn on a face is
 * worked out where the head came, so the drawing needs the way back.
 */
export interface HeadPlace {
    from: V3;
    to: V3;
    scale: number;
}

/** The bones a build is read from and given to, as VRM names them. */
const SIDES = ["left", "right"] as const;
const ARM = ["UpperArm", "LowerArm"] as const;
const LEG = ["UpperLeg", "LowerLeg"] as const;

/**
 * A place where flesh is put on round a bone: how far along the bone it
 * is centred and how far it reaches each way (0 at the bone's joint, 1 at
 * the next one), which way round the bone it lies (parts of forwards, up
 * and out to the side; all round if left out), and how much further out
 * the surface stands there with muscle and with fat, each at its most, as
 * a part of the bone's length. It is put on evenly, whatever dips and
 * ridges the surface has: flesh fills a body out, it does not deepen its
 * hollows.
 */
export interface Swell {
    along: [number, number];
    toward?: V3;
    /** How narrowly it keeps to that way round: broad if left out. */
    narrow?: number;
    muscle?: number;
    fat?: number;
}

/**
 * Where a body carries its muscle and its fat, bone by bone. Muscle sits
 * in its own places (the cap of the shoulder, the chest, the back under
 * the arms, the front and back of the upper arm and the thigh, the calf);
 * fat goes on all round, most at the belly, the waist and the seat.
 */
const FLESH: Record<string, Swell[]> = {
    // The trunk, as one piece from the hips' joint (0) to the base of
    // the neck (1); the seat and the crotch lie below 0.
    trunk: [
        // The belly, one dome from the groin to under the chest.
        { along: [0.18, 0.44], toward: [1, 0, 0], muscle: 0.008, fat: 0.21 },
        // The waist's sides and the small of the back.
        { along: [0.2, 0.42], toward: [0, 0, 1], muscle: 0.012, fat: 0.13 },
        { along: [0.2, 0.42], toward: [-1, 0, 0], muscle: 0.012, fat: 0.06 },
        // The seat and the hips.
        { along: [-0.15, 0.32], toward: [-1, 0, 0], muscle: 0.06, fat: 0.11 },
        { along: [-0.1, 0.32], toward: [0, 0, 1], muscle: 0.015, fat: 0.1 },
        // The chest: with muscle, a slab each side of its middle; with
        // fat, softer and lower.
        { along: [0.64, 0.22], toward: [1, 0, 0.35], muscle: 0.045 },
        { along: [0.56, 0.24], toward: [1, 0, 0.45], fat: 0.07 },
        // The back under the arms, and between the shoulders.
        { along: [0.55, 0.28], toward: [-0.7, 0, 0.7], muscle: 0.045 },
        { along: [0.5, 0.35], toward: [0, 0, 1], fat: 0.06 },
        { along: [0.75, 0.3], toward: [-1, 0, 0], muscle: 0.04, fat: 0.05 },
        // The ribs' whole round, and a little all over.
        { along: [0.65, 0.35], muscle: 0.018 },
        { along: [0.4, 0.9], fat: 0.022 },
    ],
    neck: [
        { along: [0.4, 0.9], muscle: 0.09, fat: 0.13 },
        { along: [0.25, 0.7], toward: [-0.8, 0, 0.6], muscle: 0.07 },
    ],
    Shoulder: [
        { along: [0.6, 0.7], toward: [0, 1, 0], muscle: 0.1, fat: 0.03 },
        { along: [0.5, 0.8], toward: [-1, 0.6, 0], muscle: 0.055, fat: 0.055 },
    ],
    UpperArm: [
        // The cap of the shoulder, the front and the back of the arm.
        { along: [0.12, 0.32], toward: [0, 1, 0], muscle: 0.09 },
        { along: [0.1, 0.3], muscle: 0.033 },
        { along: [0.58, 0.34], toward: [1, 0.4, 0], muscle: 0.075 },
        { along: [0.55, 0.38], toward: [-1, -0.4, 0], muscle: 0.068 },
        { along: [0.5, 0.65], muscle: 0.018, fat: 0.068 },
        { along: [0.5, 0.55], toward: [0, -1, 0], fat: 0.038 },
    ],
    LowerArm: [
        { along: [0.22, 0.4], muscle: 0.045, fat: 0.034 },
        { along: [0.7, 0.45], muscle: 0.008, fat: 0.014 },
    ],
    Hand: [{ along: [0.5, 1.2], fat: 0.03 }],
    UpperLeg: [
        // Under the seat, the front of the thigh, its back, its inside.
        { along: [0.08, 0.28], toward: [-1, 0, 0], muscle: 0.05, fat: 0.08 },
        { along: [0.45, 0.5], toward: [1, 0, 0.35], muscle: 0.065 },
        { along: [0.5, 0.45], toward: [-1, 0, 0], muscle: 0.045 },
        { along: [0.35, 0.65], muscle: 0.015, fat: 0.09 },
        { along: [0.25, 0.4], toward: [0, 0, -1], muscle: 0.016, fat: 0.04 },
    ],
    LowerLeg: [
        { along: [0.28, 0.32], toward: [-1, 0, 0], muscle: 0.05, fat: 0.016 },
        { along: [0.3, 0.5], muscle: 0.01, fat: 0.03 },
    ],
    Foot: [{ along: [0.5, 1.2], fat: 0.02 }],
};

/** The bones of the trunk, which carry its flesh as one. */
const TRUNK = ["hips", "spine", "chest", "upperChest"];

/** The joint each of those bones runs to. */
const NEXT: Record<string, string[]> = {
    neck: ["head"],
    Shoulder: ["UpperArm"],
    UpperArm: ["LowerArm"],
    LowerArm: ["Hand"],
    Hand: ["MiddleProximal"],
    UpperLeg: ["LowerLeg"],
    LowerLeg: ["Foot"],
    Foot: ["Toes"],
};

/**
 * How far past the body's middle the skin of a limb of one side may be
 * taken: half a millimetre, so the two sides close on one another and no
 * slit shows between them.
 */
const MEET = 0.0005;

/** A bone as flesh is put on it: where it runs, and what it carries. */
export interface Limb {
    from: V3;
    to: V3;
    /** Which side of the body it is on: 1 or -1, or 0 down the middle. */
    side: number;
    /**
     * Where the body's middle is across it, for a limb of one side: its
     * flesh takes its skin up to the middle, where the other side's
     * meets it, and not through it. Thighs press together; they do not
     * pass through one another.
     */
    middle?: number;
    swells: Swell[];
    /**
     * What it grows out of: up to `until` of the way along it, its flesh
     * is partly that other's, wholly so at its joint. The top of a thigh
     * is the hips' as much as the leg's.
     */
    under?: { limb: Limb; until: number };
    /** It stands on the floor: its flesh never takes its skin lower. */
    standing?: boolean;
}

/**
 * Put flesh on a figure: each vertex is moved out from the bones that
 * carry it, by as much as the muscle and the fat asked for swell the
 * body where it lies. `muscle` and `fat` are sliders: 0 leaves the figure
 * as it is, 1 is a great deal. The skin's normals turn as the surface
 * does, but for vertices `spared`, which keep theirs (where one mesh meets
 * another).
 */
export function putFlesh(
    meshes: THREE.SkinnedMesh[],
    limbs: Map<THREE.Object3D, Limb>,
    muscle: number,
    fat: number,
    forwardZ: number,
    spared: (bone: THREE.Object3D) => boolean = () => false
) {
    if (!muscle && !fat) return;
    // A swell's reach along a bone and round it, each fading smoothly.
    const along = (t: number, [middle, reach]: [number, number]) => {
        const u = Math.abs(t - middle) / reach;
        return u < 1 ? (1 - u * u) ** 2 : 0;
    };
    /**
     * How far along a limb a place lies, and how far a vertex there is
     * moved by the limb's own swells.
     */
    const swollen = (limb: Limb, at: V3): { t: number; by: V3 } => {
        const none = { t: 0, by: [0, 0, 0] as V3 };
        const axis: V3 = [
            limb.to[0] - limb.from[0],
            limb.to[1] - limb.from[1],
            limb.to[2] - limb.from[2],
        ];
        const length2 = axis[0] ** 2 + axis[1] ** 2 + axis[2] ** 2;
        if (length2 < 1e-10) return none;
        const t =
            ((at[0] - limb.from[0]) * axis[0] +
                (at[1] - limb.from[1]) * axis[1] +
                (at[2] - limb.from[2]) * axis[2]) /
            length2;
        // Which way out from the bone the vertex lies: from the nearest
        // place on the bone, which past either end of it is that end. A
        // surface that crosses the bone's line there (between the legs,
        // under the trunk) is then moved one way, not pulled apart.
        const near = Math.min(1, Math.max(0, t));
        const out = [0, 1, 2].map(
            (c) => at[c] - (limb.from[c] + axis[c] * near)
        ) as V3;
        const far = Math.hypot(out[0], out[1], out[2]);
        if (far < 1e-6) return { ...none, t };
        const side = limb.side || Math.sign(out[0]) || 1;
        let gain = 0;
        for (const swell of limb.swells) {
            const much = muscle * (swell.muscle ?? 0) + fat * (swell.fat ?? 0);
            if (!much) continue;
            let here = along(t, swell.along);
            if (!here) continue;
            if (swell.toward) {
                // Its own way round the bone: what of that way lies
                // across the bone, against the way out.
                const way: V3 = [
                    swell.toward[2] * side,
                    swell.toward[1],
                    swell.toward[0] * forwardZ,
                ];
                const down =
                    (way[0] * axis[0] + way[1] * axis[1] + way[2] * axis[2]) /
                    length2;
                const across = way.map((c, i) => c - axis[i] * down);
                const size = Math.hypot(...across);
                if (size < 1e-6) continue;
                const facing =
                    (across[0] * out[0] +
                        across[1] * out[1] +
                        across[2] * out[2]) /
                    (size * far);
                if (facing <= 0) continue;
                here *= facing ** (swell.narrow ?? 1.5);
            }
            gain += much * here;
        }
        // So far out, by the bone's length, the way the vertex lies.
        const move = (gain * Math.sqrt(length2)) / far;
        return { t, by: [out[0] * move, out[1] * move, out[2] * move] };
    };
    for (const mesh of meshes) {
        const { position, normal, skinIndex, skinWeight } =
            mesh.geometry.attributes;
        const bones = mesh.skeleton.bones;
        const p = position.array as Float32Array;
        const by = new Float32Array(p.length);
        const moved: number[] = [];
        for (let v = 0; v < position.count; v++) {
            const at: V3 = [p[v * 3], p[v * 3 + 1], p[v * 3 + 2]];
            let keeps = false;
            // Which side's limbs carry it, and where the middle is.
            let [sided, middle] = [0, 0];
            for (let k = 0; k < 4; k++) {
                const share = skinWeight.getComponent(v, k);
                if (!share) continue;
                const bone = bones[skinIndex.getComponent(v, k)];
                if (share > 0.02 && spared(bone)) keeps = true;
                const limb = limbs.get(bone);
                if (!limb) continue;
                if (limb.side && limb.middle !== undefined) {
                    sided += share * limb.side;
                    middle = limb.middle;
                }
                const own = swollen(limb, at);
                let move = own.by;
                if (limb.under && own.t < limb.under.until) {
                    // Near its joint, what it grows out of has a say.
                    const u = Math.max(0, own.t / limb.under.until);
                    const mix = u * u * (3 - 2 * u);
                    const other = swollen(limb.under.limb, at).by;
                    move = [0, 1, 2].map(
                        (c) => other[c] + (own.by[c] - other[c]) * mix
                    ) as V3;
                }
                if (limb.standing && move[1] < 0) move = [move[0], 0, move[2]];
                for (let c = 0; c < 3; c++) by[v * 3 + c] += share * move[c];
            }
            if (sided) {
                // A limb of one side keeps to its side: no nearer the
                // other than the middle, or than it already was.
                const side = Math.sign(sided);
                const was = (at[0] - middle) * side;
                const least = Math.min(was, -MEET);
                if (was + by[v * 3] * side < least)
                    by[v * 3] = (least - was) * side;
            }
            if (by[v * 3] || by[v * 3 + 1] || by[v * 3 + 2])
                moved.push(keeps ? -v - 1 : v);
        }
        if (!moved.length) continue;
        const before = Float32Array.from(p);
        for (let i = 0; i < p.length; i++) p[i] += by[i];
        position.needsUpdate = true;
        const n = normal?.array as Float32Array | undefined;
        const index = mesh.geometry.index?.array;
        if (n && index) {
            // What moved turns as its surface turned there. Its normal
            // was drawn, not worked out from its triangles (a crease is
            // two normals in one place; a fold is shaded softer than it
            // is), so it is not replaced: it is turned by as much as the
            // surface was.
            const turning = moved.filter((v) => v >= 0);
            const [was, now] = [before, p].map((places) => {
                const faced = new Float32Array(n.length);
                renewNormals(places, faced, index, turning);
                return faced;
            });
            const turn = new THREE.Quaternion();
            const [from, to, drawn] = [0, 1, 2].map(() => new THREE.Vector3());
            for (const v of turning) {
                from.fromArray(was, v * 3);
                to.fromArray(now, v * 3);
                if (from.lengthSq() < 0.5 || to.lengthSq() < 0.5) continue;
                turn.setFromUnitVectors(from, to);
                drawn
                    .fromArray(n, v * 3)
                    .applyQuaternion(turn)
                    .normalize()
                    .toArray(n, v * 3);
            }
            normal.needsUpdate = true;
        }
        mesh.geometry.computeBoundingBox();
        mesh.geometry.computeBoundingSphere();
    }
}

/**
 * What this needs of a VRM's humanoid: its bones, and where it keeps the
 * pose they rest in for whatever drives them.
 */
export interface Humanoid {
    getRawBoneNode(name: string): THREE.Object3D | null;
    getNormalizedBoneNode?(name: string): THREE.Object3D | null;
    rawRestPose?: Record<string, { position?: number[] }>;
    normalizedRestPose?: Record<string, { position?: number[] }>;
    humanBones?: Record<string, unknown>;
}

/** Where a bone rests in the figure's own space: its bones do not turn. */
function restOf(bone: THREE.Object3D, root: THREE.Object3D): V3 {
    const at: V3 = [0, 0, 0];
    for (
        let node: THREE.Object3D | null = bone;
        node && node !== root;
        node = node.parent
    ) {
        at[0] += node.position.x;
        at[1] += node.position.y;
        at[2] += node.position.z;
    }
    return at;
}

/**
 * How a figure is built, read off its bones, its head and how far its
 * fingertips reach: `reach` is from one to the other, metres.
 */
export function buildOf(
    humanoid: Humanoid,
    root: THREE.Object3D,
    height: number,
    headHeight: number,
    reach: number
): BuildNow | null {
    const joint = (name: string) => {
        const bone = humanoid.getRawBoneNode(name);
        return bone && restOf(bone, root);
    };
    const [left, right] = [joint("leftUpperArm"), joint("rightUpperArm")];
    if (!left || !right) return null;
    return {
        height,
        heads: height / headHeight,
        span: reach / height,
        shoulders: Math.abs(left[0] - right[0]) / height,
    };
}

/**
 * Rebuild a figure to a build. `meshes` are its skinned meshes, each with
 * the expressions it carries as offsets (`morphs`); `height` is how tall
 * it stands, `headHeight` its head from crown to chin and `reach` its
 * fingertips from one to the other, all as it comes; `forwardZ` is which
 * way it faces along z. Says where its head went, if that moved or
 * changed size.
 */
export function rebuildFigure(
    humanoid: Humanoid,
    root: THREE.Object3D,
    meshes: { mesh: THREE.SkinnedMesh; morphs: Float32Array[] }[],
    build: FigureBuild,
    height: number,
    headHeight: number,
    reach: number,
    forwardZ = -1
): HeadPlace | null {
    const now = buildOf(humanoid, root, height, headHeight, reach);
    if (!now) return null;
    // Only so much of the build as is asked for: the rest stays the
    // figure's own.
    const amount = Math.min(1, Math.max(0, build.amount ?? 1));
    // Muscle and fat are sliders of their own: all of each is taken,
    // from none (0) to the most there is (1).
    const slider = (value: number | undefined) =>
        Math.min(1, Math.max(0, value ?? 0));
    const [muscle, fat] = [slider(build.muscle), slider(build.fat)];
    const part = (own: number, wanted: number | undefined) =>
        wanted === undefined ? undefined : own + (wanted - own) * amount;
    const times = (by: number | undefined) => 1 + ((by ?? 1) - 1) * amount;
    const pair = (by: [number, number] | undefined): [number, number] => [
        times(by?.[0]),
        times(by?.[1]),
    ];
    const heads = part(now.heads, build.heads);
    const span = part(now.span, build.span);
    const shoulders = part(now.shoulders, build.shoulders);
    const square = (build.square ?? 0) * amount;
    const bone = (name: string) => humanoid.getRawBoneNode(name);

    // Every bone of the figure, with where it rests.
    const bones = new Set<THREE.Object3D>();
    for (const { mesh } of meshes)
        for (const b of mesh.skeleton.bones) bones.add(b);
    const rest = new Map<THREE.Object3D, V3>();
    for (const b of bones) rest.set(b, restOf(b, root));

    // What becomes of each bone's share of the body: stretched along
    // each axis about where the bone rests. A bone not named here does
    // as the one it hangs from does.
    const stretch = new Map<THREE.Object3D, V3>();
    const set = (name: string, by: V3) => {
        const b = bone(name);
        if (b) stretch.set(b, by);
    };
    // This figure's own frame, on top of its character's build.
    const own = (by: number | undefined) =>
        Number.isFinite(by) && by > 0 ? by : 1;
    const frame = build.frame ?? {};
    const framed = ([wide, deep]: [number, number], by: number | undefined) =>
        [wide * own(by), deep * own(by)] as [number, number];
    // Its character's chest is what its shoulders are counted from.
    const [chestOwn] = pair(build.chest);
    const [chestWide, chestDeep] = framed(pair(build.chest), frame.chest);
    const [waistWide, waistDeep] = framed(pair(build.waist), frame.waist);
    const [hipsWide, hipsDeep] = framed(pair(build.hips), frame.hips);
    set("hips", [hipsWide, 1, hipsDeep]);
    set("spine", [waistWide, 1, waistDeep]);
    set("chest", [chestWide, 1, chestDeep]);
    set("upperChest", [chestWide, 1, chestDeep]);

    // The head: the size that makes the figure so many heads tall.
    const head = bone("head");
    const neck = bone("neck");
    const headBy = heads ? now.heads / heads : 1;
    set("head", [headBy, headBy, headBy]);
    // The neck: as long as keeps the crown where it was.
    let neckLong = 1;
    if (head && neck && headBy !== 1) {
        const [at, under] = [rest.get(head), rest.get(neck)];
        const crownOver = height - at[1];
        neckLong =
            (height - crownOver * headBy - under[1]) / (at[1] - under[1]);
    }
    const neckThick = times(build.neck) * own(frame.neck);
    set("neck", [neckThick, neckLong, neckThick]);

    // The shoulders: each collar bone as long as puts the arm's joint
    // where the breadth asked for has it, the chest's own width counted,
    // and rising towards its outer end by as much as the joint is to be
    // carried higher.
    const lift = new Map<THREE.Object3D, number>();
    const armThick = times(build.arms) * own(frame.arms);
    const handBy = times(build.hands);
    for (const side of SIDES) {
        const collar = bone(`${side}Shoulder`);
        const upper = bone(`${side}UpperArm`);
        const lower = bone(`${side}LowerArm`);
        const hand = bone(`${side}Hand`);
        if (!upper || !lower || !hand) continue;
        const middle = rest.get(bone("upperChest") ?? bone("chest") ?? upper);
        const out = (b: THREE.Object3D) => Math.abs(rest.get(b)[0] - middle[0]);
        // Where its character's build has the arm's joint, and where
        // its own frame then does.
        const built = shoulders
            ? (shoulders * height) / 2
            : collar
            ? out(collar) * chestOwn + (out(upper) - out(collar))
            : out(upper) * chestOwn;
        const wanted = built * own(frame.shoulders);
        if (collar) {
            const long = out(upper) - out(collar);
            set(`${side}Shoulder`, [
                long > 1e-6 ? (wanted - out(collar) * chestWide) / long : 1,
                1,
                1,
            ]);
            if (square && long > 1e-6)
                lift.set(collar, (square * height) / long);
        }
        // The arm: as long as makes the span asked for, the hands
        // their own size.
        const armLength = out(hand) - out(upper);
        const handLength = reach / 2 - out(hand);
        // (Counted from where the character's joint is: a figure
        // broader than its character has arms as long as its.)
        const armLong = span
            ? ((span * height) / 2 - built - handLength * handBy) / armLength
            : 1;
        for (const part of ARM)
            set(`${side}${part}`, [armLong, armThick, armThick]);
        set(`${side}Hand`, [handBy, handBy, handBy]);
    }
    const legThick = times(build.legs) * own(frame.legs);
    const footBy = times(build.feet);
    for (const side of SIDES) {
        for (const part of LEG) set(`${side}${part}`, [legThick, 1, legThick]);
        // A foot grows forwards and sideways from the ankle, and stays
        // on the floor.
        set(`${side}Foot`, [footBy, 1, footBy]);
    }

    // Each bone's new place: where the bone it hangs from takes it.
    const by = (b: THREE.Object3D): V3 => {
        for (
            let node: THREE.Object3D | null = b;
            node && node !== root;
            node = node.parent
        ) {
            const own = stretch.get(node);
            if (own) return own;
        }
        return [1, 1, 1];
    };
    const moved = new Map<THREE.Object3D, V3>();
    const place = (b: THREE.Object3D): V3 => {
        const known = moved.get(b);
        if (known) return known;
        const parent = b.parent;
        let to = rest.get(b);
        if (parent && bones.has(parent)) {
            const [from, at, scale] = [
                rest.get(parent),
                place(parent),
                by(parent),
            ];
            const rise = (lift.get(parent) ?? 0) * Math.abs(to[0] - from[0]);
            to = [0, 1, 2].map(
                (k) => at[k] + (to[k] - from[k]) * scale[k]
            ) as V3;
            to[1] += rise;
        }
        moved.set(b, to);
        return to;
    };
    for (const b of bones) place(b);
    const changed = [...bones].some((b) => {
        const [from, to, scale] = [rest.get(b), moved.get(b), by(b)];
        return (
            scale.some((s) => Math.abs(s - 1) > 1e-9) ||
            from.some((c, k) => Math.abs(c - to[k]) > 1e-9)
        );
    });
    // Its flesh: muscle and fat, put on round the bones where they
    // rest. The head carries none, and what it shares a seam with keeps
    // the way it faces.
    const flesh = () => {
        if (!muscle && !fat) return;
        const limbs = new Map<THREE.Object3D, Limb>();
        const middle = moved.get(bone("hips") ?? [...bones][0])[0];
        const lay = (name: string, kind: string, prefix: string) => {
            const b = bone(name);
            const next = (NEXT[kind] ?? [])
                .map((n) => bone(prefix ? `${prefix}${n}` : n))
                .find(Boolean);
            if (!b || !next || !FLESH[kind]) return;
            const from = moved.get(b);
            limbs.set(b, {
                from,
                to: moved.get(next) ?? from,
                side: prefix ? Math.sign(from[0] - middle) || 1 : 0,
                middle: prefix ? middle : undefined,
                swells: FLESH[kind],
            });
        };
        for (const kind of Object.keys(NEXT))
            if (kind[0] === kind[0].toLowerCase()) lay(kind, kind, "");
            else for (const side of SIDES) lay(`${side}${kind}`, kind, side);
        // Its feet are on the floor, and stay on it.
        for (const side of SIDES) {
            const foot = limbs.get(bone(`${side}Foot`));
            if (foot) foot.standing = true;
        }
        // The trunk is one piece, whichever of its bones carries a
        // vertex of it.
        const [low, high] = [bone("hips"), bone("neck")];
        if (low && high) {
            const trunk: Limb = {
                from: moved.get(low),
                to: moved.get(high),
                side: 0,
                swells: FLESH.trunk,
            };
            for (const name of TRUNK) {
                const b = bone(name);
                if (b) limbs.set(b, trunk);
            }
            // The tops of the thighs grow out of it.
            for (const side of SIDES) {
                const leg = limbs.get(bone(`${side}UpperLeg`));
                if (leg) leg.under = { limb: trunk, until: 0.35 };
            }
        }
        const ofHead = new Set<THREE.Object3D>();
        head?.traverse((b) => ofHead.add(b));
        putFlesh(
            meshes.map(({ mesh }) => mesh),
            limbs,
            muscle,
            fat,
            forwardZ,
            (b) => ofHead.has(b)
        );
    };
    // Flesh alone moves no bone: the figure is otherwise left exactly
    // as it was.
    if (!changed) {
        flesh();
        return null;
    }

    // The body: each vertex goes where its bones take it, by their
    // shares of it; what an expression moves it by is stretched alike,
    // and its normal turns as the surface does.
    for (const { mesh, morphs } of meshes) {
        const { position, normal, skinIndex, skinWeight } =
            mesh.geometry.attributes;
        const skeleton = mesh.skeleton.bones;
        const p = position.array as Float32Array;
        const n = normal?.array as Float32Array | undefined;
        for (let v = 0; v < position.count; v++) {
            const to = [0, 0, 0];
            const turned = [0, 0, 0];
            const grown = [0, 0, 0];
            let whole = 0;
            for (let k = 0; k < 4; k++) {
                const share = skinWeight.getComponent(v, k);
                if (!share) continue;
                const b = skeleton[skinIndex.getComponent(v, k)];
                const [from, at, scale] = [rest.get(b), moved.get(b), by(b)];
                whole += share;
                for (let c = 0; c < 3; c++) {
                    to[c] +=
                        share * (at[c] + (p[v * 3 + c] - from[c]) * scale[c]);
                    grown[c] += share * scale[c];
                    if (n) turned[c] += (share * n[v * 3 + c]) / scale[c];
                }
                // A bone that rises towards its outer end takes what it
                // carries up with it, and tips its surface.
                const per = lift.get(b);
                if (per) {
                    const across = p[v * 3] - from[0];
                    to[1] += share * per * Math.abs(across);
                    if (n)
                        turned[0] -=
                            (share * per * Math.sign(across) * n[v * 3 + 1]) /
                            scale[0];
                }
            }
            if (!whole) continue;
            for (let c = 0; c < 3; c++) {
                p[v * 3 + c] = to[c] / whole;
                for (const morph of morphs)
                    morph[v * 3 + c] *= grown[c] / whole;
            }
            if (n) {
                const length = Math.hypot(turned[0], turned[1], turned[2]);
                if (length > 1e-9)
                    for (let c = 0; c < 3; c++)
                        n[v * 3 + c] = turned[c] / length;
            }
        }
        position.needsUpdate = true;
        if (normal) normal.needsUpdate = true;
    }

    // The bones: each rests where it was taken, and the figure is bound
    // to them there.
    const shift = (b: THREE.Object3D): V3 => {
        const [from, to] = [rest.get(b), moved.get(b)];
        return [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
    };
    const local = new Map<THREE.Object3D, V3>();
    for (const b of bones) {
        const own = shift(b);
        const above =
            b.parent && bones.has(b.parent) ? shift(b.parent) : [0, 0, 0];
        local.set(b, [own[0] - above[0], own[1] - above[1], own[2] - above[2]]);
    }
    for (const [b, d] of local)
        b.position.set(
            b.position.x + d[0],
            b.position.y + d[1],
            b.position.z + d[2]
        );
    const skeletons = new Set(meshes.map(({ mesh }) => mesh.skeleton));
    const back = new THREE.Matrix4();
    for (const skeleton of skeletons) {
        skeleton.bones.forEach((b, i) => {
            const d = shift(b);
            skeleton.boneInverses[i].multiply(
                back.makeTranslation(-d[0], -d[1], -d[2])
            );
        });
    }
    // The poses a VRM is driven through start from where its bones
    // rest: they are told where that now is.
    const named = new Map<THREE.Object3D, string>();
    for (const name of Object.keys(humanoid.humanBones ?? {})) {
        const raw = humanoid.getRawBoneNode(name);
        if (raw) named.set(raw, name);
    }
    const add = (pose: { position?: number[] } | undefined, d: V3) => {
        if (pose?.position)
            pose.position = pose.position.map((c, k) => c + d[k]);
    };
    for (const [raw, name] of named) {
        add(humanoid.rawRestPose?.[name], local.get(raw) ?? [0, 0, 0]);
        // The bone it is driven by hangs from the nearest bone above
        // that has a name of its own.
        let above = raw.parent;
        while (above && !named.has(above)) above = above.parent;
        const own = shift(raw);
        const over = above ? shift(above) : [0, 0, 0];
        const d: V3 = [own[0] - over[0], own[1] - over[1], own[2] - over[2]];
        const driven = humanoid.getNormalizedBoneNode?.(name);
        if (driven)
            driven.position.set(
                driven.position.x + d[0],
                driven.position.y + d[1],
                driven.position.z + d[2]
            );
        add(humanoid.normalizedRestPose?.[name], d);
    }
    for (const { mesh } of meshes) {
        mesh.geometry.computeBoundingBox();
        mesh.geometry.computeBoundingSphere();
    }

    flesh();
    if (!head) return null;
    const [from, to] = [rest.get(head), moved.get(head)];
    return headBy === 1 && from.every((c, k) => Math.abs(c - to[k]) < 1e-9)
        ? null
        : { from, to, scale: headBy };
}
