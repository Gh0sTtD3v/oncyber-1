import type * as Three from "three";
import { ornateFrameSurfaces } from "@components/_3DExhibit-v2/three/factory/border/ornateFrame";

type FlashFrameOptions = { maxSize?: number };

export type FlashFrameLayout = {
    width: number;
    height: number;
    openingWidth: number;
    openingHeight: number;
    artworkWidth: number;
    artworkHeight: number;
    aspectRatio: number;
    border: number;
};

const clamp = (n: number, min: number, max: number) =>
    Math.max(min, Math.min(max, n));

/** Extreme panoramas retain their complete image inside a portable frame. */
export function flashFrameLayout(
    aspectRatio = 1,
    maxSize = 1.05
): FlashFrameLayout {
    const size = Number.isFinite(maxSize) ? clamp(maxSize, 0.2, 3) : 1.05;
    const aspect =
        Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 1;
    const openingAspect = clamp(aspect, 0.55, 1.8);
    const longSide = size * 0.73;
    const openingWidth =
        openingAspect >= 1 ? longSide : longSide * openingAspect;
    const openingHeight =
        openingAspect >= 1 ? longSide / openingAspect : longSide;
    const border = size * 0.135;
    const availableWidth = openingWidth * 0.994;
    const availableHeight = openingHeight * 0.994;
    const artworkWidth = Math.min(availableWidth, availableHeight * aspect);
    return {
        width: openingWidth + border * 2,
        height: openingHeight + border * 2,
        openingWidth,
        openingHeight,
        artworkWidth,
        artworkHeight: artworkWidth / aspect,
        aspectRatio: aspect,
        border,
    };
}

function imageAspect(texture?: Three.Texture | null) {
    const image = texture?.image as {
        naturalWidth?: number;
        naturalHeight?: number;
        videoWidth?: number;
        videoHeight?: number;
        width?: number;
        height?: number;
    };
    const width = image?.naturalWidth || image?.videoWidth || image?.width;
    const height = image?.naturalHeight || image?.videoHeight || image?.height;
    return width > 0 && height > 0 ? width / height : 1;
}

/** Borrowed artwork textures remain the caller's property. Geometry is centered
 * in XY, faces +Z, and has a solid back. The outer group belongs to the scene;
 * presentation changes only its inner visual, never the caller's transform. */
export function createFlashFrame(
    THREE: typeof Three,
    { maxSize = 1.05 }: FlashFrameOptions = {}
) {
    const group = new THREE.Group();
    group.name = "lobby-flash-frame";
    const visual = new THREE.Group();
    visual.name = "flash-frame-visual";
    group.add(visual);
    const materials = [
        new THREE.MeshStandardMaterial({
            name: "flash-antique-gold",
            color: 0xb8832e,
            metalness: 0.65,
            roughness: 0.42,
            flatShading: true,
        }),
        new THREE.MeshStandardMaterial({
            name: "flash-gold-highlights",
            color: 0xe8bc64,
            metalness: 0.62,
            roughness: 0.32,
            flatShading: true,
        }),
        new THREE.MeshStandardMaterial({
            name: "flash-aged-gold",
            color: 0x65401c,
            metalness: 0.5,
            roughness: 0.48,
            flatShading: true,
        }),
        new THREE.MeshStandardMaterial({
            name: "flash-dark-backing",
            color: 0x211b14,
            metalness: 0.05,
            roughness: 0.92,
            flatShading: true,
        }),
    ];
    const batches = materials.map((material) => {
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
        mesh.name = material.name;
        mesh.castShadow = mesh.receiveShadow = true;
        visual.add(mesh);
        return mesh;
    });
    const artworkMaterial = new THREE.MeshBasicMaterial({
        name: "flash-artwork",
        color: 0xffffff,
        transparent: true,
        toneMapped: false,
        side: THREE.FrontSide,
    });
    const artwork = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        artworkMaterial
    );
    artwork.name = "flash-artwork";
    artwork.visible = false;
    visual.add(artwork);
    // A brief gold ring bursts outward as the frame pops in (and out).
    const burstMaterial = new THREE.MeshBasicMaterial({
        name: "flash-burst",
        color: 0xffd889,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
    });
    const burst = new THREE.Mesh(
        new THREE.RingGeometry(0.47, 0.5, 48),
        burstMaterial
    );
    burst.name = "flash-burst";
    burst.visible = false;
    burst.renderOrder = 2;
    group.add(burst);
    let disposed = false;
    let layout = flashFrameLayout(1, maxSize);
    let triangleCount = 0;

    function build(next: FlashFrameLayout) {
        const surfaces = ornateFrameSurfaces({
            width: next.width,
            height: next.height,
            openingWidth: next.openingWidth,
            openingHeight: next.openingHeight,
            band: next.border,
        });
        const unit = Math.max(next.width, next.height);
        triangleCount = 2;
        for (let i = 0; i < batches.length; i++) {
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute(
                "position",
                new THREE.Float32BufferAttribute(surfaces[i], 3)
            );
            geometry.computeVertexNormals();
            geometry.computeBoundingBox();
            geometry.computeBoundingSphere();
            triangleCount += surfaces[i].length / 9;
            batches[i].geometry.dispose();
            batches[i].geometry = geometry;
        }
        artwork.position.z = -unit * 0.0115;
        artwork.scale.set(next.artworkWidth, next.artworkHeight, 1);
        layout = next;
    }

    build(layout);
    return {
        group,
        setArtwork(texture: Three.Texture | null, aspectRatio?: number) {
            if (disposed) return;
            const next = flashFrameLayout(
                aspectRatio ?? imageAspect(texture),
                maxSize
            );
            if (
                next.openingWidth !== layout.openingWidth ||
                next.openingHeight !== layout.openingHeight
            )
                build(next);
            else {
                artwork.scale.set(next.artworkWidth, next.artworkHeight, 1);
                layout = next;
            }
            if (artworkMaterial.map !== texture) {
                artworkMaterial.map = texture;
                artworkMaterial.needsUpdate = true;
            }
            artwork.visible = !!texture;
        },
        /** 0 hidden … 1 settled. The frame pops from a point with an
         * overshoot and a quarter spin, as if it appeared by magic. */
        setPresentation(progress: number) {
            if (disposed) return;
            const p = Number.isFinite(progress) ? clamp(progress, 0, 1) : 0;
            const settle = 1 - (1 - p) ** 3;
            // easeOutBack: passes ~12% past full size, then settles.
            const back = 1 + 2.4 * (p - 1) ** 3 + 1.4 * (p - 1) ** 2;
            const opacity = clamp(p / 0.3, 0, 1);
            visual.visible = p > 0;
            visual.scale.setScalar(p === 1 ? 1 : Math.max(0.001, back));
            visual.rotation.set(0, (1 - settle) * -1.3, (1 - settle) * 0.22);
            for (const material of [...materials, artworkMaterial]) {
                material.opacity = opacity;
                material.transparent =
                    material === artworkMaterial || opacity < 1;
                material.depthWrite = opacity === 1;
            }
            const ring = Math.sin(Math.PI * clamp(p / 0.85, 0, 1));
            burst.visible = ring > 0.01;
            burstMaterial.opacity = ring * 0.85;
            const size = Math.max(layout.width, layout.height);
            burst.scale.setScalar(size * (0.35 + p * 1.25));
        },
        get layout(): Readonly<FlashFrameLayout> {
            return { ...layout };
        },
        get stats() {
            return {
                triangles: triangleCount,
                meshes: batches.length + 1,
                drawCalls:
                    batches.length +
                    Number(artwork.visible) +
                    Number(burst.visible),
            };
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            group.removeFromParent();
            for (const mesh of [...batches, artwork, burst])
                mesh.geometry.dispose();
            artworkMaterial.map = null;
            for (const material of [
                ...materials,
                artworkMaterial,
                burstMaterial,
            ])
                material.dispose();
            visual.clear();
            group.clear();
        },
    };
}
