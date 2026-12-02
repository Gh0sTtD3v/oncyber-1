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

    it("recolours and moves a frame in place, without a new geometry", () => {
        const parent = new THREE.Group();
        const frames = new OrnateFrames(
            parent as any,
            new THREE.MeshBasicMaterial() as any
        );
        const key = {};
        frames.set(key, layout.ornate!, "#b8832e", at(0));
        frames.flush();
        const geometry = frames.mesh.geometry;
        const before = geometry.getAttribute("color").getX(0);

        frames.set(key, layout.ornate!, "#b9bcbf", at(0));
        frames.flush();
        expect(frames.mesh.geometry).toBe(geometry);
        expect(geometry.getAttribute("color").getX(0)).not.toBe(before);

        const x = geometry.getAttribute("position").getX(0);
        frames.set(key, layout.ornate!, "#b9bcbf", at(3));
        frames.flush();
        expect(frames.mesh.geometry).toBe(geometry);
        expect(geometry.getAttribute("position").getX(0)).toBeCloseTo(x + 3);
    });

    it("does nothing when the same frame is set again", () => {
        const parent = new THREE.Group();
        const frames = new OrnateFrames(
            parent as any,
            new THREE.MeshBasicMaterial() as any
        );
        const key = {};
        frames.set(key, layout.ornate!, "#b8832e", at(0));
        frames.flush();
        const version = (
            frames.mesh.geometry.getAttribute(
                "position"
            ) as THREE.BufferAttribute
        ).version;
        frames.set(key, layout.ornate!, "#b8832e", at(0));
        frames.flush();
        expect(
            (
                frames.mesh.geometry.getAttribute(
                    "position"
                ) as THREE.BufferAttribute
            ).version
        ).toBe(version);
    });

    it("carries flat normals and a sphere around every frame, without recomputing them", () => {
        const parent = new THREE.Group();
        const frames = new OrnateFrames(
            parent as any,
            new THREE.MeshBasicMaterial() as any
        );
        const turned = {
            position: { x: 4, y: 1.6, z: -2 },
            quaternion: new THREE.Quaternion().setFromAxisAngle(
                new THREE.Vector3(0, 1, 0),
                Math.PI / 3
            ),
        };
        frames.set({}, layout.ornate!, "#b8832e", at(0));
        frames.set({}, layout.ornate!, "#b8832e", turned);
        frames.flush();
        const geometry = frames.mesh.geometry;
        const expected = geometry.clone();
        expected.computeVertexNormals();
        const normal = geometry.getAttribute("normal");
        const want = expected.getAttribute("normal");
        for (let i = 0; i < normal.count; i += 97) {
            expect(normal.getX(i)).toBeCloseTo(want.getX(i), 3);
            expect(normal.getY(i)).toBeCloseTo(want.getY(i), 3);
            expect(normal.getZ(i)).toBeCloseTo(want.getZ(i), 3);
        }
        const sphere = geometry.boundingSphere!;
        const position = geometry.getAttribute("position");
        const p = new THREE.Vector3();
        for (let i = 0; i < position.count; i++) {
            p.fromBufferAttribute(position, i);
            expect(sphere.containsPoint(p)).toBe(true);
        }
    });
});
