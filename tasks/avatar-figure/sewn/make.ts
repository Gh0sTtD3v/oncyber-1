/**
 * Sewn clothes, step one: hands the figure's body to the sewing
 * simulator. The simulator tells inside from outside by the mesh, so it
 * gets a closed copy of the skin, meshed from the body's distance field,
 * each vertex following the limb of the skin vertex nearest it.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { meshField } from "../../../frontend/features/procedural-avatar/kernel/mesher";
import { bodyField } from "../clothes/bodyField";
import { loadFigure, type Figure, type V3 } from "../clothes/figure";
import { writeBody } from "./body";

declare const process: { argv: string[]; env: Record<string, string> };

const ROOT = process.env.CLOTHES_ROOT;
const FIGURE = path.join(ROOT, "frontend/public/models/figure_male.vrm");
const out = process.argv[2];
const cell = Number(process.argv[3] || 0.006);
mkdirSync(out, { recursive: true });
const figure = await loadFigure(FIGURE);

function closedSkin(figure: Figure): Figure {
    const body = bodyField(figure, { cell: 0.004 });
    const P = figure.positions;
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < P.length; i += 3)
        for (let k = 0; k < 3; k++) {
            min[k] = Math.min(min[k], P[i + k] - 0.02);
            max[k] = Math.max(max[k], P[i + k] + 0.02);
        }
    const raw = meshField(body.skin, {
        min: min as [number, number, number],
        max: max as [number, number, number],
        cell,
    });
    const count = raw.positions.length / 3;
    const joints = new Uint16Array(count * 4);
    const weights = new Float32Array(count * 4);
    // Nearest skin vertex, through a coarse grid.
    const grid = new Map<string, number[]>();
    const key = (x: number, y: number, z: number) =>
        `${Math.floor(x / 0.03)},${Math.floor(y / 0.03)},${Math.floor(
            z / 0.03
        )}`;
    for (let v = 0; v < P.length / 3; v++) {
        const k = key(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(v);
    }
    for (let v = 0; v < count; v++) {
        const [x, y, z] = raw.positions.subarray(v * 3, v * 3 + 3);
        let best = -1;
        let bestD = Infinity;
        for (let r = 1; r <= 4 && best < 0; r++)
            for (let i = -r; i <= r; i++)
                for (let j = -r; j <= r; j++)
                    for (let k = -r; k <= r; k++) {
                        const cellList = grid.get(
                            key(x + i * 0.03, y + j * 0.03, z + k * 0.03)
                        );
                        if (!cellList) continue;
                        for (const u of cellList) {
                            const d =
                                (P[u * 3] - x) ** 2 +
                                (P[u * 3 + 1] - y) ** 2 +
                                (P[u * 3 + 2] - z) ** 2;
                            if (d < bestD) {
                                bestD = d;
                                best = u;
                            }
                        }
                    }
        joints.set(figure.joints.subarray(best * 4, best * 4 + 4), v * 4);
        weights.set(figure.weights.subarray(best * 4, best * 4 + 4), v * 4);
    }
    return {
        ...figure,
        positions: raw.positions,
        normals: raw.normals,
        indices: raw.indices,
        bodyTriangles: raw.indices.length / 3,
        joints,
        weights,
    };
}

/**
 * Lowers both arms by `degrees` about the shoulders, as the figure stands
 * when it walks: cloth draped on a T-pose hangs in folds under the arms
 * that it never has once they are down. Each vertex moves by its arm
 * bones' share of its weight (linear blend skinning with one rotation).
 */
export function lowerArms(figure: Figure, degrees: number): Figure {
    const a = (degrees * Math.PI) / 180;
    const sides = [
        { name: "left", bones: new Set<number>() },
        { name: "right", bones: new Set<number>() },
    ].map((side) => {
        const shoulder = figure.joint(`${side.name}UpperArm`);
        // Arm held out toward -x or +x: turn it down either way.
        const s = shoulder[0] < 0 ? 1 : -1;
        const c = Math.cos(s * a);
        const n = Math.sin(s * a);
        for (const part of ["UpperArm", "LowerArm", "Hand"].concat(
            ["Thumb", "Index", "Middle", "Ring", "Little"].flatMap((f) =>
                ["Metacarpal", "Proximal", "Intermediate", "Distal"].map(
                    (k) => f + k
                )
            )
        )) {
            try {
                const b = figure.bone(side.name + part);
                if (b >= 0) side.bones.add(b);
            } catch {
                // not every figure has every finger bone
            }
        }
        const turn = (p: V3): V3 => {
            const x = p[0] - shoulder[0];
            const y = p[1] - shoulder[1];
            return [
                shoulder[0] + c * x - n * y,
                shoulder[1] + n * x + c * y,
                p[2],
            ];
        };
        return { ...side, turn };
    });
    const P = figure.positions;
    const out = new Float32Array(P.length);
    for (let v = 0; v < P.length / 3; v++) {
        const p: V3 = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
        const q: V3 = [0, 0, 0];
        let rest = 0;
        for (let k = 0; k < 4; k++) {
            const w = figure.weights[v * 4 + k];
            const b = figure.joints[v * 4 + k];
            const side = sides.find((s) => s.bones.has(b));
            if (!side) {
                rest += w;
                continue;
            }
            const t = side.turn(p);
            for (let i = 0; i < 3; i++) q[i] += w * t[i];
        }
        for (let i = 0; i < 3; i++) out[v * 3 + i] = q[i] + rest * p[i];
    }
    const armOf = (name: string) =>
        sides.find((s) => name.startsWith(s.name) && /Arm|Hand/.test(name));
    return {
        ...figure,
        positions: out,
        joint(name) {
            const p = figure.joint(name);
            const side = armOf(name);
            return side && !/UpperArm/.test(name) ? side.turn(p) : p;
        },
    };
}

const closed = lowerArms(closedSkin(figure), Number(process.argv[4] || 0));
console.log(
    `closed skin: ${closed.positions.length / 3} vertices, ${
        closed.indices.length / 3
    } triangles`
);
const m = writeBody(closed, out);
console.log(JSON.stringify(m.body));
