/** @jest-environment node */
import { readFileSync } from "fs";
import path from "path";
import * as THREE from "three/webgpu";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { castHairOf, orderedLevels } from "./castHair";
import { collapseOrder } from "./detail";
import { DETAIL_ATTRIBUTE, encodeCost } from "./format";
import { DEFAULT_HAIR } from "./hairFiles";
import { LEVEL_COUNT, levelFor, levelTolerance } from "./levels";

/** A cap of hair: a fan of triangles over the crown. */
function cap() {
    const geometry = new THREE.BufferGeometry();
    const at = [0, 1.75, 0];
    for (let i = 0; i < 8; i++) {
        const turn = (i / 8) * Math.PI * 2;
        at.push(Math.cos(turn) * 0.1, 1.65, Math.sin(turn) * 0.1);
    }
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
    geometry.setAttribute(
        "color",
        new THREE.Float32BufferAttribute(new Float32Array(27).fill(0.8), 3)
    );
    const index: number[] = [];
    for (let i = 0; i < 8; i++) index.push(0, 1 + i, 1 + ((i + 1) % 8));
    geometry.setIndex(index);
    return geometry;
}

/**
 * A lock: a closed tube of four sides and `rings` rings, 10 cm from ring
 * to ring, a centimetre across, pointed at both ends; with the order
 * its vertices can go in, as a hair file keeps it.
 */
function lock(rings = 9) {
    const at: number[] = [];
    const index: number[] = [];
    for (let i = 0; i < rings; i++)
        for (let k = 0; k < 4; k++) {
            const turn = (k / 4) * Math.PI * 2;
            at.push(
                Math.cos(turn) * 0.005,
                1 + i * 0.1,
                Math.sin(turn) * 0.005
            );
        }
    for (let i = 0; i + 1 < rings; i++)
        for (let k = 0; k < 4; k++) {
            const [a, b] = [i * 4 + k, i * 4 + ((k + 1) % 4)];
            index.push(a, a + 4, b, b, a + 4, b + 4);
        }
    // Its two ends, each a point.
    const [foot, tip] = [rings * 4, rings * 4 + 1];
    at.push(0, 0.99, 0, 0, 1 + (rings - 1) * 0.1 + 0.01, 0);
    for (let k = 0; k < 4; k++) {
        index.push(foot, k, (k + 1) % 4);
        const top = (rings - 1) * 4;
        index.push(tip, top + ((k + 1) % 4), top + k);
    }
    const position = Float32Array.from(at);
    const order = collapseOrder({ position, indices: index });
    const stored = new Uint16Array((position.length / 3) * 2);
    for (let v = 0; v < position.length / 3; v++) {
        stored[v * 2] = order.parent[v];
        stored[v * 2 + 1] = encodeCost(order.cost[v]);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
    geometry.setAttribute(
        DETAIL_ATTRIBUTE.toLowerCase(),
        new THREE.BufferAttribute(stored, 2)
    );
    geometry.setIndex(index);
    return geometry;
}

describe("hair worn from a file, for a cast", () => {
    it("is the file's mesh on the head's bone alone, covering no skin", () => {
        const file = cap();
        const material = new THREE.MeshLambertNodeMaterial();
        const hair = castHairOf("sakurada", file, 15, material);
        expect(hair.key).toBe("hair:sakurada");
        expect(hair.material).toBe(material);
        expect(hair.hides).toEqual([]);
        const bones = hair.geometry.getAttribute("skinIndex");
        const shares = hair.geometry.getAttribute("skinWeight");
        for (const v of [0, 4, 8]) {
            expect([
                bones.getX(v),
                bones.getY(v),
                shares.getX(v),
                shares.getY(v),
            ]).toEqual([15, 0, 1, 0]);
        }
        // The file's own mesh is left as it was, for the next cast.
        expect(file.hasAttribute("skinIndex")).toBe(false);
        // A file that says nothing of its vertices' order is whole at
        // every size.
        expect(hair.level).toBeUndefined();
    });

    it("is drawn by size from the order its file keeps, and keeps that order off the card", () => {
        const file = lock();
        const hair = castHairOf(
            "long",
            file,
            1,
            new THREE.MeshLambertNodeMaterial()
        );
        const whole = hair.geometry.index;
        expect(whole.count).toBe((8 * 8 + 8) * 3);
        expect(hair.level(0)).toBe(whole);
        // What is drawn has no use for the order; the file keeps its own.
        const name = DETAIL_ATTRIBUTE.toLowerCase();
        expect(hair.geometry.hasAttribute(name)).toBe(false);
        expect(file.hasAttribute(name)).toBe(true);
        // A straight lock loses its middle rings for next to nothing.
        const fine = hair.level(levelFor(0.001));
        expect(fine.count).toBeLessThan(whole.count / 2);
        // The same list each time, and none past the last level.
        expect(hair.level(levelFor(0.001))).toBe(fine);
        expect(hair.level(LEVEL_COUNT + 5)).toBe(hair.level(LEVEL_COUNT - 1));
    });

    it("never loses a lock: far off it is a few triangles as long as it was", () => {
        const file = lock();
        const level = orderedLevels(
            file.index,
            file.getAttribute(DETAIL_ATTRIBUTE.toLowerCase())
        );
        const place = file.getAttribute("position");
        let fewer = file.index.count;
        for (let at = 1; at < LEVEL_COUNT; at++) {
            const list = level(at);
            // Never more than the level before, and never nothing.
            expect(list.count).toBeLessThanOrEqual(fewer);
            expect(list.count).toBeGreaterThanOrEqual(4 * 3);
            fewer = list.count;
            let [low, high] = [Infinity, -Infinity];
            for (let i = 0; i < list.count; i++) {
                low = Math.min(low, place.getY(list.getX(i)));
                high = Math.max(high, place.getY(list.getX(i)));
            }
            // From its foot to its tip, to within what the level allows
            // (and it allows 6.4 cm at most).
            expect(high - low).toBeGreaterThan(0.82 - 0.13);
        }
        expect(fewer).toBeLessThanOrEqual(8 * 3);
    });
});

describe("the hair file figure avatars wear", () => {
    const file = readFileSync(
        path.join(__dirname, `../../../public/models/hair/${DEFAULT_HAIR}.glb`)
    );
    const read = async () => {
        const gltf = await new GLTFLoader()
            .setMeshoptDecoder(MeshoptDecoder)
            .parseAsync(
                file.buffer.slice(
                    file.byteOffset,
                    file.byteOffset + file.byteLength
                ) as ArrayBuffer,
                ""
            );
        let geometry: THREE.BufferGeometry | undefined;
        gltf.scene.traverse((object) => {
            const mesh = object as THREE.Mesh;
            if (mesh.isMesh && !geometry) geometry = mesh.geometry;
        });
        return geometry;
    };
    /** How many pieces a list of triangles is in. */
    const pieces = (index: THREE.BufferAttribute, vertices: number) => {
        const into = Int32Array.from({ length: vertices }, (_, v) => v);
        const find = (v: number): number =>
            into[v] === v ? v : (into[v] = find(into[v]));
        for (let t = 0; t < index.count; t += 3) {
            into[find(index.getX(t))] = find(index.getX(t + 1));
            into[find(index.getX(t + 1))] = find(index.getX(t + 2));
        }
        const roots = new Set<number>();
        for (let i = 0; i < index.count; i++) roots.add(find(index.getX(i)));
        return roots.size;
    };

    it("says when each vertex can go: it thins lock by lock, and far off does without the locks that lie against the rest", async () => {
        const geometry = await read();
        const hair = castHairOf(
            DEFAULT_HAIR,
            geometry,
            0,
            new THREE.MeshLambertNodeMaterial()
        );
        expect(hair.level).toBeDefined();
        const vertices = geometry.getAttribute("position").count;
        const whole = hair.geometry.index;
        const locks = pieces(whole, vertices);
        expect(locks).toBeGreaterThan(50);
        const counts = Array.from(
            { length: LEVEL_COUNT },
            (_, level) => hair.level(level).count / 3
        );
        expect(counts[0]).toBe(whole.count / 3);
        for (let level = 1; level < LEVEL_COUNT; level++)
            expect(counts[level]).toBeLessThanOrEqual(counts[level - 1]);
        // A head 20 pixels wide (1.6 cm to the pixel) and one of 7.
        expect(counts[levelFor(0.016)]).toBeLessThan(counts[0] / 6);
        expect(counts[LEVEL_COUNT - 1]).toBeLessThan(counts[0] / 40);
        // Every lock is there while a lock can be told from the next.
        for (const level of [6, 10])
            expect(pieces(hair.level(level), vertices)).toBe(locks);
        // Far off, a head a few pixels wide, it is the locks no other
        // lies against: under half of them, and still a head of hair.
        const left = pieces(hair.level(LEVEL_COUNT - 1), vertices);
        expect(left).toBeLessThan(locks / 2);
        expect(left).toBeGreaterThan(12);
    });

    it("does without nothing that what it keeps does not lie near: a size's tolerance and half again", async () => {
        const geometry = await read();
        const hair = castHairOf(
            DEFAULT_HAIR,
            geometry,
            0,
            new THREE.MeshLambertNodeMaterial()
        );
        const place = geometry.getAttribute("position");
        const corner = (index: THREE.BufferAttribute, at: number) =>
            new THREE.Vector3().fromBufferAttribute(place, index.getX(at));
        for (const level of [12, 14, LEVEL_COUNT - 1]) {
            const list = hair.level(level);
            const kept: THREE.Triangle[] = [];
            for (let t = 0; t < list.count; t += 3)
                kept.push(
                    new THREE.Triangle(
                        corner(list, t),
                        corner(list, t + 1),
                        corner(list, t + 2)
                    )
                );
            const [at, nearest] = [new THREE.Vector3(), new THREE.Vector3()];
            let furthest = 0;
            for (let v = 0; v < place.count; v++) {
                at.fromBufferAttribute(place, v);
                let least = Infinity;
                for (const triangle of kept) {
                    triangle.closestPointToPoint(at, nearest);
                    least = Math.min(least, nearest.distanceToSquared(at));
                }
                furthest = Math.max(furthest, Math.sqrt(least));
            }
            expect(furthest).toBeLessThan(levelTolerance(level) * 1.5);
        }
    });

    it("keeps its outline at every size, to within what the size can show", async () => {
        const geometry = await read();
        const hair = castHairOf(
            DEFAULT_HAIR,
            geometry,
            0,
            new THREE.MeshLambertNodeMaterial()
        );
        const place = geometry.getAttribute("position");
        const box = (index: THREE.BufferAttribute) => {
            const bounds = new THREE.Box3();
            const at = new THREE.Vector3();
            for (let i = 0; i < index.count; i++)
                bounds.expandByPoint(
                    at.fromBufferAttribute(place, index.getX(i))
                );
            return bounds;
        };
        const whole = box(hair.geometry.index);
        for (const [level, allowed] of [
            [7, 0.002],
            [11, 0.008],
            [15, 0.032],
        ] as const) {
            const coarse = box(hair.level(level));
            for (const axis of ["x", "y", "z"] as const) {
                expect(coarse.min[axis] - whole.min[axis]).toBeLessThan(
                    allowed
                );
                expect(whole.max[axis] - coarse.max[axis]).toBeLessThan(
                    allowed
                );
            }
        }
    });
});
