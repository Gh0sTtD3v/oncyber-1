/** @jest-environment node */
import * as THREE from "three/webgpu";
import { buildOf, rebuildFigure, type Humanoid } from "./build";

/**
 * A stick figure 1.6 m tall in a T-pose: a spine, a head, two arms and
 * two legs, with a few vertices bound to them. Its head is 0.2 m from
 * crown to chin, its arms' joints 0.3 m apart and its fingertips 1.4 m.
 */
function stickFigure() {
    const at: Record<string, [number, number, number]> = {
        hips: [0, 0.8, 0],
        spine: [0, 0.95, 0],
        chest: [0, 1.1, 0],
        neck: [0, 1.3, 0],
        head: [0, 1.4, 0],
        leftShoulder: [0.03, 1.28, 0],
        leftUpperArm: [0.15, 1.25, 0],
        leftLowerArm: [0.35, 1.25, 0],
        leftHand: [0.55, 1.25, 0],
        rightShoulder: [-0.03, 1.28, 0],
        rightUpperArm: [-0.15, 1.25, 0],
        rightLowerArm: [-0.35, 1.25, 0],
        rightHand: [-0.55, 1.25, 0],
        leftUpperLeg: [0.08, 0.78, 0],
        leftLowerLeg: [0.08, 0.42, 0],
        leftFoot: [0.08, 0.06, 0],
        rightUpperLeg: [-0.08, 0.78, 0],
        rightLowerLeg: [-0.08, 0.42, 0],
        rightFoot: [-0.08, 0.06, 0],
    };
    const above: Record<string, string> = {
        spine: "hips",
        chest: "spine",
        neck: "chest",
        head: "neck",
        leftShoulder: "chest",
        leftUpperArm: "leftShoulder",
        leftLowerArm: "leftUpperArm",
        leftHand: "leftLowerArm",
        rightShoulder: "chest",
        rightUpperArm: "rightShoulder",
        rightLowerArm: "rightUpperArm",
        rightHand: "rightLowerArm",
        leftUpperLeg: "hips",
        leftLowerLeg: "leftUpperLeg",
        leftFoot: "leftLowerLeg",
        rightUpperLeg: "hips",
        rightLowerLeg: "rightUpperLeg",
        rightFoot: "rightLowerLeg",
    };
    const names = Object.keys(at);
    const root = new THREE.Group();
    const bones: Record<string, THREE.Bone> = {};
    // What drives it: a second set of bones, as a VRM keeps.
    const driven: Record<string, THREE.Object3D> = {};
    const drivenRoot = new THREE.Group();
    for (const name of names) {
        const parent = above[name];
        const from = parent ? at[parent] : [0, 0, 0];
        for (const [set, top, make] of [
            [bones, root, () => new THREE.Bone()],
            [driven, drivenRoot, () => new THREE.Object3D()],
        ] as const) {
            const node = make();
            node.position.set(
                at[name][0] - from[0],
                at[name][1] - from[1],
                at[name][2] - from[2]
            );
            (parent ? set[parent] : top).add(node);
            (set as Record<string, THREE.Object3D>)[name] = node;
        }
    }
    root.updateMatrixWorld(true);
    const list = names.map((name) => bones[name]);
    const skeleton = new THREE.Skeleton(list);
    // Vertices: each wholly one bone's, but for one shared by two.
    const bound: [string, [number, number, number]][] = [
        ["head", [0, 1.6, 0]],
        ["head", [0.07, 1.5, 0.05]],
        ["neck", [0.04, 1.35, 0]],
        ["chest", [0.12, 1.15, 0.08]],
        ["leftUpperArm", [0.25, 1.28, 0.02]],
        ["leftLowerArm", [0.45, 1.22, 0]],
        ["leftHand", [0.7, 1.25, 0]],
        ["rightHand", [-0.7, 1.25, 0]],
        ["leftUpperLeg", [0.12, 0.6, 0.03]],
        ["leftFoot", [0.08, 0, 0.1]],
        ["spine", [0.1, 1, 0.06]],
    ];
    const position = new Float32Array(bound.flatMap(([, p]) => p));
    const normal = new Float32Array(bound.flatMap(() => [0, 0.6, 0.8]));
    const skinIndex = new Uint16Array(bound.length * 4);
    const skinWeight = new Float32Array(bound.length * 4);
    bound.forEach(([name], v) => {
        skinIndex[v * 4] = names.indexOf(name);
        skinWeight[v * 4] = 1;
    });
    // The vertex on the spine is half the chest's.
    skinIndex[10 * 4 + 1] = names.indexOf("chest");
    skinWeight.set([0.5, 0.5], 10 * 4);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
    geometry.setAttribute("skinIndex", new THREE.BufferAttribute(skinIndex, 4));
    geometry.setAttribute(
        "skinWeight",
        new THREE.BufferAttribute(skinWeight, 4)
    );
    const mesh = new THREE.SkinnedMesh(geometry);
    root.add(mesh);
    mesh.bind(skeleton, new THREE.Matrix4());
    // An expression that lifts every vertex a centimetre.
    const morph = new Float32Array(bound.length * 3);
    for (let v = 0; v < bound.length; v++) morph[v * 3 + 1] = 0.01;
    const pose = (set: Record<string, THREE.Object3D>) =>
        Object.fromEntries(
            names.map((name) => [
                name,
                { position: set[name].position.toArray() as number[] },
            ])
        );
    const humanoid: Humanoid = {
        getRawBoneNode: (name) => bones[name] ?? null,
        getNormalizedBoneNode: (name) => driven[name] ?? null,
        rawRestPose: pose(bones),
        normalizedRestPose: pose(driven),
        humanBones: bones,
    };
    const rest = (name: string) =>
        new THREE.Vector3().setFromMatrixPosition(
            (root.updateMatrixWorld(true), bones[name].matrixWorld)
        );
    /** Where a vertex is drawn with every bone at rest. */
    const drawn = (v: number) => {
        root.updateMatrixWorld(true);
        const out = new THREE.Vector3();
        const p = new THREE.Vector3().fromBufferAttribute(
            geometry.attributes.position,
            v
        );
        for (let k = 0; k < 4; k++) {
            const weight = skinWeight[v * 4 + k];
            if (!weight) continue;
            const i = skinIndex[v * 4 + k];
            out.addScaledVector(
                p
                    .clone()
                    .applyMatrix4(skeleton.boneInverses[i])
                    .applyMatrix4(list[i].matrixWorld),
                weight
            );
        }
        return out;
    };
    return {
        root,
        mesh,
        morph,
        humanoid,
        bones,
        driven,
        rest,
        drawn,
        position,
        normal,
        rebuild: (build: Parameters<typeof rebuildFigure>[3]) =>
            rebuildFigure(
                humanoid,
                root,
                [{ mesh, morphs: [morph] }],
                build,
                1.6,
                0.2,
                1.4
            ),
    };
}

describe("a figure's build", () => {
    it("is read off its bones, its head and its reach", () => {
        const figure = stickFigure();
        const build = buildOf(figure.humanoid, figure.root, 1.6, 0.2, 1.4);
        expect(build.height).toBe(1.6);
        expect(build.heads).toBeCloseTo(8, 9);
        expect(build.span).toBeCloseTo(0.875, 9);
        expect(build.shoulders).toBeCloseTo(0.1875, 6);
        // A figure with no arms has no build to read.
        expect(
            buildOf({ getRawBoneNode: () => null }, figure.root, 1.6, 0.2, 1.4)
        ).toBeNull();
    });

    it("is left alone when nothing of it is asked for", () => {
        const figure = stickFigure();
        const before = Float32Array.from(figure.position);
        expect(figure.rebuild({})).toBeNull();
        expect(figure.rebuild({ arms: 1, chest: [1, 1] })).toBeNull();
        expect([...figure.position]).toEqual([...before]);
    });
});

describe("giving a figure another build", () => {
    it("makes its head the size that so many heads tall takes", () => {
        const figure = stickFigure();
        const head = figure.rebuild({ heads: 10 });
        // Eight heads tall became ten: its head is four fifths the size,
        // about the joint it turns on, which went up to keep the crown.
        expect(head.scale).toBeCloseTo(0.8, 9);
        expect(head.from).toEqual([0, 1.4, 0]);
        expect(head.to[1]).toBeCloseTo(1.44, 6);
        expect(figure.position[1]).toBeCloseTo(1.6, 6);
        // A place on its head, measured before: where it is drawn now.
        expect(figure.position[3]).toBeCloseTo(0.056, 6);
        expect(figure.position[4]).toBeCloseTo(1.52, 6);
        expect(figure.position[5]).toBeCloseTo(0.04, 6);
        // Its neck is as much longer; its shoulders are where they were.
        expect(figure.rest("head").y).toBeCloseTo(1.44, 6);
        expect(figure.rest("neck").y).toBeCloseTo(1.3, 6);
        expect(figure.rest("leftUpperArm").y).toBeCloseTo(1.25, 6);
        expect(figure.position[2 * 3 + 1]).toBeCloseTo(1.37, 6);
        // What an expression does to its head is smaller with it.
        expect(figure.morph[1]).toBeCloseTo(0.008, 6);
        expect(figure.morph[9 * 3 + 1]).toBeCloseTo(0.01, 6);
    });

    it("gives it the reach and the shoulders asked for", () => {
        const figure = stickFigure();
        figure.rebuild({ span: 1, shoulders: 0.25, hands: 1.2 });
        // Its arms' joints 0.4 m apart, its fingertips 1.6 m.
        expect(figure.rest("leftUpperArm").x).toBeCloseTo(0.2, 6);
        expect(figure.rest("rightUpperArm").x).toBeCloseTo(-0.2, 6);
        expect(figure.position[6 * 3]).toBeCloseTo(0.8, 6);
        expect(figure.position[7 * 3]).toBeCloseTo(-0.8, 6);
        // Its hands a fifth larger: wrist to fingertip was 0.15 m.
        expect(figure.position[6 * 3] - figure.rest("leftHand").x).toBeCloseTo(
            0.18,
            6
        );
        // And it reads as it was asked.
        const now = buildOf(figure.humanoid, figure.root, 1.6, 0.2, 1.6);
        expect(now.span).toBeCloseTo(1, 6);
        expect(now.shoulders).toBeCloseTo(0.25, 6);
    });

    it("carries its shoulders higher, and what hangs from them", () => {
        const figure = stickFigure();
        figure.rebuild({ square: 0.0125 });
        // Two centimetres up at the arm's joint, and all down the arm.
        expect(figure.rest("leftUpperArm").y).toBeCloseTo(1.27, 6);
        expect(figure.rest("leftHand").y).toBeCloseTo(1.27, 6);
        expect(figure.rest("rightHand").y).toBeCloseTo(1.27, 6);
        expect(figure.position[6 * 3 + 1]).toBeCloseTo(1.27, 6);
        // The chest it starts from stays.
        expect(figure.rest("leftShoulder").y).toBeCloseTo(1.28, 6);
        expect(figure.position[3 * 3 + 1]).toBeCloseTo(1.15, 6);
    });

    it("thickens each part about its own bone", () => {
        const figure = stickFigure();
        figure.rebuild({
            arms: 1.5,
            legs: 2,
            chest: [1.5, 2],
            waist: [1, 1],
        });
        // The upper arm: 3 cm over its bone and 2 cm in front of it
        // (and further out, with the chest it hangs from).
        expect(figure.position[4 * 3]).toBeCloseTo(0.265, 6);
        expect(figure.position[4 * 3 + 1]).toBeCloseTo(1.295, 6);
        expect(figure.position[4 * 3 + 2]).toBeCloseTo(0.03, 6);
        // The thigh: 4 cm out from its bone, and as high as it was.
        expect(figure.position[8 * 3]).toBeCloseTo(0.16, 6);
        expect(figure.position[8 * 3 + 1]).toBeCloseTo(0.6, 6);
        expect(figure.position[8 * 3 + 2]).toBeCloseTo(0.06, 6);
        // The chest wider and deeper; what is half the waist's, half.
        expect(figure.position[3 * 3]).toBeCloseTo(0.18, 6);
        expect(figure.position[3 * 3 + 2]).toBeCloseTo(0.16, 6);
        expect(figure.position[10 * 3]).toBeCloseTo(0.125, 6);
        expect(figure.position[10 * 3 + 2]).toBeCloseTo(0.09, 6);
        // A broader chest takes the arms out with it.
        expect(figure.rest("leftShoulder").x).toBeCloseTo(0.045, 6);
        // A surface stretched one way turns to face the other.
        const n = [0, 1, 2].map((k) => figure.normal[3 * 3 + k]);
        expect(Math.hypot(...n)).toBeCloseTo(1, 6);
        expect(n[2] / n[1]).toBeCloseTo(0.8 / 0.6 / 2, 6);
    });

    it("takes only as much of a build as is asked for", () => {
        // Half of ten heads, of a metre and a half of reach, of a
        // third more arm: half way there from eight heads, 1.4 m and
        // the arm it has.
        const figure = stickFigure();
        const head = figure.rebuild({
            amount: 0.5,
            heads: 10,
            span: 0.9375,
            arms: 1.5,
        });
        expect(head.scale).toBeCloseTo(8 / 9, 9);
        expect(figure.position[6 * 3]).toBeCloseTo(0.725, 6);
        expect(figure.position[4 * 3 + 1]).toBeCloseTo(1.2875, 6);
        // None of it leaves the figure as it came.
        const none = stickFigure();
        const before = Float32Array.from(none.position);
        expect(none.rebuild({ amount: 0, heads: 10, arms: 2 })).toBeNull();
        expect([...none.position]).toEqual([...before]);
    });

    it("leaves the figure bound to its bones where they now rest", () => {
        const figure = stickFigure();
        figure.rebuild({
            heads: 9,
            span: 0.95,
            shoulders: 0.22,
            square: 0.01,
            chest: [1.1, 1.2],
            arms: 1.2,
            legs: 1.1,
            hands: 1.1,
        });
        // With every bone at rest, each vertex is drawn where it is.
        for (let v = 0; v < 11; v++) {
            const drawn = figure.drawn(v);
            expect(drawn.x).toBeCloseTo(figure.position[v * 3], 6);
            expect(drawn.y).toBeCloseTo(figure.position[v * 3 + 1], 6);
            expect(drawn.z).toBeCloseTo(figure.position[v * 3 + 2], 6);
        }
        // Its feet are on the floor and its hips where they were.
        expect(figure.position[9 * 3 + 1]).toBeCloseTo(0, 9);
        expect(figure.rest("hips").y).toBeCloseTo(0.8, 9);
    });

    it("tells what drives it where its bones now rest", () => {
        const figure = stickFigure();
        figure.rebuild({ heads: 10, span: 1, shoulders: 0.25 });
        const { humanoid, bones, driven } = figure;
        for (const name of ["head", "leftUpperArm", "leftHand", "hips"]) {
            // The pose it rests in is where its bone is.
            expect(humanoid.rawRestPose[name].position).toEqual(
                bones[name].position.toArray()
            );
            expect(humanoid.normalizedRestPose[name].position).toEqual(
                driven[name].position.toArray()
            );
            // And the bone that drives it stands where it does.
            const at = new THREE.Vector3();
            for (
                let node: THREE.Object3D | null = driven[name];
                node;
                node = node.parent
            )
                at.add(node.position);
            const rest = figure.rest(name);
            expect(at.x).toBeCloseTo(rest.x, 6);
            expect(at.y).toBeCloseTo(rest.y, 6);
            expect(at.z).toBeCloseTo(rest.z, 6);
        }
    });
});
