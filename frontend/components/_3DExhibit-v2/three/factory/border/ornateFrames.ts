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
    /** What `position` and `color` were built from, to skip repeats. */
    shapeKey: string;
    placeKey: string;
    colorKey: string;
    /** The relief's own surfaces, kept for recolouring and moving. */
    surfaces: number[][];
    visible: boolean;
}

function shapeKeyOf(ornate: Ornate) {
    return [
        ornate.w,
        ornate.h,
        ornate.openingW,
        ornate.openingH,
        ornate.band,
        ornate.unit,
        ornate.z,
    ].join(",");
}

function placeKeyOf({ position: p, quaternion: q }: Placement) {
    return [p.x, p.y, p.z, q.x, q.y, q.z, q.w].join(",");
}

function surfacesOf(ornate: Ornate) {
    return ornateFrameSurfaces({
        width: ornate.w,
        height: ornate.h,
        openingWidth: ornate.openingW,
        openingHeight: ornate.openingH,
        band: ornate.band,
        unit: ornate.unit,
    });
}

const _v = new THREE.Vector3();

function placeSurfaces(
    surfaces: number[][],
    z: number,
    placement: Placement,
    out: Float32Array
) {
    const { x: px, y: py, z: pz } = placement.position;
    let o = 0;
    for (const surface of surfaces)
        for (let i = 0; i < surface.length; i += 3) {
            _v.set(surface[i], surface[i + 1], surface[i + 2] + z);
            _v.applyQuaternion(placement.quaternion);
            out[o] = _v.x + px;
            out[o + 1] = _v.y + py;
            out[o + 2] = _v.z + pz;
            o += 3;
        }
}

function colourSurfaces(
    surfaces: number[][],
    color: string,
    out: Float32Array
) {
    const tones = ornateTones(color);
    let o = 0;
    surfaces.forEach((surface, tone) => {
        const [r, g, b] = tones[tone];
        for (let i = 0; i < surface.length; i += 3) {
            out[o] = r;
            out[o + 1] = g;
            out[o + 2] = b;
            o += 3;
        }
    });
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
    const surfaces = surfacesOf(ornate);
    const count = surfaces.reduce((n, s) => n + s.length, 0);
    const position = new Float32Array(count);
    const colors = new Float32Array(count);
    placeSurfaces(surfaces, ornate.z, placement, position);
    colourSurfaces(surfaces, color, colors);
    return { position, color: colors, surfaces };
}

/**
 * Every carved frame in a space in one mesh and one draw. An artwork's
 * relief is carved once per shape: a move only re-places it and a new
 * colour only rewrites its colours, so dragging an artwork or a colour
 * wheel stays cheap. The shared geometry is updated in place on the next
 * flush after a change, and only re-made when the vertex count changes.
 */
export class OrnateFrames {
    readonly mesh: THREE.Mesh;
    private entries = new Map<object, Entry>();
    private dirty = false;
    /** Only colours changed since the last flush. */
    private colorOnly = true;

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
        const shapeKey = shapeKeyOf(ornate);
        const placeKey = placeKeyOf(placement);
        const colorKey = color.toLowerCase();
        const entry = this.entries.get(key);
        if (entry && entry.shapeKey === shapeKey) {
            if (entry.visible !== visible) {
                entry.visible = visible;
                this.changed(false);
            }
            if (entry.placeKey !== placeKey) {
                placeSurfaces(
                    entry.surfaces,
                    ornate.z,
                    placement,
                    entry.position
                );
                entry.placeKey = placeKey;
                this.changed(false);
            }
            if (entry.colorKey !== colorKey) {
                colourSurfaces(entry.surfaces, color, entry.color);
                entry.colorKey = colorKey;
                this.changed(true);
            }
            return;
        }
        this.entries.set(key, {
            ...ornateFrameBuffers(ornate, color, placement),
            shapeKey,
            placeKey,
            colorKey,
            visible,
        });
        this.changed(false);
    }

    private changed(colorOnly: boolean) {
        if (!this.dirty) this.colorOnly = colorOnly;
        else this.colorOnly &&= colorOnly;
        this.dirty = true;
    }

    setVisible(key: object, visible: boolean) {
        const entry = this.entries.get(key);
        if (!entry || entry.visible === visible) return;
        entry.visible = visible;
        this.changed(false);
    }

    remove(key: object) {
        if (this.entries.delete(key)) this.changed(false);
    }

    get size() {
        return this.entries.size;
    }

    /** Joins the frames into the shared geometry, when something changed. */
    flush() {
        if (!this.dirty) return;
        this.dirty = false;
        const colorOnly = this.colorOnly;
        let count = 0;
        for (const entry of this.entries.values())
            if (entry.visible) count += entry.position.length;
        const current = this.mesh.geometry;
        const positionAttr = current.getAttribute("position") as
            | THREE.BufferAttribute
            | undefined;
        // Same size: write into the buffers the GPU already has.
        const reuse =
            positionAttr != null && positionAttr.array.length === count;
        const position = reuse
            ? (positionAttr.array as Float32Array)
            : new Float32Array(count);
        const color = reuse
            ? (current.getAttribute("color").array as Float32Array)
            : new Float32Array(count);
        let offset = 0;
        for (const entry of this.entries.values()) {
            if (!entry.visible) continue;
            if (!colorOnly) position.set(entry.position, offset);
            color.set(entry.color, offset);
            offset += entry.position.length;
        }
        if (reuse) {
            current.getAttribute("color").needsUpdate = true;
            if (!colorOnly) {
                positionAttr.needsUpdate = true;
                current.computeVertexNormals();
                current.computeBoundingSphere();
            }
            this.mesh.visible = count > 0;
            return;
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
