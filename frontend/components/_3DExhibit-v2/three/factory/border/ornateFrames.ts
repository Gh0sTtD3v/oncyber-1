import * as THREE from "three/webgpu";
import { ornateFrameSurfaces } from "./ornateFrame";
import type { GalleryFrameLayout } from "./galleryFrame";

type Ornate = NonNullable<GalleryFrameLayout["ornate"]>;

interface Placement {
    position: { x: number; y: number; z: number };
    quaternion: THREE.Quaternion;
}

interface Entry {
    position: Float32Array;
    color: Float32Array;
    visible: boolean;
}

/** Tones of a carved frame from its base colour (see ORNATE_TONES). */
export function ornateTones(base: string): [number, number, number][] {
    const c = new THREE.Color(base);
    const scale = (k: number, lift: number): [number, number, number] => [
        Math.min(1, c.r * k + lift),
        Math.min(1, c.g * k + lift),
        Math.min(1, c.b * k + lift),
    ];
    return [
        scale(1, 0),
        scale(1.28, 0.05),
        scale(0.52, 0),
        [0.13, 0.105, 0.08],
    ];
}

/**
 * The relief of one carved frame, placed by the artwork's position and
 * rotation: positions and colours, three vertices per triangle.
 */
export function ornateFrameBuffers(
    ornate: Ornate,
    color: string,
    placement: Placement
) {
    const surfaces = ornateFrameSurfaces({
        width: ornate.w,
        height: ornate.h,
        openingWidth: ornate.openingW,
        openingHeight: ornate.openingH,
        band: ornate.band,
        unit: ornate.unit,
    });
    const count = surfaces.reduce((n, s) => n + s.length, 0);
    const position = new Float32Array(count);
    const colors = new Float32Array(count);
    const tones = ornateTones(color);
    const v = new THREE.Vector3();
    const { x: px, y: py, z: pz } = placement.position;
    let o = 0;
    surfaces.forEach((surface, tone) => {
        const [r, g, b] = tones[tone];
        for (let i = 0; i < surface.length; i += 3) {
            v.set(surface[i], surface[i + 1], surface[i + 2] + ornate.z);
            v.applyQuaternion(placement.quaternion);
            position[o] = v.x + px;
            position[o + 1] = v.y + py;
            position[o + 2] = v.z + pz;
            colors[o] = r;
            colors[o + 1] = g;
            colors[o + 2] = b;
            o += 3;
        }
    });
    return { position, color: colors };
}

/**
 * Every carved frame in a space in one mesh and one draw. An artwork's
 * relief is built once when its frame changes; the shared geometry is
 * re-joined only on the next flush after a change.
 */
export class OrnateFrames {
    readonly mesh: THREE.Mesh;
    private entries = new Map<object, Entry>();
    private dirty = false;

    constructor(
        parent: THREE.Object3D,
        material: THREE.Material,
        makeMesh: (
            geometry: THREE.BufferGeometry,
            material: THREE.Material
        ) => THREE.Mesh = (g, m) => new THREE.Mesh(g, m)
    ) {
        this.mesh = makeMesh(new THREE.BufferGeometry(), material);
        this.mesh.name = "ornateFrames";
        this.mesh.visible = false;
        parent.add(this.mesh);
    }

    set(
        key: object,
        ornate: Ornate,
        color: string,
        placement: Placement,
        visible = true
    ) {
        this.entries.set(key, {
            ...ornateFrameBuffers(ornate, color, placement),
            visible,
        });
        this.dirty = true;
    }

    setVisible(key: object, visible: boolean) {
        const entry = this.entries.get(key);
        if (!entry || entry.visible === visible) return;
        entry.visible = visible;
        this.dirty = true;
    }

    remove(key: object) {
        if (this.entries.delete(key)) this.dirty = true;
    }

    get size() {
        return this.entries.size;
    }

    /** Joins the frames into the shared geometry, when something changed. */
    flush() {
        if (!this.dirty) return;
        this.dirty = false;
        let count = 0;
        for (const entry of this.entries.values())
            if (entry.visible) count += entry.position.length;
        const position = new Float32Array(count);
        const color = new Float32Array(count);
        let offset = 0;
        for (const entry of this.entries.values()) {
            if (!entry.visible) continue;
            position.set(entry.position, offset);
            color.set(entry.color, offset);
            offset += entry.position.length;
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute(
            "position",
            new THREE.BufferAttribute(position, 3)
        );
        geometry.setAttribute("color", new THREE.BufferAttribute(color, 3));
        // Unindexed: each triangle gets its own flat normal.
        geometry.computeVertexNormals();
        geometry.computeBoundingSphere();
        this.mesh.geometry.dispose();
        this.mesh.geometry = geometry;
        this.mesh.visible = count > 0;
    }

    dispose() {
        this.entries.clear();
        this.mesh.removeFromParent();
        this.mesh.geometry.dispose();
    }
}
