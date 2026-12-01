import * as THREE from "three";
import { createProceduralRig } from "./proceduralRig";
test("down", () => {
    for (const [rootY, edge] of [
        [0.77, 0.1],
        [0.77, 0.05],
        [0.8, -0.05],
        [0.72, 0.02],
    ]) {
        const root = new THREE.Group();
        root.position.y = rootY;
        const bones: Record<string, THREE.Bone> = {};
        const add = (
            n: string,
            p: THREE.Object3D,
            x: number,
            y: number,
            z = 0
        ) => {
            const b = new THREE.Bone();
            b.position.set(x, y, z);
            p.add(b);
            return (bones[n] = b);
        };
        const hips = add("hips", root, 0, 0.95);
        for (const [s, x] of [
            ["left", -0.12],
            ["right", 0.12],
        ] as const) {
            const u = add(`${s}UpperLeg`, hips, x, 0);
            const l = add(`${s}LowerLeg`, u, 0, -0.43, -0.08);
            const f = add(`${s}Foot`, l, 0, -0.42, 0.08);
            add(`${s}Toes`, f, 0, -0.05, 0.12);
        }
        root.updateMatrixWorld(true);
        const g = (_x: number, z: number) =>
            z < edge ? 0.85 : z < edge + 0.32 ? 0.68 : 0.51;
        const c = createProceduralRig(
            THREE,
            root,
            (n) => bones[n],
            {},
            { ground: g }
        );
        for (let i = 0; i < 90; i++) {
            c.restore();
            c.update(1 / 60, {
                speed: 0,
                grounded: true,
                quality: "full",
            } as any);
        }
        root.updateMatrixWorld(true);
        const p = (b: THREE.Object3D) =>
            b.getWorldPosition(new THREE.Vector3());
        const L = p(bones.leftFoot),
            R = p(bones.rightFoot);
        console.log(
            rootY,
            edge,
            "L",
            L.y.toFixed(3),
            L.z.toFixed(3),
            "ground",
            g(0, L.z),
            "R",
            R.y.toFixed(3),
            R.z.toFixed(3),
            "ground",
            g(0, R.z),
            "hips",
            p(bones.hips).y.toFixed(3)
        );
    }
});
