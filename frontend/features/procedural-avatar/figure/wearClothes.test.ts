/** @jest-environment node */
import * as THREE from "three/webgpu";
import { hideCovered } from "./wearClothes";

/** A strip of ten triangles, numbered by their first corner. */
function strip() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(new Float32Array(36), 3)
    );
    geometry.setIndex(
        Array.from({ length: 10 }, (_, t) => [t, t + 1, t + 2]).flat()
    );
    return geometry;
}
const firsts = (geometry: THREE.BufferGeometry) =>
    Array.from({ length: geometry.index.count / 3 }, (_, t) =>
        geometry.index.getX(t * 3)
    );

describe("the skin left out under what a figure wears", () => {
    it("is what a file names, by the body's triangles as the figure has them", () => {
        const body = strip();
        hideCovered(body, [2, 3]);
        expect(firsts(body)).toEqual([0, 1, 5, 6, 7, 8, 9]);
    });

    it("is what each thing covers when two are worn, whichever went on first", () => {
        // An outfit, then shoes beside it: the second file counts the
        // body's triangles as the figure has them too, not as the first
        // left them.
        const [one, other] = [strip(), strip()];
        hideCovered(one, [2, 3]);
        hideCovered(one, [4, 2, 8, 5]);
        hideCovered(other, [4, 2, 8, 5]);
        hideCovered(other, [2, 3]);
        expect(firsts(one)).toEqual([0, 1, 6, 7]);
        expect(firsts(other)).toEqual(firsts(one));
    });

    it("leaves a body alone that nothing covers", () => {
        const body = strip();
        const whole = body.index;
        hideCovered(body, []);
        expect(body.index).toBe(whole);
    });
});
