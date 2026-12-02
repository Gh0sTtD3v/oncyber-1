import * as THREE from "three";
import { OrnateFrames, ornateFrameBuffers } from "./ornateFrames";
import { galleryFrameLayout, normalizeFrame } from "./galleryFrame";

const layout = galleryFrameLayout({
    width: 1,
    height: 1.4,
    depth: 0.04,
    frame: normalizeFrame({ style: "lobby" })!,
});
const at = (x: number) => ({
    position: { x, y: 1.6, z: 0 },
    quaternion: new THREE.Quaternion(),
});

describe("OrnateFrames", () => {
    it("draws every carved frame in a room as one mesh", () => {
        const parent = new THREE.Group();
        const frames = new OrnateFrames(
            parent as any,
            new THREE.MeshBasicMaterial() as any
        );
        const one = ornateFrameBuffers(layout.ornate!, "#b8832e", at(0));
        const keys = Array.from({ length: 20 }, () => ({}));
        keys.forEach((key, i) =>
            frames.set(key, layout.ornate!, "#b8832e", at(i * 2))
        );
        frames.flush();
        expect(parent.children).toHaveLength(1);
        const count = frames.mesh.geometry.getAttribute("position").count;
        expect(count).toBe((one.position.length / 3) * 20);
        // A carved frame stays a few thousand triangles.
        expect(one.position.length / 9).toBeLessThan(6000);

        frames.setVisible(keys[0], false);
        frames.remove(keys[1]);
        frames.flush();
        expect(frames.mesh.geometry.getAttribute("position").count).toBe(
            (one.position.length / 3) * 18
        );
        for (const key of keys) frames.remove(key);
        frames.flush();
        expect(frames.mesh.visible).toBe(false);
    });

    it("places the relief in front of the wall and around the art", () => {
        const { position } = ornateFrameBuffers(
            layout.ornate!,
            "#b8832e",
            at(0)
        );
        let minX = Infinity;
        let maxX = -Infinity;
        for (let i = 0; i < position.length; i += 3) {
            minX = Math.min(minX, position[i]);
            maxX = Math.max(maxX, position[i]);
        }
        expect(maxX - minX).toBeCloseTo(layout.outer.w, 1);
    });
});
