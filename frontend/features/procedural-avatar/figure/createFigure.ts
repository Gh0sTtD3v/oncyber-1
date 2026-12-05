import * as THREE from "three/webgpu";
import { uniform } from "three/tsl";
import {
    FIGURE_FORMAT,
    FIGURE_MATERIALS,
    decodeThin,
    encodeRound,
    encodeThin,
    partId,
    type FigureInfo,
} from "./format";
import { TriangleTree } from "./bake";
import { buildOf, rebuildFigure, type HeadPlace, type Humanoid } from "./build";
import {
    HAIR_TRUE,
    buildHair,
    layLocks,
    locksOf,
    scalpOf,
    type HairCut,
} from "./hair";
import { cutOf } from "./hairCuts";
import { createFigureLevels, levelFor, levelTolerance } from "./levels";
import {
    BROW_SHADOW_REACH,
    FACE_MOTION,
    createFigureMaterials,
    moveFace,
    type FigureFrames,
} from "./shading";
import {
    depthFinder,
    expressionOf,
    eyeWarp,
    faceLevels,
    faceMarks,
    faceWarp,
    layBrow,
    levelsWarp,
    measureBrow,
    measureNose,
    measureProfile,
    chinFeatures,
    profileOf,
    profileWarp,
    openingFrame,
    outlineWarp,
    raiseNose,
    mouthBendWarp,
    renewNormals,
    shutLips,
    roundEar,
    silhouette,
    surfacePatch,
    warpGeometry,
    wearMorphs,
    type BrowLine,
    type EarFrame,
    type FaceProfile,
    type ShapeGeometry,
    type V3,
} from "./shape";

type FaceStand = Pick<FaceProfile, "upper" | "line" | "lower" | "chin">;

/** How deep the shade a nose casts under itself is, left as the light has it. */
const NOSE_SHADE = 0.55;
import type { FigureStyle } from "./style";
import { easeSeat, limbsOf } from "./suit";

/** What this needs of a loaded VRM. */
interface Vrm {
    scene: THREE.Object3D;
    humanoid: Humanoid;
    /** What plays the figure's expressions, where it has them. */
    expressionManager?: unknown;
    /** What turns its eyes, where it has that. */
    lookAt?: { offsetFromHeadBone?: THREE.Vector3 };
}

/**
 * How much of its face a figure can move.
 *
 * - `full`: every expression the figure has (54: blinks, the mouth's
 *   shapes for speech, moods, each eye and brow on its own), played as a
 *   VRM's are. For a figure seen close: the visitor's own, a portrait.
 * - `basic`: it blinks and opens its mouth, each by one number, and
 *   nothing else. It carries no morph targets, so it costs less to make,
 *   to keep and to draw, and many can be drawn as one mesh: for figures
 *   in a world.
 *
 * Both are the same character, vertex for vertex, at rest.
 */
export type FigureForm = "full" | "basic";

export interface StyleFigureOptions {
    /** `full` if left out. */
    form?: FigureForm;
}

/**
 * The expressions the basic form keeps: each eye shut, which together are
 * its blink, and an open mouth.
 */
const BASIC_MOTION = ["EYE_Close_L", "EYE_Close_R", "MTH_A"] as const;

/** Where the brow's line runs on the figure's own strip, by default. */
const OWN_BROW = [
    { along: 0.1, up: 0.44 },
    { along: 0.32, up: 0.49 },
    { along: 0.55, up: 0.5 },
    { along: 0.78, up: 0.46 },
    { along: 0.95, up: 0.38 },
];

const shapeOf = (mesh: THREE.Mesh): ShapeGeometry => ({
    position: mesh.geometry.attributes.position.array as Float32Array,
    morphs: (mesh.geometry.morphAttributes.position || []).map(
        (attribute) => attribute.array as Float32Array
    ),
});

/**
 * Make a loaded figure into a character: reshape its face, lay its brows
 * and replace its materials with ones that draw the style. The figure is
 * changed in place, so load one for each character. `options.form` says
 * how much of its face it keeps able to move.
 */
export function styleFigure(
    vrm: Vrm,
    style: FigureStyle,
    options: StyleFigureOptions = {}
) {
    const form: FigureForm = options.form ?? "full";
    const info = vrm.scene.userData.figure as FigureInfo | undefined;
    if (!info || info.format !== FIGURE_FORMAT)
        throw new Error("Not a figure this version can style");
    const found: Partial<Record<"body" | "face" | "ink", THREE.SkinnedMesh>> =
        {};
    vrm.scene.traverse((object) => {
        const mesh = object as THREE.SkinnedMesh;
        if (!mesh.isSkinnedMesh) return;
        const name = (mesh.material as THREE.Material).name;
        for (const key of ["body", "face", "ink"] as const)
            if (name === FIGURE_MATERIALS[key]) found[key] = mesh;
    });
    const { body, face, ink } = found;
    if (!body || !face || !ink) throw new Error("The figure is incomplete");
    for (const mesh of [body, face, ink]) packVertexData(mesh.geometry);
    // The ink is drawn flat: which way its pieces face is never asked.
    ink.geometry.deleteAttribute("normal");

    const facePosition = face.geometry.attributes.position;
    const facePart = face.geometry.getAttribute("part");
    const isSkin = (v: number) =>
        Math.round(facePart.getX(v) * 255) === partId("skin");
    const { eyes, mouth } = info.landmarks;
    const mean = (vertices: number[], axis: number) =>
        vertices.reduce(
            (sum, v) => sum + facePosition.getComponent(v, axis),
            0
        ) / vertices.length;
    // The face is at the front of the head: the eyes are forward of the
    // head's middle.
    face.geometry.computeBoundingBox();
    const middleZ =
        (face.geometry.boundingBox.min.z + face.geometry.boundingBox.max.z) / 2;
    const forwardZ = Math.sign(mean(eyes.left.loop, 2) - middleZ) || 1;
    const leftSign = Math.sign(mean(eyes.left.loop, 0)) || 1;

    // Shape: the expressions the character always wears, then its own
    // features, applied to everything in reach.
    const names: string[] =
        (face.userData.targetNames as string[]) ||
        Object.keys(face.morphTargetDictionary || {});
    const shapes = [face, ink, body].map(shapeOf);
    for (const shape of shapes.slice(0, 2))
        wearMorphs(shape, names, style.shape.morphs, info.composites);
    if (form === "basic")
        // Of all its expressions the basic form keeps these, each as how
        // far it moves every vertex; from here on only they are carried
        // through the reshaping.
        [face, ink].forEach((mesh, i) => {
            const kept = BASIC_MOTION.map((name) =>
                expressionOf(shapes[i], names, name, info.composites)
            );
            shapes[i].morphs = kept;
            mesh.geometry.morphAttributes.position = kept.map(
                (travel) => new THREE.BufferAttribute(travel, 3)
            );
        });
    const marksNow = () =>
        faceMarks(facePosition.array, isSkin, info.landmarks, forwardZ);
    /** An opening's first corner, and its width seen from the front. */
    const cornerOf = (rim: typeof mouth) => ({
        x: facePosition.getX(rim.loop[0]),
        y: facePosition.getY(rim.loop[0]),
        width: Math.abs(
            facePosition.getX(rim.loop[rim.turn]) -
                facePosition.getX(rim.loop[0])
        ),
    });
    // The figure's own eyes, before anything is reshaped: what a style
    // gives in eye widths is counted in these, made the style's size.
    const own = { left: cornerOf(eyes.left), right: cornerOf(eyes.right) };
    const eyeScale = style.eyes.outline ? style.eyes.size ?? 1 : 1;
    // An eye's width as the style has it: what it counts lengths in.
    const eyeUnit = ((own.left.width + own.right.width) / 2) * eyeScale;
    // The mouth's width: scaled about its middle until its corners are
    // as far apart as asked. What lies round it gives way by degrees, so
    // it takes a few goes.
    const wide = style.shape.lips?.width;
    if (wide !== undefined)
        for (let round = 0; round < 6; round++) {
            const scale = (wide * eyeUnit) / cornerOf(mouth).width;
            if (Math.abs(scale - 1) < 0.004) break;
            const warp = faceWarp(
                [
                    {
                        name: "mouth's width",
                        at: "mouth",
                        radius: 0.04,
                        scale: [scale, 1, 1],
                    },
                ],
                marksNow(),
                forwardZ
            );
            for (const shape of shapes) warpGeometry(shape, warp);
        }
    // The chin's breadth and length, then whatever else the style
    // changes locally.
    const features = [
        ...chinFeatures(style.shape.chin, eyeUnit),
        ...style.shape.features,
    ];
    if (features.length) {
        const marks = marksNow();
        const warp = faceWarp(features, marks, forwardZ);
        for (const shape of shapes) warpGeometry(shape, warp);
    }
    // The lips, brought to meet where what the character wears left
    // them apart or one behind the other.
    if (style.shape.lips?.shut) {
        shutLips(
            { ...shapes[0], normal: normalsOf(face) },
            face.geometry.index.array,
            mouth
        );
        face.geometry.attributes.normal.needsUpdate = true;
    }
    // The line where they meet, bent as the character's is.
    const curve = style.shape.lips?.curve;
    if (curve !== undefined) {
        const at = (v: number): V3 => [
            facePosition.getX(v),
            facePosition.getY(v),
            facePosition.getZ(v),
        ];
        const ends: [V3, V3] = [at(mouth.loop[0]), at(mouth.loop[mouth.turn])];
        // Its middle now: of both lips' edges, half way along each.
        const middle =
            (facePosition.getY(mouth.loop[Math.round(mouth.turn / 2)]) +
                facePosition.getY(
                    mouth.loop[
                        Math.round((mouth.turn + mouth.loop.length) / 2) %
                            mouth.loop.length
                    ]
                )) /
            2;
        const bend = curve * eyeUnit - (middle - (ends[0][1] + ends[1][1]) / 2);
        if (Math.abs(bend) > 1e-6) {
            const warp = mouthBendWarp(ends, bend);
            warpGeometry({ ...shapes[0], normal: normalsOf(face) }, warp);
            face.geometry.attributes.normal.needsUpdate = true;
        }
    }

    // The head: how long the face is, then its outline. Only what the
    // head's bone carries is moved, the neck by as much as it follows
    // the head, and the skin's normals turn with it.
    const { head } = style.shape;
    let headNow: FigureHead | null = null;
    let profileOfFace: FaceProfile | null = null;
    // Where a nose of the character's own casts its shade, if it has one.
    let noseShade: FigureFrames["noseShade"] | null = null;
    {
        const unit = ((own.left.width + own.right.width) / 2) * eyeScale;
        const centre = (own.left.x + own.right.x) / 2;
        const eyeLine =
            (own.left.y + own.right.y) / 2 +
            (style.eyes.outline ? style.eyes.inset?.[1] ?? 0 : 0) *
                ((own.left.width + own.right.width) / 2);
        const bone = vrm.humanoid.getRawBoneNode("head");
        const carried = [face, ink, body].map((mesh) => headShare(mesh, bone));
        const skinned = [
            { ...shapes[0], normal: normalsOf(face) },
            shapes[1],
            { ...shapes[2], normal: normalsOf(body) },
        ];
        const bodyPosition = body.geometry.attributes.position;
        const crownNow = () => {
            let top = -Infinity;
            for (let v = 0; v < facePosition.count; v++)
                top = Math.max(top, facePosition.getY(v));
            for (let v = 0; v < bodyPosition.count; v++)
                if (carried[2][v] > 0.999)
                    top = Math.max(top, bodyPosition.getY(v));
            return top;
        };
        const noseNow = () =>
            measureNose(
                facePosition.array,
                isSkin,
                info.landmarks,
                forwardZ,
                centre,
                eyeLine,
                unit
            );
        // Where the nose ends is read as its own measuring reads it.
        const levelsNow = () => {
            const levels = faceLevels(
                facePosition.array,
                isSkin,
                info.landmarks,
                forwardZ,
                centre
            );
            const nose = noseNow();
            return nose ? { ...levels, nose: nose.root[0] } : levels;
        };
        const amount = head?.amount ?? 1;
        const towards = (own: number, wanted: number) =>
            own + (wanted - own) * amount;
        if (head?.levels) {
            const now = levelsNow();
            const want = head.levels;
            const from = [
                eyeLine + 1.05 * unit,
                eyeLine - 0.25 * unit,
                now.nose,
                now.mouth,
                now.chin,
            ];
            const to = [
                from[0],
                from[1],
                towards(now.nose, eyeLine - want.nose * unit),
                towards(now.mouth, eyeLine - want.mouth * unit),
                towards(now.chin, eyeLine - want.chin * unit),
            ];
            if (want.crown !== undefined) {
                from.push(crownNow());
                to.push(towards(from[5], eyeLine + want.crown * unit));
            }
            const warp = levelsWarp(from, to);
            skinned.forEach((shape, i) =>
                warpGeometry(shape, warp, carried[i])
            );
        }
        // The face's own outline: its skin without the ears; above the
        // eyes, the skull behind it as well.
        const ears = new Set<number>();
        for (const ear of [
            info.landmarks.ears.left,
            info.landmarks.ears.right,
        ]) {
            const root = new Set(ear.root);
            for (const v of ear.all) if (!root.has(v)) ears.add(v);
        }
        const widthNow = () => {
            const ofFace = silhouette(
                [
                    {
                        position: facePosition.array,
                        indices: face.geometry.index.array,
                        keep: (a, b, c) =>
                            isSkin(a) &&
                            !ears.has(a) &&
                            !ears.has(b) &&
                            !ears.has(c),
                    },
                ],
                centre
            );
            const ofSkull = silhouette(
                [
                    {
                        position: bodyPosition.array,
                        indices: body.geometry.index.array,
                        keep: (a, b, c) =>
                            carried[2][a] > 0.999 &&
                            carried[2][b] > 0.999 &&
                            carried[2][c] > 0.999,
                    },
                ],
                centre
            );
            return (y: number) => {
                const down = (eyeLine - y) / unit;
                const skull = down < 0.8 ? ofSkull(y) : 0;
                const fade = Math.min(1, Math.max(0, (0.8 - down) / 0.6));
                return Math.max(ofFace(y), skull * fade);
            };
        };
        if (head?.outline) {
            const width = widthNow();
            const wanted = (down: number) => {
                const points = head.outline;
                if (down <= points[0][1]) return points[0][0];
                for (let i = 1; i < points.length; i++)
                    if (down <= points[i][1]) {
                        const [a, b] = [points[i - 1], points[i]];
                        const t = (down - a[1]) / (b[1] - a[1] || 1);
                        return a[0] + (b[0] - a[0]) * t;
                    }
                return 0;
            };
            // How much wider at each height, evened out; where the head
            // is too narrow to say (the tip of the chin, the top of the
            // skull), as much as at the nearest height that can.
            const step = 0.002;
            const top = crownNow();
            const bottom = levelsNow().chin;
            const count = Math.ceil((top - bottom) / step) + 1;
            const atEyes = (wanted(0) * unit) / (width(eyeLine) || 1);
            // The outline runs down to its own chin; the face may end
            // higher or lower, and is set against it part for part.
            const reach =
                head.outline[head.outline.length - 1][1] /
                ((eyeLine - bottom) / unit);
            let widen = Array.from({ length: count }, (_, i) => {
                const y = bottom + i * step;
                const now = width(y);
                if (now < 0.25 * unit) return NaN;
                const down = (eyeLine - y) / unit;
                const ratio =
                    down < 0 ? atEyes : (wanted(down * reach) * unit) / now;
                return towards(1, Math.min(1.5, Math.max(0.75, ratio)));
            });
            const known = widen
                .map((w, i) => (Number.isNaN(w) ? -1 : i))
                .filter((i) => i >= 0);
            widen = widen.map((w, i) =>
                Number.isNaN(w)
                    ? known.length
                        ? widen[
                              known.reduce((a, b) =>
                                  Math.abs(b - i) < Math.abs(a - i) ? b : a
                              )
                          ]
                        : 1
                    : w
            );
            for (let pass = 0; pass < 3; pass++)
                widen = widen.map(
                    (w, i) =>
                        (widen[Math.max(0, i - 1)] +
                            2 * w +
                            widen[Math.min(count - 1, i + 1)]) /
                        4
                );
            const warp = outlineWarp({
                centre,
                width,
                widen: (y) => {
                    const at = (y - bottom) / step;
                    if (at <= 0 || at >= count - 1)
                        return at <= 0 ? 1 : widen[count - 1];
                    const i = Math.floor(at);
                    return widen[i] + (widen[i + 1] - widen[i]) * (at - i);
                },
                // Round the eyes most of the width stays as it is; the
                // forehead and the jaw give more.
                core: (y) => {
                    const down = (eyeLine - y) / unit;
                    const ramp = (a: number, b: number) =>
                        Math.min(1, Math.max(0, (down - a) / (b - a)));
                    return down < 0
                        ? 0.55 + 0.23 * ramp(-1.6, -1.1)
                        : 0.78 - 0.33 * ramp(0.3, 1);
                },
            });
            skinned.forEach((shape, i) =>
                warpGeometry(shape, warp, carried[i])
            );
        }
        if (head) {
            face.geometry.attributes.normal.needsUpdate = true;
            body.geometry.attributes.normal.needsUpdate = true;
        }
        // The nose, where the character has its own: the figure's is
        // smoothed away and the character's raised in its place. Only the
        // nose's part of the face moves. What it is made of was cut finer
        // for this when the figure was built.
        const { nose } = style.shape;
        if (nose && noseNow()) {
            const positions = facePosition.array as Float32Array;
            const index = face.geometry.index.array;
            const normals = normalsOf(face);
            const bake = face.geometry.getAttribute("bake");
            const part = info.landmarks.nose;
            const had = Float32Array.from(normals);
            const frame = noseNow();
            const patch = surfacePatch(positions, index, part);
            const inner = new Set(patch.inner);
            patch.smooth(60, 0.7);
            // Which way the face is turned there with no nose on it: the
            // nose's sides are lit partly as that, as a drawn face's are.
            const plain = Float32Array.from(normals);
            renewNormals(positions, plain, index, part);
            const stands = raiseNose(positions, patch, nose, frame);
            const whole = noseNow();
            // Its normals are its own surface's; along its edge, half
            // way between that and what the skin had, so that the two
            // run into each other.
            renewNormals(positions, normals, index, part);
            for (const v of part) {
                if (inner.has(v)) continue;
                const n = new THREE.Vector3(
                    normals[v * 3] + had[v * 3],
                    normals[v * 3 + 1] + had[v * 3 + 1],
                    normals[v * 3 + 2] + had[v * 3 + 2]
                ).normalize();
                normals.set([n.x, n.y, n.z], v * 3);
            }
            // What the skin knows of itself there is the figure's own
            // nose's: how sharply it turns is worked out again, the flesh
            // behind it is deeper by as far as it was pushed out, and
            // what of it now faces the floor has the nose itself between
            // it and the light.
            const turns = patch.even(patch.turn(normals), 3);
            const under = patch.even(
                part.map((v) => {
                    if (!inner.has(v)) return 0;
                    // Facing the floor more than the viewer.
                    const down = Math.min(
                        1,
                        Math.max(0, (-0.3 - normals[v * 3 + 1]) / 0.45)
                    );
                    return down * down * (3 - 2 * down);
                }),
                4
            );
            // How open to the light, how lit from above and how deep in
            // flesh each vertex was is what it was on the old nose, and
            // it is somewhere else now: across the new one these run
            // from what the skin round it has.
            const [open, sky, thin] = [0, 1, 3].map((channel) =>
                patch.inherit(part.map((v) => bake.getComponent(v, channel)))
            );
            // Lit softly up its ridge and down its sides; the ball of its
            // tip and its underside as they are turned, less what a
            // lighter shade takes off the underside.
            const soft = Math.min(1, Math.max(0, nose.soft ?? 0.5));
            const deep = Math.min(1, Math.max(0, nose.shade ?? 1));
            const ball = (nose.ball ?? 0.15) * unit;
            const softAt = (v: number) => {
                if (!whole) return soft;
                const from = Math.hypot(
                    positions[v * 3] - centre,
                    positions[v * 3 + 1] - whole.tip[0],
                    positions[v * 3 + 2] * forwardZ - (whole.tip[1] - ball)
                );
                const t = Math.min(1, Math.max(0, from / ball - 1) / 1.2);
                return soft * t * t * (3 - 2 * t);
            };
            part.forEach((v, i) => {
                if (!inner.has(v)) return;
                const proud = stands
                    ? stands(positions[v * 3], positions[v * 3 + 1])
                    : 0;
                bake.setX(v, open[i] * (1 - 0.25 * under[i] * deep));
                bake.setY(v, sky[i] * (1 - 0.55 * under[i] * deep));
                bake.setZ(v, encodeRound(turns[i]));
                bake.setW(v, encodeThin(decodeThin(thin[i]) + proud));
                const w = softAt(v) * (1 - under[i] * deep);
                const n = new THREE.Vector3(
                    normals[v * 3] + (plain[v * 3] - normals[v * 3]) * w,
                    normals[v * 3 + 1] +
                        (plain[v * 3 + 1] - normals[v * 3 + 1]) * w,
                    normals[v * 3 + 2] +
                        (plain[v * 3 + 2] - normals[v * 3 + 2]) * w
                ).normalize();
                normals.set([n.x, n.y, n.z], v * 3);
            });
            face.geometry.attributes.normal.needsUpdate = true;
            (bake as THREE.InterleavedBufferAttribute).data.needsUpdate = true;
            // Its shade lies under it: on its underside and on the lip
            // where they meet, as wide as its wings.
            const made = noseNow();
            if (made) {
                const [tipY, tipF] = made.tip;
                const [rootY, rootF] = made.root;
                noseShade = {
                    centre: [
                        centre,
                        rootY + (tipY - rootY) * 0.3,
                        (rootF + (tipF - rootF) * 0.3) * forwardZ,
                    ],
                    reach: [
                        nose.wings[0] * unit * 1.15,
                        Math.max(0.006, (tipY - rootY) * 0.7),
                        Math.max(0.008, (tipF - rootF) * 0.75),
                    ],
                    depth: NOSE_SHADE * deep,
                };
            }
        }
        // The lips and the chin, where a style says how far they stand
        // seen from the side: each is brought to it and measured again,
        // since moving one moves its neighbours a little.
        const profileNow = () => {
            const made = noseNow();
            return (
                made &&
                measureProfile(
                    facePosition.array,
                    isSkin,
                    info.landmarks,
                    forwardZ,
                    centre,
                    made.root,
                    levelsNow().chin
                )
            );
        };
        // The places a style may set, down the face; one it leaves
        // unsaid stays where it is, but for the line where the lips
        // meet, which then goes with the lips to each side of it.
        const stand: [keyof FaceStand, number | undefined, boolean][] = [
            ["upper", style.shape.lips?.upper, true],
            ["line", style.shape.lips?.line, false],
            ["lower", style.shape.lips?.lower, true],
            ["chin", style.shape.chin?.forward, true],
        ];
        if (stand.some(([, wanted]) => wanted !== undefined)) {
            for (let round = 0; round < 2; round++) {
                const now = profileNow();
                if (!now) break;
                const moves = stand
                    .filter(([, wanted, held]) => held || wanted !== undefined)
                    .map(([part, wanted]): [number, number] => [
                        now[part][0],
                        wanted === undefined ? 0 : wanted * unit - now[part][1],
                    ]);
                // From where the nose meets the lip down to under the
                // chin, as wide as the mouth and a little more.
                const bottom = levelsNow().chin - 0.5 * unit;
                const middle = profileOf(
                    facePosition.array,
                    isSkin,
                    centre,
                    forwardZ,
                    bottom,
                    now.root[0] + 1e-4
                );
                const front = (y: number) => {
                    let i = 1;
                    while (i < middle.length - 1 && middle[i][0] < y) i++;
                    const [a, b] = [middle[i - 1], middle[i]];
                    const t =
                        b[0] > a[0]
                            ? Math.min(
                                  1,
                                  Math.max(0, (y - a[0]) / (b[0] - a[0]))
                              )
                            : 0;
                    return a[1] + (b[1] - a[1]) * t;
                };
                if (middle.length < 2) break;
                const warp = profileWarp(
                    moves,
                    [now.root[0], bottom],
                    centre,
                    0.7 * unit,
                    front,
                    forwardZ
                );
                // The way the lips face is left as it was drawn: they
                // are lit as a drawn mouth is, not as every fold of them
                // lies.
                shapes.forEach((shape) => warpGeometry(shape, warp));
            }
        }
        profileOfFace = profileNow();
        // The head as it now is, in eye widths: what a style's own
        // numbers are set against.
        const levels = levelsNow();
        const width = widthNow();
        headNow = {
            levels: {
                nose: (eyeLine - levels.nose) / unit,
                mouth: (eyeLine - levels.mouth) / unit,
                chin: (eyeLine - levels.chin) / unit,
                crown: (crownNow() - eyeLine) / unit,
            },
            halfWidth: (down) => width(eyeLine - down * unit) / unit,
            mouth: (() => {
                const y = (v: number) => facePosition.getY(v);
                const { loop, turn } = mouth;
                const middle =
                    (y(loop[Math.round(turn / 2)]) +
                        y(
                            loop[
                                Math.round((turn + loop.length) / 2) %
                                    loop.length
                            ]
                        )) /
                    2;
                return {
                    width: cornerOf(mouth).width / unit,
                    curve: (middle - (y(loop[0]) + y(loop[turn])) / 2) / unit,
                };
            })(),
            side: (() => {
                const made = noseNow();
                if (!made || !profileOfFace) return null;
                return {
                    tip: [
                        (made.tip[0] - made.root[0]) / unit,
                        (made.tip[1] - made.root[1]) / unit,
                    ],
                    root: (eyeLine - made.root[0]) / unit,
                    at: [made.root[0], made.root[1]],
                    upperLip: profileOfFace.upper[1] / unit,
                    mouthLine: profileOfFace.line[1] / unit,
                    lowerLip: profileOfFace.lower[1] / unit,
                    chin: profileOfFace.chin[1] / unit,
                };
            })(),
        };
    }

    // The ears, rounded off; their surface has turned, so its normals
    // are worked out again.
    const earFrames: EarFrame[] = [];
    if (style.shape.ears) {
        const { round, size, cup } = style.shape.ears;
        const facePositions = facePosition.array as Float32Array;
        for (const ear of [
            info.landmarks.ears.left,
            info.landmarks.ears.right,
        ]) {
            const frame = roundEar(
                facePositions,
                ear,
                forwardZ,
                round,
                size,
                cup
            );
            if (frame) earFrames.push(frame);
            const fixed = new Set(ear.root);
            renewNormals(
                facePositions,
                face.geometry.attributes.normal.array as Float32Array,
                face.geometry.index.array,
                ear.all.filter((v) => !fixed.has(v))
            );
        }
        face.geometry.attributes.normal.needsUpdate = true;
    }

    // The eyes' own outline: each rim is moved onto it.
    const { outline } = style.eyes;
    if (outline)
        for (const [rim, side, was] of [
            [eyes.left, leftSign, own.left],
            [eyes.right, -leftSign, own.right],
        ] as const) {
            // Its size and place are counted in the figure's own eye,
            // whatever the head's reshaping has since done to it.
            const grown = was.width / cornerOf(rim).width;
            const inset = style.eyes.inset ?? [0, 0];
            const warp = eyeWarp({
                rim: rim.loop.map((v) => [
                    facePosition.getX(v),
                    facePosition.getY(v),
                    facePosition.getZ(v),
                ]),
                turn: rim.turn,
                side,
                forwardZ,
                outline,
                size: (style.eyes.size ?? 1) * grown,
                inset: [inset[0] * grown, inset[1] * grown],
            });
            for (const shape of shapes) warpGeometry(shape, warp);
        }

    // Measure the face as it now is.
    const frameOf = (rim: typeof mouth) =>
        openingFrame(
            facePosition.array,
            face.geometry.attributes.normal.array,
            rim,
            forwardZ
        );
    const frames = {
        left: frameOf(eyes.left),
        right: frameOf(eyes.right),
        mouth: frameOf(mouth),
    };
    const eyeLine = (frames.left.centre[1] + frames.right.centre[1]) / 2;
    const eyeOut =
        (Math.abs(frames.left.centre[0]) + Math.abs(frames.right.centre[0])) /
        2;
    // Each eye's inner corner, and its width seen from the front; what a
    // style gives in eye widths is measured from there.
    const corners = { left: cornerOf(eyes.left), right: cornerOf(eyes.right) };
    const eyeWidth = (corners.left.width + corners.right.width) / 2;
    const mouthWidth = cornerOf(mouth).width;

    // The brows: on the figure's own strips, or laid along the style's.
    const inkPosition = ink.geometry.attributes.position;
    const inkPart = ink.geometry.getAttribute("part");
    const inkCoords = ink.geometry.attributes.uv.array;
    const browOn = (sign: number) => {
        const vertices: number[] = [];
        for (let v = 0; v < inkPosition.count; v++)
            if (
                Math.round(inkPart.getX(v) * 255) === partId("brow") &&
                Math.sign(inkPosition.getX(v)) === sign
            )
                vertices.push(v);
        return vertices;
    };
    let depth: ReturnType<typeof depthFinder> | null = null;
    const brow = (sign: number): BrowLine => {
        const vertices = browOn(sign);
        const from = sign === leftSign ? corners.left : corners.right;
        const widths = style.brows.width.map((w) => w * from.width);
        if (!style.brows.path) {
            const size = measureBrow(inkPosition.array, inkCoords, vertices);
            return {
                ...size,
                knots: OWN_BROW.map((knot, i) => ({
                    ...knot,
                    width: widths[
                        Math.min(
                            widths.length - 1,
                            Math.round(
                                (i / (OWN_BROW.length - 1)) *
                                    (widths.length - 1)
                            )
                        )
                    ],
                })),
            };
        }
        if (!depth) {
            // Only the skin is laid on: the first triangles of the face.
            const index = face.geometry.index.array;
            const skin: number[] = [];
            for (let t = 0; t < index.length; t += 3)
                if (isSkin(index[t]))
                    skin.push(index[t], index[t + 1], index[t + 2]);
            depth = depthFinder(
                facePosition.array as Float32Array,
                skin,
                forwardZ
            );
        }
        return layBrow({
            position: inkPosition.array as Float32Array,
            coords: inkCoords,
            vertices,
            side: sign,
            path: style.brows.path.map(([out, up]) => [
                Math.abs(from.x) + out * from.width,
                from.y + up * from.width,
            ]),
            widths,
            eyeLine: 0,
            depth,
            forwardZ,
            shadow: BROW_SHADOW_REACH * from.width,
            morphs: (ink.geometry.morphAttributes.position || []).map(
                (attribute) => attribute.array as Float32Array
            ),
        });
    };
    const brows = { left: brow(leftSign), right: brow(-leftSign) };

    // The irises: each is drawn round the middle of what its piece calls
    // [0, 0], so say where on the piece that is.
    for (const side of ["left", "right"] as const) {
        const from = corners[side];
        const sign = side === "left" ? leftSign : -leftSign;
        const cx = from.x + style.eyes.at[0] * from.width * sign;
        const cy = from.y + style.eyes.at[1] * from.width;
        const uv = ink.geometry.attributes.uv;
        for (let v = 0; v < inkPosition.count; v++)
            if (
                Math.round(inkPart.getX(v) * 255) === partId("iris") &&
                Math.sign(inkPosition.getX(v)) === sign
            )
                uv.setXY(v, inkPosition.getX(v) - cx, inkPosition.getY(v) - cy);
        uv.needsUpdate = true;
    }

    for (const mesh of [face, ink, body]) {
        mesh.geometry.attributes.position.needsUpdate = true;
        for (const morph of mesh.geometry.morphAttributes.position || [])
            morph.needsUpdate = true;
        mesh.geometry.computeBoundingBox();
        mesh.geometry.computeBoundingSphere();
    }

    const hips = vrm.humanoid.getRawBoneNode("hips");
    const measured: FigureFrames = {
        forwardZ,
        leftSign,
        eyes: { left: frames.left, right: frames.right },
        mouth: frames.mouth,
        brows,
        eyeWidth,
        mouthWidth,
        corners,
        ears:
            earFrames.length === 2
                ? { left: earFrames[0], right: earFrames[1] }
                : null,
        cheek: [
            eyeOut + 0.007,
            eyeLine - 0.032,
            (frames.left.centre[2] + frames.right.centre[2]) / 2,
        ],
        nose: marksNow().nose,
        // A figure's own small nose shades just under its tip.
        noseShade: noseShade ?? {
            centre: [
                marksNow().nose[0],
                marksNow().nose[1] - 0.0075,
                marksNow().nose[2],
            ],
            reach: [0.02, 0.011, 0.011],
            depth: NOSE_SHADE,
        },
        // The hips' height in the figure's own space: its place under
        // the bones above it, which do not turn at rest.
        hips: hips ? restPlace(hips, vrm.scene, "y") : 1,
        hipsZ: hips ? restPlace(hips, vrm.scene, "z") : 0,
    };
    // Where the face's own landmarks are: read before the body is given
    // another build, as everything measured above was.
    const marks = marksNow();
    // The body's build, where the character has its own. Everything on
    // the face was worked out where the head came; the drawing is told
    // where the head went.
    const reachOf = () => {
        const { position } = body.geometry.attributes;
        let [least, most] = [Infinity, -Infinity];
        for (let v = 0; v < position.count; v++) {
            least = Math.min(least, position.getX(v));
            most = Math.max(most, position.getX(v));
        }
        return most - least;
    };
    const tall = (() => {
        let top = -Infinity;
        for (const mesh of [face, body]) {
            const { position } = mesh.geometry.attributes;
            for (let v = 0; v < position.count; v++)
                top = Math.max(top, position.getY(v));
        }
        return top;
    })();
    const headTall =
        tall -
        faceLevels(
            facePosition.array,
            isSkin,
            info.landmarks,
            forwardZ,
            (corners.left.x + corners.right.x) / 2
        ).chin;
    let headPlace: HeadPlace | null = null;
    if (style.shape.build)
        headPlace = rebuildFigure(
            vrm.humanoid,
            vrm.scene,
            [face, ink, body].map((mesh, i) => ({
                mesh,
                morphs: shapes[i].morphs,
            })),
            style.shape.build,
            tall,
            headTall,
            reachOf(),
            forwardZ
        );
    if (headPlace) {
        measured.head = headPlace;
        // Where its eyes turn about is counted from its head's bone.
        vrm.lookAt?.offsetFromHeadBone?.multiplyScalar(headPlace.scale);
    }
    for (const mesh of [face, ink, body])
        for (const morph of mesh.geometry.morphAttributes.position || [])
            morph.needsUpdate = true;
    const built = buildOf(
        vrm.humanoid,
        vrm.scene,
        tall,
        headTall * (headPlace?.scale ?? 1),
        reachOf()
    );
    // Where its limbs are now, in the build it has: what a bodysuit is
    // fitted to (suit.ts).
    {
        const { skeleton, bindMatrix } = body;
        const unbound = new THREE.Matrix4().copy(bindMatrix).invert();
        const rest = new THREE.Matrix4();
        const at = new THREE.Vector3();
        const joints = new Float32Array(skeleton.bones.length * 3);
        skeleton.boneInverses.forEach((inverse, i) =>
            at
                .setFromMatrixPosition(rest.copy(inverse).invert())
                .applyMatrix4(unbound)
                .toArray(joints, i * 3)
        );
        measured.limbs = limbsOf(
            skeleton.bones.map((bone) => bone.name),
            joints
        );
    }
    // In a suit, its seat is as cloth lies over it: the one thing of a
    // suit that is not only drawn (see `easeSeat`).
    let eased: Float32Array | null = null;
    if (style.suit?.ease > 0 && measured.limbs) {
        const { position, normal } = body.geometry.attributes;
        const surface = {
            positions: new Float32Array(position.count * 3),
            normals: new Float32Array(position.count * 3),
            index: body.geometry.index.array,
        };
        for (let v = 0; v < position.count; v++) {
            surface.positions.set(
                [position.getX(v), position.getY(v), position.getZ(v)],
                v * 3
            );
            surface.normals.set(
                [normal.getX(v), normal.getY(v), normal.getZ(v)],
                v * 3
            );
        }
        const lifted = new Float32Array(position.count);
        if (
            easeSeat(surface, measured.limbs, forwardZ, style.suit.ease, lifted)
        ) {
            // What the body keeps of how open each vertex is to the
            // light (`bake`'s first number) is as cloth drawn across
            // its crease is.
            const bake = body.geometry.getAttribute("bake");
            for (let v = 0; v < position.count; v++) {
                position.setZ(v, surface.positions[v * 3 + 2]);
                normal.setXYZ(
                    v,
                    surface.normals[v * 3],
                    surface.normals[v * 3 + 1],
                    surface.normals[v * 3 + 2]
                );
                if (bake && lifted[v])
                    bake.setX(v, bake.getX(v) + (1 - bake.getX(v)) * lifted[v]);
            }
            position.needsUpdate = normal.needsUpdate = true;
            if (bake) bake.needsUpdate = true;
            body.geometry.computeBoundingBox();
            body.geometry.computeBoundingSphere();
            eased = lifted;
        }
    }
    const materials = createFigureMaterials(style, measured);
    // The basic form's face: its two motions leave the morph targets for
    // a pair of plain vertex attributes, and nothing plays expressions.
    let motion: FigureFace | null = null;
    if (form === "basic") {
        motion = { blink: uniform(0), talk: uniform(0) };
        for (const mesh of [face, ink]) {
            const { geometry } = mesh;
            const [left, right, talk] = geometry.morphAttributes.position;
            const travel = new THREE.InterleavedBuffer(
                new Float32Array(talk.count * 6),
                6
            );
            // A blink is both eyes shutting, as the full form plays it.
            for (let i = 0; i < talk.count * 3; i++) {
                const at = Math.floor(i / 3) * 6 + (i % 3);
                travel.array[at] = left.array[i] + right.array[i];
                travel.array[at + 3] = talk.array[i];
            }
            geometry.setAttribute(
                FACE_MOTION.blink,
                new THREE.InterleavedBufferAttribute(travel, 3, 0)
            );
            geometry.setAttribute(
                FACE_MOTION.talk,
                new THREE.InterleavedBufferAttribute(travel, 3, 3)
            );
            geometry.morphAttributes = {};
            mesh.morphTargetInfluences = undefined;
            mesh.morphTargetDictionary = undefined;
        }
        moveFace(materials.face, motion);
        moveFace(materials.ink, motion);
        vrm.expressionManager = undefined;
    }
    for (const mesh of [body, face, ink])
        (mesh.material as THREE.Material).dispose();
    body.material = materials.body;
    face.material = materials.face;
    ink.material = materials.ink;
    // Drawn after the face it lies on.
    ink.renderOrder = 1;
    // Its hair: the cut its style names, grown on its head as the head
    // now is, and carried by the head's bone.
    const cut = cutOf(style.shape.hair);
    const grown = cut
        ? hairOn(cut, vrm, body, face, isSkin, forwardZ, measured.leftSign)
        : null;
    const hair = grown?.mesh ?? null;
    if (hair) hair.material = materials.hair;
    const count = (mesh: THREE.Mesh) => mesh.geometry.index.count / 3;
    const levels = createFigureLevels({ body, face, ink });
    let scalpMeasured: ReturnType<typeof headScalp> | undefined;
    return {
        form,
        style,
        /** What the whole figure stands in: the scene it was loaded as. */
        root: vrm.scene,
        /**
         * Where its features are, as measured before it was given a
         * build of its own: `frames.head` says where its head then went
         * (see `drawnAt`).
         */
        frames: measured,
        marks,
        head: headNow,
        /** Its build, in the lengths a style gives one in. */
        build: built,
        materials,
        meshes: { body, face, ink },
        /**
         * How far its suit was eased over each vertex of its body, 0 to
         * 1 (`easeSeat`), if it was at all: what whoever draws it with
         * another figure's `bake` lifts the shade of its creases by.
         */
        eased,
        /**
         * Its hair, if its style gives it a cut: a fourth mesh, carried
         * by the head's bone. `hairLevels` has that mesh at each level
         * of detail.
         */
        hair,
        hairLevels: grown,
        /**
         * The basic form's face: how shut its eyes are and how open its
         * mouth, each 0 to 1. Set their `value`. The full form has none:
         * its expressions are played through the VRM it was loaded as.
         */
        face: motion,
        /**
         * The skin of its head, measured to grow hair on, and the number
         * of the bone that carries it (null for a figure with no head or
         * eyes). Measured when first asked for, as the head is then.
         */
        scalp: () =>
            (scalpMeasured ??= headScalp(
                vrm,
                body,
                face,
                isSkin,
                forwardZ,
                measured.leftSign
            )),
        /** Triangles in the whole figure. */
        triangles:
            count(body) + count(face) + count(ink) + (hair ? count(hair) : 0),
        /** Its meshes at the detail a view can show: see levels.ts. */
        levels,
        /**
         * Draw the figure for a view that can show nothing smaller than
         * `tolerance` metres (a part of a pixel's size at the figure: see
         * `pixelSize`), leaving out what would not show; 0 draws all of
         * it. Says how many triangles it is then drawn with.
         */
        setDetail(tolerance: number) {
            const level = levelFor(tolerance);
            for (const [key, mesh] of Object.entries({ body, face, ink }))
                mesh.geometry.setIndex(
                    levels.index(key as "body" | "face" | "ink", level)
                );
            if (hair) hair.geometry = grown.at(level);
            return levels.triangles(level) + (grown?.triangles(level) ?? 0);
        },
        dispose() {
            materials.dispose();
            grown?.dispose();
        },
    };
}

/**
 * The skin of a figure's head, measured to grow hair on (see `scalpOf`),
 * and the number of the bone that carries it: null for a figure with no
 * head or eyes.
 */
function headScalp(
    vrm: Vrm,
    body: THREE.SkinnedMesh,
    face: THREE.SkinnedMesh,
    isSkin: (vertex: number) => boolean,
    forwardZ: number,
    leftSign: number
) {
    const bone = (name: string) => vrm.humanoid.getRawBoneNode(name);
    const head = bone("head");
    const eyes = [bone("leftEye"), bone("rightEye")];
    if (!head || !eyes[0] || !eyes[1]) return null;
    /** Where a bone rests, in the space the meshes are in. */
    const rests = (b: THREE.Object3D): V3 => {
        const at: V3 = [0, 0, 0];
        for (
            let node: THREE.Object3D | null = b;
            node && node !== vrm.scene;
            node = node.parent
        ) {
            at[0] += node.position.x;
            at[1] += node.position.y;
            at[2] += node.position.z;
        }
        return at;
    };
    const [left, right] = eyes.map(rests);
    // The head's skin: the face's, and what of the body the head's bone
    // carries (the back of the skull).
    const facePosition = face.geometry.attributes.position;
    const bodyPosition = body.geometry.attributes.position;
    const positions = new Float32Array(
        (facePosition.count + bodyPosition.count) * 3
    );
    positions.set(facePosition.array as Float32Array);
    positions.set(bodyPosition.array as Float32Array, facePosition.count * 3);
    const indices: number[] = [];
    const faceIndex = face.geometry.index.array;
    for (let t = 0; t < faceIndex.length; t += 3)
        if (isSkin(faceIndex[t]))
            indices.push(faceIndex[t], faceIndex[t + 1], faceIndex[t + 2]);
    const share = headShare(body, head);
    const bodyIndex = body.geometry.index.array;
    for (let t = 0; t < bodyIndex.length; t += 3) {
        const corners = [bodyIndex[t], bodyIndex[t + 1], bodyIndex[t + 2]];
        if (corners.every((v) => share[v] > 0.5))
            indices.push(...corners.map((v) => v + facePosition.count));
    }
    const scalp = scalpOf(
        new TriangleTree(positions, Uint32Array.from(indices)),
        rests(head),
        [
            (left[0] + right[0]) / 2,
            (left[1] + right[1]) / 2,
            (left[2] + right[2]) / 2,
        ],
        leftSign,
        forwardZ
    );
    const carried = body.skeleton.bones.indexOf(head as THREE.Bone);
    if (carried < 0) return null;
    return { scalp, carried };
}

/**
 * A cut grown on a figure's head: one mesh on the figure's skeleton,
 * every vertex of it the head's bone's, so it goes wherever the head
 * does.
 */
function hairOn(
    cut: HairCut,
    vrm: Vrm,
    body: THREE.SkinnedMesh,
    face: THREE.SkinnedMesh,
    isSkin: (vertex: number) => boolean,
    forwardZ: number,
    leftSign: number
) {
    const measured = headScalp(vrm, body, face, isSkin, forwardZ, leftSign);
    if (!measured) return null;
    const { scalp, carried } = measured;
    // Its locks are laid on the head once; the mesh is made of them as
    // fine as each view needs, and kept.
    const laid = layLocks(locksOf(cut), scalp);
    const made = new Map<number, THREE.BufferGeometry>();
    // As coarse as a level allows and no coarser: a ring of a lock may
    // be as far off its lock's line as the level leaves out of the
    // figure's own mesh.
    const fineness = (level: number) => {
        const lost = levelTolerance(level);
        return lost <= HAIR_TRUE
            ? 1
            : Math.max(HAIR_COARSEST, HAIR_TRUE / lost);
    };
    const at = (level: number) => {
        const detail = fineness(level);
        let geometry = made.get(detail);
        if (geometry) return geometry;
        const grown = buildHair(laid, scalp, {
            hairline: cut.hairline,
            cover: cut.cover,
            fill: cut.fill,
            detail,
        });
        geometry = new THREE.BufferGeometry();
        geometry.setAttribute(
            "position",
            new THREE.BufferAttribute(grown.position, 3)
        );
        geometry.setAttribute(
            "normal",
            new THREE.BufferAttribute(grown.normal, 3)
        );
        geometry.setAttribute(
            "strand",
            new THREE.BufferAttribute(grown.strand, 4)
        );
        const count = grown.position.length / 3;
        geometry.setIndex(
            new THREE.BufferAttribute(
                count > 65535 ? grown.index : Uint16Array.from(grown.index),
                1
            )
        );
        const skinIndex = new Uint16Array(count * 4);
        const skinWeight = new Float32Array(count * 4);
        for (let v = 0; v < count; v++) {
            skinIndex[v * 4] = carried;
            skinWeight[v * 4] = 1;
        }
        geometry.setAttribute(
            "skinIndex",
            new THREE.BufferAttribute(skinIndex, 4)
        );
        geometry.setAttribute(
            "skinWeight",
            new THREE.BufferAttribute(skinWeight, 4)
        );
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
        made.set(detail, geometry);
        return geometry;
    };
    const mesh = new THREE.SkinnedMesh(at(0));
    mesh.name = `Hair_${cut.id}`;
    mesh.frustumCulled = body.frustumCulled;
    body.parent.add(mesh);
    mesh.bind(body.skeleton, body.bindMatrix);
    return {
        mesh,
        cut,
        /** Its mesh for a level of detail (see levels.ts): 0 is whole. */
        at,
        triangles: (level: number) => at(level).index.count / 3,
        dispose() {
            for (const geometry of made.values()) geometry.dispose();
        },
    };
}

/** The coarsest a head of hair's mesh is made: see `HairOptions.detail`. */
const HAIR_COARSEST = 0.05;

/** A figure's hair: its mesh, and that mesh at each level of detail. */
export type FigureHair = NonNullable<ReturnType<typeof hairOn>>;

/**
 * Where a place on a figure's head is drawn, given where it was measured:
 * the same place unless the figure was given a build of its own, which
 * can move its head and change its size.
 */
export function drawnAt(
    frames: Pick<FigureFrames, "head">,
    place: readonly number[]
): [number, number, number] {
    const { head } = frames;
    return [0, 1, 2].map((k) =>
        head ? head.to[k] + (place[k] - head.from[k]) * head.scale : place[k]
    ) as [number, number, number];
}

/** A figure made into a character. */
export type StyledFigure = ReturnType<typeof styleFigure>;

/** What moves a basic figure's face: values a shader reads. */
export interface FigureFace {
    blink: ReturnType<typeof uniform>;
    talk: ReturnType<typeof uniform>;
}

/**
 * Put what a figure's vertices know about themselves where the shaders
 * read it: under the names `bake` and `part`, side by side in one buffer,
 * so that it takes up one of the few vertex buffers a draw may use.
 */
function packVertexData(geometry: THREE.BufferGeometry) {
    const bake = geometry.getAttribute("_bake");
    const part = geometry.getAttribute("_part");
    if (!bake && !part) return;
    const kept = [bake, part].filter(Boolean);
    const packed = new THREE.InterleavedBuffer(
        new Uint8Array(kept[0].count * 4 * kept.length),
        4 * kept.length
    );
    kept.forEach((attribute, at) => {
        for (let v = 0; v < attribute.count; v++)
            for (let k = 0; k < 4; k++)
                packed.array[(v * kept.length + at) * 4 + k] = (
                    attribute.array as Uint8Array
                )[v * 4 + k];
        geometry.setAttribute(
            attribute === bake ? "bake" : "part",
            new THREE.InterleavedBufferAttribute(packed, 4, at * 4, true)
        );
    });
    geometry.deleteAttribute("_bake");
    geometry.deleteAttribute("_part");
}

/** A figure's head, measured in eye widths. */
export interface FigureHead {
    /**
     * How far below the eyes' inner corners the nose ends, the mouth is
     * and the chin ends; and how far above them the skull's top is.
     */
    levels: { nose: number; mouth: number; chin: number; crown: number };
    /** Half the face's width at a depth below the eyes. */
    halfWidth: (down: number) => number;
    /**
     * The mouth from the front: how wide it is from corner to corner, and
     * how far the middle of its line stands above its corners.
     */
    mouth: { width: number; curve: number };
    /**
     * The face from the side, as a style's nose, lips and chin are
     * written: how far below the eyes' inner corners the nose meets the
     * lip; where its tip is from that place ([above it, in front of
     * it]); and how far in front of that place each lip, the line where
     * they meet and the chin stand. Null for a face with no middle line.
     */
    side: {
        tip: [number, number];
        root: number;
        /** That place itself: its height and how far forward, metres. */
        at: [number, number];
        upperLip: number;
        mouthLine: number;
        lowerLip: number;
        chin: number;
    } | null;
}

const normalsOf = (mesh: THREE.Mesh) =>
    mesh.geometry.attributes.normal.array as Float32Array;

/** For each vertex, how much of it the head's bone carries, 0 to 1. */
function headShare(mesh: THREE.SkinnedMesh, head: THREE.Object3D | null) {
    const count = mesh.geometry.attributes.position.count;
    const share = new Float32Array(count);
    if (!head) return share.fill(1);
    const carried = new Set<THREE.Object3D>();
    head.traverse((bone) => carried.add(bone));
    const { skinIndex, skinWeight } = mesh.geometry.attributes;
    for (let v = 0; v < count; v++)
        for (let k = 0; k < 4; k++)
            if (carried.has(mesh.skeleton.bones[skinIndex.getComponent(v, k)]))
                share[v] += skinWeight.getComponent(v, k);
    return share;
}

/** Where a bone rests along one axis, from the root of the figure. */
function restPlace(
    bone: THREE.Object3D,
    root: THREE.Object3D,
    axis: "y" | "z"
) {
    let place = 0;
    for (
        let at: THREE.Object3D | null = bone;
        at && at !== root;
        at = at.parent
    )
        place += at.position[axis];
    return place;
}
