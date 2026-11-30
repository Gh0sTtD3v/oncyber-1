import * as THREE from "three/webgpu";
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
 * fingertips from one to the other, all as it comes. Says where its head
 * went, if that moved or changed size.
 */
export function rebuildFigure(
    humanoid: Humanoid,
    root: THREE.Object3D,
    meshes: { mesh: THREE.SkinnedMesh; morphs: Float32Array[] }[],
    build: FigureBuild,
    height: number,
    headHeight: number,
    reach: number
): HeadPlace | null {
    const now = buildOf(humanoid, root, height, headHeight, reach);
    if (!now) return null;
    // Only so much of the build as is asked for: the rest stays the
    // figure's own.
    const amount = Math.min(1, Math.max(0, build.amount ?? 1));
    if (!amount) return null;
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
    const [chestWide, chestDeep] = pair(build.chest);
    const [waistWide, waistDeep] = pair(build.waist);
    const [hipsWide, hipsDeep] = pair(build.hips);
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
    const neckThick = times(build.neck);
    set("neck", [neckThick, neckLong, neckThick]);

    // The shoulders: each collar bone as long as puts the arm's joint
    // where the breadth asked for has it, the chest's own width counted,
    // and rising towards its outer end by as much as the joint is to be
    // carried higher.
    const lift = new Map<THREE.Object3D, number>();
    const armThick = times(build.arms);
    const handBy = times(build.hands);
    for (const side of SIDES) {
        const collar = bone(`${side}Shoulder`);
        const upper = bone(`${side}UpperArm`);
        const lower = bone(`${side}LowerArm`);
        const hand = bone(`${side}Hand`);
        if (!upper || !lower || !hand) continue;
        const middle = rest.get(bone("upperChest") ?? bone("chest") ?? upper);
        const out = (b: THREE.Object3D) => Math.abs(rest.get(b)[0] - middle[0]);
        const wanted = shoulders
            ? (shoulders * height) / 2
            : collar
            ? out(collar) * chestWide + (out(upper) - out(collar))
            : out(upper) * chestWide;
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
        const armLong = span
            ? ((span * height) / 2 - wanted - handLength * handBy) / armLength
            : 1;
        for (const part of ARM)
            set(`${side}${part}`, [armLong, armThick, armThick]);
        set(`${side}Hand`, [handBy, handBy, handBy]);
    }
    const legThick = times(build.legs);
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
    if (!changed) return null;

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
    if (!head) return null;
    const [from, to] = [rest.get(head), moved.get(head)];
    return headBy === 1 && from.every((c, k) => Math.abs(c - to[k]) < 1e-9)
        ? null
        : { from, to, scale: headBy };
}
