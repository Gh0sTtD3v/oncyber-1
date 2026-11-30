// The hall in three.js: room.js's quads as a few merged meshes lit by the
// baked lightmap (src/assets/lightmap.png, scripts/bake.mjs), a polished floor
// that reflects the room and the people in it, and the glowing ceiling.
// tokens-ok-file: paint for the 3D hall.
import * as THREE from "three";
import { Reflector } from "three/addons/objects/Reflector.js";
import { ATLAS, PAINT, hallQuads } from "./room.js";
import lightmapUrl from "./assets/lightmap.png?url";

/** The bake wrote E/π over this (scripts/bake.mjs). */
const SCALE = 2;
/** How much of the floor is the room seen in it. */
const SHINE = 0.28;

/** Merge quads into one geometry with positions, normals and lightmap uvs. */
function geometryOf(quads) {
    const positions = [],
        normals = [],
        uvs = [];
    for (const q of quads) {
        const corner = (s, t) => [
            q.o[0] + q.u[0] * s + q.v[0] * t,
            q.o[1] + q.u[1] * s + q.v[1] * t,
            q.o[2] + q.u[2] * s + q.v[2] * t,
        ];
        const uv = (s, t) =>
            q.rect
                ? [
                      (q.rect[0] + s * q.rect[2]) / ATLAS,
                      1 - (q.rect[1] + t * q.rect[3]) / ATLAS,
                  ]
                : [0, 0];
        for (const [s, t] of [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
            [1, 1],
            [0, 1],
        ]) {
            positions.push(...corner(s, t));
            normals.push(...q.n);
            uvs.push(...uv(s, t));
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(positions, 3)
    );
    geometry.setAttribute(
        "normal",
        new THREE.Float32BufferAttribute(normals, 3)
    );
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setAttribute("uv1", new THREE.Float32BufferAttribute(uvs, 2));
    return geometry;
}

export async function createHall({ width, height, quality = 1 }) {
    const group = new THREE.Group();
    group.name = "hall";
    const owned = [];
    const keep = (thing) => (owned.push(thing), thing);

    const lightmap = keep(
        await new THREE.TextureLoader().loadAsync(lightmapUrl)
    );
    lightmap.colorSpace = THREE.SRGBColorSpace;
    lightmap.channel = 1;
    lightmap.flipY = true;
    lightmap.generateMipmaps = true;
    lightmap.anisotropy = 4;

    const quads = hallQuads().filter((q) => !q.screen);
    const byPaint = new Map();
    for (const q of quads) {
        if (!byPaint.has(q.paint)) byPaint.set(q.paint, []);
        byPaint.get(q.paint).push(q);
    }
    for (const [key, list] of byPaint) {
        const paint = Object.values(PAINT).find((p) => p.key === key);
        const geometry = keep(geometryOf(list));
        let material;
        if (paint.emit) {
            // The ceiling's panels: a little brighter than white, for the glow.
            material = new THREE.MeshBasicMaterial({
                color: new THREE.Color(1.3, 1.3, 1.28),
                toneMapped: false,
            });
        } else {
            material = new THREE.MeshBasicMaterial({
                color: paint.color,
                lightMap: lightmap,
                lightMapIntensity: Math.PI * SCALE,
            });
            if (key === "floor") {
                // Over the reflection: the floor lets a little of it through.
                material.transparent = true;
                material.opacity = 1 - SHINE;
                material.depthWrite = false;
            }
        }
        keep(material);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = key;
        mesh.matrixAutoUpdate = false;
        if (key === "floor") {
            mesh.position.y = 0.002;
            mesh.updateMatrix();
            mesh.renderOrder = -1;
        }
        group.add(mesh);
    }

    // The reflection under the floor: the room drawn again, mirrored.
    const floor = quads[0];
    const mirror = new Reflector(
        keep(new THREE.PlaneGeometry(floor.w, floor.h)),
        {
            textureWidth: Math.round(width * 0.5 * quality),
            textureHeight: Math.round(height * 0.5 * quality),
            clipBias: 0.003,
            color: 0x9a9a9a,
            multisample: 0,
        }
    );
    mirror.rotation.x = -Math.PI / 2;
    mirror.name = "reflection";
    mirror.renderOrder = -2;
    group.add(mirror);

    // People and the sculptures are lit; the hall is baked.
    const sky = new THREE.HemisphereLight(0xffffff, 0xb8b8bc, 1.9);
    const key = new THREE.DirectionalLight(0xffffff, 1.3);
    key.position.set(4, 10, 6);
    group.add(sky, key);

    return {
        group,
        mirror,
        resize(w, h) {
            mirror
                .getRenderTarget()
                .setSize(
                    Math.max(2, Math.round(w * 0.5 * quality)),
                    Math.max(2, Math.round(h * 0.5 * quality))
                );
        },
        dispose() {
            mirror.getRenderTarget().dispose();
            mirror.material.dispose();
            owned.forEach((thing) => thing.dispose());
        },
    };
}
