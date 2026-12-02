/** @jest-environment node */
import * as THREE from "three/webgpu";
import {
    buildOf,
    putFlesh,
    rebuildFigure,
    type Humanoid,
    type Limb,
} from "./build";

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

/**
 * A limb to put flesh on: one bone standing up the y axis for 0.4 m, and
 * a mesh of rings of four vertices round it (front, left, back, right;
 * the figure faces -z), 5 cm out, every 10 cm up it, joined by triangles.
 */
function limbToFlesh(swells: Limb["swells"], side = 0) {
    const bone = new THREE.Bone();
    const root = new THREE.Group();
    root.add(bone);
    const position: number[] = [];
    const normal: number[] = [];
    for (let ring = 0; ring <= 4; ring++)
        for (const [x, z] of [
            [0, -0.05],
            [0.05, 0],
            [0, 0.05],
            [-0.05, 0],
        ]) {
            position.push(x, ring * 0.1, z);
            normal.push(x * 20, 0, z * 20);
        }
    const indices: number[] = [];
    for (let ring = 0; ring < 4; ring++)
        for (let k = 0; k < 4; k++) {
            const [a, b] = [ring * 4 + k, ring * 4 + ((k + 1) % 4)];
            indices.push(a, b + 4, b, a, a + 4, b + 4);
        }
    const count = position.length / 3;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
        "position",
        new THREE.BufferAttribute(Float32Array.from(position), 3)
    );
    geometry.setAttribute(
        "normal",
        new THREE.BufferAttribute(Float32Array.from(normal), 3)
    );
    geometry.setAttribute(
        "skinIndex",
        new THREE.BufferAttribute(new Uint16Array(count * 4), 4)
    );
    const weights = new Float32Array(count * 4);
    for (let v = 0; v < count; v++) weights[v * 4] = 1;
    geometry.setAttribute("skinWeight", new THREE.BufferAttribute(weights, 4));
    geometry.setIndex(indices);
    const mesh = new THREE.SkinnedMesh(geometry);
    root.add(mesh);
    mesh.bind(new THREE.Skeleton([bone]), new THREE.Matrix4());
    const limb: Limb = { from: [0, 0, 0], to: [0, 0.4, 0], side, swells };
    const at = (ring: number, k: number) => {
        const v = ring * 4 + k;
        const p = geometry.attributes.position;
        return [p.getX(v), p.getY(v), p.getZ(v)];
    };
    return {
        bone,
        mesh,
        limb,
        limbs: new Map([[bone as THREE.Object3D, limb]]),
        at,
    };
}

describe("a figure's own frame", () => {
    const armLong = (figure: ReturnType<typeof stickFigure>) =>
        figure.rest("leftHand").x - figure.rest("leftUpperArm").x;

    it("is broader across the shoulders than its character, its arms as long", () => {
        const [own, broad] = [stickFigure(), stickFigure()];
        own.rebuild({ span: 1, shoulders: 0.25 });
        broad.rebuild({ span: 1, shoulders: 0.25, frame: { shoulders: 1.1 } });
        // Its arms' joints 0.44 m apart, where its character's are 0.4.
        expect(broad.rest("leftUpperArm").x).toBeCloseTo(0.22, 6);
        expect(broad.rest("rightUpperArm").x).toBeCloseTo(-0.22, 6);
        // Its arms are its character's, so it reaches as much further.
        expect(armLong(broad)).toBeCloseTo(armLong(own), 6);
        expect(broad.position[6 * 3]).toBeCloseTo(
            own.position[6 * 3] + 0.02,
            6
        );
        expect(broad.position[7 * 3]).toBeCloseTo(
            own.position[7 * 3] - 0.02,
            6
        );
        // With every bone at rest, each vertex is drawn where it is.
        for (let v = 0; v < 11; v++)
            expect(broad.drawn(v).x).toBeCloseTo(broad.position[v * 3], 6);
    });

    it("is counted from where its character's build has its shoulders", () => {
        // A character with a broader chest and no breadth of shoulder
        // named: its arms' joints go out with its chest, to 0.165 m.
        const figure = stickFigure();
        figure.rebuild({ chest: [1.5, 2], frame: { shoulders: 0.9 } });
        expect(figure.rest("leftUpperArm").x).toBeCloseTo(0.165 * 0.9, 6);
        expect(armLong(figure)).toBeCloseTo(0.4, 6);
    });

    it("is larger or smaller round each part, on top of its build", () => {
        const figure = stickFigure();
        figure.rebuild({
            arms: 1.5,
            legs: 2,
            chest: [1.5, 2],
            waist: [1, 1],
            frame: { arms: 1.1, legs: 0.9, chest: 1.2, waist: 0.8, neck: 1.5 },
        });
        // The upper arm: 3 cm over its bone, by 1.5 and by 1.1 again.
        expect(figure.position[4 * 3 + 1]).toBeCloseTo(1.25 + 0.03 * 1.65, 6);
        // The thigh: 4 cm out from its bone, by 2 and by 0.9.
        expect(figure.position[8 * 3]).toBeCloseTo(0.08 + 0.04 * 1.8, 6);
        // The chest wider and deeper alike; the waist's half of what it
        // shares with the chest narrower.
        expect(figure.position[3 * 3]).toBeCloseTo(0.12 * 1.8, 6);
        expect(figure.position[3 * 3 + 2]).toBeCloseTo(0.08 * 2.4, 6);
        expect(figure.position[10 * 3]).toBeCloseTo(0.1 * 0.5 * (1.8 + 0.8), 6);
        // The neck thicker, and no longer.
        expect(figure.position[2 * 3]).toBeCloseTo(0.06, 6);
        expect(figure.position[2 * 3 + 1]).toBeCloseTo(1.35, 6);
        // Its own chest does not move its shoulders: they are where
        // its character's chest has them.
        expect(figure.rest("leftUpperArm").x).toBeCloseTo(0.165, 6);
    });

    it("is taken whole, whatever part of the build is taken", () => {
        const figure = stickFigure();
        figure.rebuild({ amount: 0.5, arms: 1.5, frame: { arms: 1.1 } });
        // Half of a half more arm, and all of a tenth more again.
        expect(figure.position[4 * 3 + 1]).toBeCloseTo(
            1.25 + 0.03 * 1.25 * 1.1,
            6
        );
    });

    it("of nothing, or of nonsense, leaves the figure as its build has it", () => {
        const [plain, framed] = [stickFigure(), stickFigure()];
        plain.rebuild({ arms: 1.5, shoulders: 0.22 });
        framed.rebuild({
            arms: 1.5,
            shoulders: 0.22,
            frame: { shoulders: 0, chest: NaN, arms: -2, legs: 1 },
        });
        expect([...framed.position]).toEqual([...plain.position]);
        const none = stickFigure();
        const before = Float32Array.from(none.position);
        expect(none.rebuild({ frame: {} })).toBeNull();
        expect([...none.position]).toEqual([...before]);
    });
});

describe("putting flesh on a figure", () => {
    const [FRONT, LEFT, BACK, RIGHT] = [0, 1, 2, 3];

    it("moves the skin out from the bone, by a part of the bone's length", () => {
        // Muscle all round the middle of the limb: a tenth of its
        // length at its most, 4 cm.
        const made = limbToFlesh([{ along: [0.5, 0.5], muscle: 0.1 }]);
        putFlesh([made.mesh], made.limbs, 1, 0, -1);
        expect(made.at(2, FRONT)[2]).toBeCloseTo(-0.09, 6);
        expect(made.at(2, LEFT)[0]).toBeCloseTo(0.09, 6);
        expect(made.at(2, BACK)[2]).toBeCloseTo(0.09, 6);
        // Straight out: no higher, and not to one side.
        expect(made.at(2, FRONT)[0]).toBeCloseTo(0, 8);
        expect(made.at(2, FRONT)[1]).toBeCloseTo(0.2, 6);
        // Less towards its ends, and nothing at them.
        const quarter = made.at(1, FRONT)[2];
        expect(quarter).toBeLessThan(-0.05);
        expect(quarter).toBeGreaterThan(-0.09);
        expect(made.at(0, FRONT)[2]).toBeCloseTo(-0.05, 8);
        expect(made.at(4, FRONT)[2]).toBeCloseTo(-0.05, 8);
    });

    it("is as much as the sliders say, muscle and fat each in its places", () => {
        const swells: Limb["swells"] = [
            { along: [0.5, 0.5], toward: [1, 0, 0], muscle: 0.1 },
            { along: [0.5, 0.5], toward: [-1, 0, 0], fat: 0.2 },
        ];
        const out = (muscle: number, fat: number) => {
            const made = limbToFlesh(swells);
            putFlesh([made.mesh], made.limbs, muscle, fat, -1);
            return [-made.at(2, FRONT)[2] - 0.05, made.at(2, BACK)[2] - 0.05];
        };
        // Muscle on the front of it, fat on its back; neither moves the
        // other's side, and half the slider is half the flesh.
        expect(out(1, 0)[0]).toBeCloseTo(0.04, 6);
        expect(out(1, 0)[1]).toBeCloseTo(0, 8);
        expect(out(0, 1)[0]).toBeCloseTo(0, 8);
        expect(out(0, 1)[1]).toBeCloseTo(0.08, 6);
        expect(out(0.5, 0.5)[0]).toBeCloseTo(0.02, 6);
        expect(out(0.5, 0.5)[1]).toBeCloseTo(0.04, 6);
        // With both at nothing, nothing is touched.
        const made = limbToFlesh(swells);
        const before = [...made.mesh.geometry.attributes.position.array];
        putFlesh([made.mesh], made.limbs, 0, 0, -1);
        expect([...made.mesh.geometry.attributes.position.array]).toEqual(
            before
        );
    });

    it("keeps to its own way round the bone, to each side alike", () => {
        // Out to the side: on a limb down the middle of the body, to
        // both sides; on one of the left, to the left only.
        const swells: Limb["swells"] = [
            { along: [0.5, 0.5], toward: [0, 0, 1], fat: 0.1 },
        ];
        const middle = limbToFlesh(swells);
        putFlesh([middle.mesh], middle.limbs, 0, 1, -1);
        expect(middle.at(2, LEFT)[0]).toBeCloseTo(0.09, 6);
        expect(middle.at(2, RIGHT)[0]).toBeCloseTo(-0.09, 6);
        expect(middle.at(2, FRONT)[2]).toBeCloseTo(-0.05, 8);
        const left = limbToFlesh(swells, 1);
        putFlesh([left.mesh], left.limbs, 0, 1, -1);
        expect(left.at(2, LEFT)[0]).toBeCloseTo(0.09, 6);
        expect(left.at(2, RIGHT)[0]).toBeCloseTo(-0.05, 8);
        // Forwards is whichever way the figure faces.
        const facing = limbToFlesh([
            { along: [0.5, 0.5], toward: [1, 0, 0], muscle: 0.1 },
        ]);
        putFlesh([facing.mesh], facing.limbs, 1, 0, 1);
        expect(facing.at(2, BACK)[2]).toBeCloseTo(0.09, 6);
        expect(facing.at(2, FRONT)[2]).toBeCloseTo(-0.05, 8);
    });

    it("fills a body out without deepening its hollows", () => {
        // A vertex nearer the bone than its neighbours moves as far out
        // as they do: the dip it makes is no deeper.
        const made = limbToFlesh([{ along: [0.5, 0.5], fat: 0.1 }]);
        made.mesh.geometry.attributes.position.setZ(2 * 4 + FRONT, -0.03);
        putFlesh([made.mesh], made.limbs, 0, 1, -1);
        expect(made.at(2, FRONT)[2]).toBeCloseTo(-0.07, 6);
        expect(made.at(2, BACK)[2]).toBeCloseTo(0.09, 6);
    });

    it("is what it grows out of, near its joint", () => {
        // A limb that grows out of another: at its joint its flesh is
        // all the other's, a quarter of the way along all its own.
        const made = limbToFlesh([{ along: [0.5, 0.6], fat: 0.1 }]);
        const other: Limb = {
            from: [0, -0.4, 0],
            to: [0, 0.4, 0],
            side: 0,
            swells: [{ along: [0.5, 1], fat: 0.05 }],
        };
        made.limb.under = { limb: other, until: 0.25 };
        const alone = limbToFlesh([{ along: [0.5, 0.6], fat: 0.1 }]);
        putFlesh([made.mesh], made.limbs, 0, 1, -1);
        putFlesh([alone.mesh], alone.limbs, 0, 1, -1);
        // At the joint: 5% of the other's 0.8 m, 4 cm.
        expect(made.at(0, FRONT)[2]).toBeCloseTo(-0.09, 6);
        // From a quarter of the way along, as it would be alone.
        for (const ring of [1, 2, 3])
            expect(made.at(ring, FRONT)[2]).toBeCloseTo(
                alone.at(ring, FRONT)[2],
                6
            );
    });

    it("moves what lies past a bone's end away from that end, as one", () => {
        // A bone that starts half-way up the mesh: its line runs on
        // down through the rings under it, as a trunk's does between
        // the legs.
        const made = limbToFlesh([{ along: [0, 1], muscle: 0.1 }]);
        made.limb.from = [0, 0.2, 0];
        made.limb.to = [0, 0.6, 0];
        putFlesh([made.mesh], made.limbs, 1, 0, -1);
        // Beside the bone's end, the skin goes straight out, 4 cm.
        expect(made.at(2, FRONT)[2]).toBeCloseTo(-0.09, 6);
        expect(made.at(2, FRONT)[1]).toBeCloseTo(0.2, 6);
        // Under it, away from the end: mostly down, and both sides of
        // the bone's line alike, so what lies across the line is not
        // pulled apart (22.5 mm of flesh, 11 mm between the two).
        const [front, back] = [made.at(0, FRONT), made.at(0, BACK)];
        expect(front[1]).toBeCloseTo(-0.021828, 5);
        expect(back[1]).toBeCloseTo(front[1], 8);
        expect(back[2] - front[2]).toBeCloseTo(0.110914, 5);
    });

    it("leaves what stands on the floor on it", () => {
        const made = limbToFlesh([{ along: [0, 1], fat: 0.1 }]);
        made.limb.from = [0, 0.2, 0];
        made.limb.to = [0, 0.6, 0];
        made.limb.standing = true;
        putFlesh([made.mesh], made.limbs, 0, 1, -1);
        // Its lowest ring spreads as it would, and goes no lower.
        expect(made.at(0, FRONT)[1]).toBe(0);
        expect(made.at(0, FRONT)[2]).toBeCloseTo(-0.055457, 5);
        expect(made.at(0, LEFT)[1]).toBe(0);
    });

    it("keeps a limb of one side on its side of the body", () => {
        // A left leg 6 cm from the body's middle, with 20 cm of fat on
        // it all round: outwards it goes as far as it likes; inwards,
        // to the middle and half a millimetre into the other leg.
        const swells: Limb["swells"] = [{ along: [0.5, 0.5], fat: 0.5 }];
        const made = limbToFlesh(swells, 1);
        made.limb.middle = -0.06;
        putFlesh([made.mesh], made.limbs, 0, 1, -1);
        expect(made.at(2, LEFT)[0]).toBeCloseTo(0.25, 6);
        expect(made.at(2, RIGHT)[0]).toBeCloseTo(-0.0605, 6);
        expect(made.at(2, FRONT)[2]).toBeCloseTo(-0.25, 6);
        // What was already past the middle is taken no further past.
        const past = limbToFlesh(swells, 1);
        past.limb.middle = -0.04;
        putFlesh([past.mesh], past.limbs, 0, 1, -1);
        expect(past.at(2, RIGHT)[0]).toBeCloseTo(-0.05, 8);
        expect(past.at(2, LEFT)[0]).toBeCloseTo(0.25, 6);
        // A limb down the middle of the body has no side to keep to.
        const trunk = limbToFlesh(swells);
        trunk.limb.middle = -0.04;
        putFlesh([trunk.mesh], trunk.limbs, 0, 1, -1);
        expect(trunk.at(2, RIGHT)[0]).toBeCloseTo(-0.25, 6);
    });

    it("turns the skin's normals as its surface turns, and keeps what was drawn", () => {
        const swells: Limb["swells"] = [
            { along: [0.5, 0.3], toward: [1, 0, 0], muscle: 0.2 },
        ];
        const lean = (made: ReturnType<typeof limbToFlesh>) =>
            // One normal is drawn leaning to one side of the way its
            // surface faces, as at a crease.
            made.mesh.geometry.attributes.normal.setXYZ(
                12,
                0.5,
                0,
                -Math.sqrt(0.75)
            );
        const of = (made: ReturnType<typeof limbToFlesh>, v: number) => {
            const normal = made.mesh.geometry.attributes.normal;
            return [normal.getX(v), normal.getY(v), normal.getZ(v)];
        };
        // Drawn facing as its surface does, the skin over the bulge now
        // leans back from it and up; under it, back and down.
        const plain = limbToFlesh(swells);
        putFlesh([plain.mesh], plain.limbs, 1, 0, -1);
        const [above, below] = [of(plain, 12), of(plain, 4)];
        expect(Math.hypot(...above)).toBeCloseTo(1, 6);
        expect(above[1]).toBeGreaterThan(0.2);
        expect(Math.hypot(...below)).toBeCloseTo(1, 6);
        expect(below[1]).toBeLessThan(-0.2);
        // A normal drawn leaning thirty degrees to one side of the way
        // its surface faces still leans thirty degrees from it.
        const made = limbToFlesh(swells);
        lean(made);
        putFlesh([made.mesh], made.limbs, 1, 0, -1);
        const leaning = of(made, 12);
        expect(Math.hypot(...leaning)).toBeCloseTo(1, 6);
        expect(
            leaning[0] * above[0] +
                leaning[1] * above[1] +
                leaning[2] * above[2]
        ).toBeCloseTo(Math.sqrt(0.75), 5);
        expect(leaning[0]).toBeGreaterThan(above[0] + 0.3);
        // A bone whose skin is spared keeps the way it faced.
        const spared = limbToFlesh(swells);
        lean(spared);
        const kept = [...spared.mesh.geometry.attributes.normal.array];
        putFlesh([spared.mesh], spared.limbs, 1, 0, -1, () => true);
        expect([...spared.mesh.geometry.attributes.normal.array]).toEqual(kept);
        expect(spared.at(2, FRONT)[2]).toBeCloseTo(-0.13, 6);
    });
});

describe("a build's muscle and fat", () => {
    it("are put on without moving a bone", () => {
        const figure = stickFigure();
        const before = Float32Array.from(figure.position);
        const faced = [...figure.normal];
        const lifted = [...figure.morph];
        expect(figure.rebuild({ muscle: 1 })).toBeNull();
        // Nothing else of it is touched: not the way a vertex faces, nor
        // what an expression moves it by.
        expect([...figure.normal]).toEqual(faced);
        expect([...figure.morph]).toEqual(lifted);
        // The arm's vertex stands further off its bone; its bones are
        // where they were, and its head is untouched.
        const upperArm = [4 * 3, 4 * 3 + 1, 4 * 3 + 2].map(
            (i) => figure.position[i] - before[i]
        );
        expect(Math.hypot(...upperArm)).toBeGreaterThan(0.003);
        expect(figure.rest("leftUpperArm").x).toBeCloseTo(0.15, 9);
        expect(figure.rest("leftHand").x).toBeCloseTo(0.55, 9);
        for (const v of [0, 1])
            for (let k = 0; k < 3; k++)
                expect(figure.position[v * 3 + k]).toBe(before[v * 3 + k]);
    });

    it("are sliders from none to the most there is", () => {
        const [most, more, none, less] = [1, 3, 0, -1].map((fat) => {
            const figure = stickFigure();
            const before = [...figure.position];
            figure.rebuild({ fat });
            return { now: [...figure.position], before };
        });
        // More than all of it is all of it; less than none is none.
        expect(more.now).toEqual(most.now);
        expect(most.now).not.toEqual(most.before);
        expect(none.now).toEqual(none.before);
        expect(less.now).toEqual(less.before);
    });

    it("are taken whole, whatever part of the build is taken", () => {
        const [some, none] = [stickFigure(), stickFigure()];
        some.rebuild({ amount: 0, heads: 10, fat: 0.5 });
        none.rebuild({ fat: 0.5 });
        expect([...some.position]).toEqual([...none.position]);
        // The belly's vertex has come forwards (the figure faces -z);
        // 0 of ten heads leaves the head as it was.
        expect(some.position[10 * 3 + 2]).toBeGreaterThan(0.06);
        expect(some.position[1]).toBeCloseTo(1.6, 6);
    });
});
