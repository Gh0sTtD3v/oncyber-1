/**
 * Draws a groom as strands of hair: each strand a ribbon turned to the
 * camera, made on the graphics card from the strand's places, which are
 * kept in one float texture. One small ribbon is the whole mesh; every
 * strand is an instance of it, so a head of hair is one draw however many
 * strands it has.
 *
 * - Thin strands. A strand is drawn at least `minPixels` wide, so it never
 *   breaks up into dots; where it should be thinner than that (towards its
 *   tip) it is drawn that wide or not at all, each strand by a draw of its
 *   own, so the hair covers as much as thinner strands would and stays
 *   opaque: nothing to sort, and alike on WebGPU and WebGL 2.
 * - Fewer strands further off. The strands are in no order of place, so
 *   the first `k` are an even thinning of the whole: far off, fewer are
 *   drawn and each is drawn wider, so the hair covers the head as before.
 *   Strands are also drawn with fewer places along them once a stretch
 *   between two places is only a few pixels long.
 * - Light. A hair's light runs along it (Kajiya–Kay: a soft sheen and a
 *   tinted one beside it, shifted towards the root) and is softened by
 *   how deep in the hair the place is (worked out once: see
 *   `occlusion`) and by which way the head of hair faces the light there,
 *   so it reads as a soft volume.
 */
import * as THREE from "three/webgpu";
import {
    Fn,
    attribute,
    cameraPosition,
    cameraViewMatrix,
    cross,
    dot,
    float,
    hash,
    instanceIndex,
    int,
    ivec2,
    length,
    max,
    mix,
    modelViewMatrix,
    modelWorldMatrix,
    modelWorldMatrixInverse,
    normalize,
    positionView,
    pow,
    saturate,
    smoothstep,
    sqrt,
    textureLoad,
    uniform,
    varying,
    vec3,
    vec4,
} from "three/tsl";
import type { Groom, V3 } from "./groom";

export interface StrandLook {
    /** Colour at the root and at the tip. */
    root: string;
    tip: string;
    /** How wide a strand is drawn when all of them are, in metres. */
    width: number;
    /** How much wider it is at its root, to hide the scalp. */
    rootWidth: number;
    /** How much narrower its tip is than its root (0 to 1). */
    tipWidth: number;
    /** The narrowest a strand is drawn, in pixels. */
    minPixels: number;
    /** How strong the sheen is. */
    sheen: number;
}

export const STRAND_LOOK: StrandLook = {
    root: "#1d1418",
    tip: "#3a2a2c",
    width: 0.00055,
    rootWidth: 1.8,
    tipWidth: 0.35,
    minPixels: 1,
    sheen: 0.45,
};

/** Where light comes from, in the world, as the tools light figures. */
export interface StrandLight {
    direction: V3;
    colour: string;
    ambient: string;
}

export const STRAND_LIGHT: StrandLight = {
    direction: [0.55, 0.65, 0.52],
    colour: "#ffffff",
    ambient: "#8a8590",
};

/** How far apart along a strand its drawn places are, nearest first. */
const STRIDES = [1, 3, 5];

/** Texels across the texture of places. */
const TEXTURE_WIDTH = 2048;

export interface StrandHair {
    mesh: THREE.Mesh;
    /**
     * Draw as much as a camera, looking at a picture `height` pixels
     * high, can show of the hair. Says what is then drawn.
     */
    setView(
        camera: THREE.PerspectiveCamera,
        height: number
    ): { strands: number; points: number; triangles: number };
    /** Draw every strand with every place, whatever the view. */
    setWhole(): { strands: number; points: number; triangles: number };
    look: {
        root: THREE.Color;
        tip: THREE.Color;
    };
    dispose(): void;
}

/**
 * Strand hair from a groom whose places are in the space the mesh is
 * drawn in. `centre` is the middle of the head in that space (which way
 * the hair faces is taken from it).
 */
export function createStrandHair(
    groom: Groom,
    centre: V3,
    look: Partial<StrandLook> = {},
    light: Partial<StrandLight> = {}
): StrandHair {
    const L = { ...STRAND_LOOK, ...look };
    const lit = { ...STRAND_LIGHT, ...light };
    const P = groom.points;
    const N = groom.count;
    // The places, and how much light reaches each, in one texture.
    const total = N * P;
    const rows = Math.ceil(total / TEXTURE_WIDTH);
    const data = new Float32Array(TEXTURE_WIDTH * rows * 4);
    for (let i = 0; i < total; i++) {
        data[i * 4] = groom.position[i * 3];
        data[i * 4 + 1] = groom.position[i * 3 + 1];
        data[i * 4 + 2] = groom.position[i * 3 + 2];
        data[i * 4 + 3] = groom.light ? groom.light[i] : 1;
    }
    const places = new THREE.DataTexture(
        data,
        TEXTURE_WIDTH,
        rows,
        THREE.RGBAFormat,
        THREE.FloatType
    );
    places.needsUpdate = true;

    // One ribbon per stride: two vertices at each drawn place.
    const ribbons = STRIDES.filter((s) => (P - 1) % s === 0).map((stride) => {
        const at: number[] = [];
        for (let k = 0; k < P; k += stride) at.push(k);
        const point = new Float32Array(at.length * 2);
        const before = new Float32Array(at.length * 2);
        const after = new Float32Array(at.length * 2);
        const side = new Float32Array(at.length * 2);
        at.forEach((k, j) => {
            for (let s = 0; s < 2; s++) {
                point[j * 2 + s] = k;
                before[j * 2 + s] = at[Math.max(0, j - 1)];
                after[j * 2 + s] = at[Math.min(at.length - 1, j + 1)];
                side[j * 2 + s] = s ? 1 : -1;
            }
        });
        const index: number[] = [];
        for (let j = 0; j + 1 < at.length; j++) {
            const a = j * 2;
            index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
        const geometry = new THREE.InstancedBufferGeometry();
        // Three wants a position; the real one is made in the shader.
        geometry.setAttribute(
            "position",
            new THREE.BufferAttribute(new Float32Array(at.length * 6), 3)
        );
        geometry.setAttribute(
            "strandPoint",
            new THREE.BufferAttribute(point, 1)
        );
        geometry.setAttribute(
            "strandBefore",
            new THREE.BufferAttribute(before, 1)
        );
        geometry.setAttribute(
            "strandAfter",
            new THREE.BufferAttribute(after, 1)
        );
        geometry.setAttribute("strandSide", new THREE.BufferAttribute(side, 1));
        geometry.setIndex(index);
        geometry.instanceCount = N;
        geometry.boundingSphere = new THREE.Sphere(
            new THREE.Vector3(...centre),
            1
        );
        return { stride, geometry, segments: at.length - 1 };
    });

    const widthScale = uniform(1);
    const pixelAngle = uniform(0.001);
    const rootColour = uniform(new THREE.Color(L.root));
    const tipColour = uniform(new THREE.Color(L.tip));
    const lightDir = uniform(new THREE.Vector3(...lit.direction).normalize());
    const lightColour = uniform(new THREE.Color(lit.colour));
    const ambient = uniform(new THREE.Color(lit.ambient));
    const middle = uniform(new THREE.Vector3(...centre));

    const point = attribute("strandPoint", "float");
    const first = int(instanceIndex).mul(P);
    const fetch = (k: ReturnType<typeof int>) => {
        const i = first.add(k);
        return textureLoad(
            places,
            ivec2(i.mod(TEXTURE_WIDTH), i.div(TEXTURE_WIDTH))
        );
    };
    const here = fetch(int(point));
    const before = fetch(int(attribute("strandBefore", "float")));
    const after = fetch(int(attribute("strandAfter", "float")));
    const tangent = normalize(after.xyz.sub(before.xyz));
    const along = point.div(P - 1);
    const camera = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;
    const toCamera = camera.sub(here.xyz);
    // How big the mesh's space is in the world's (the head bone may be
    // scaled).
    const scale = length(modelWorldMatrix.element(int(0)).xyz);
    const pixel = length(toCamera).mul(scale).mul(pixelAngle);
    const wanted = float(L.width)
        .mul(widthScale)
        .mul(mix(float(1), float(L.tipWidth), pow(along, 1.5)))
        // Thicker at the root, where the hair has to hide the scalp.
        .mul(mix(float(L.rootWidth), float(1), smoothstep(0, 0.25, along)));
    const drawn = max(wanted, pixel.mul(L.minPixels));
    const coverage = varying(saturate(wanted.div(drawn)));
    const across = normalize(cross(tangent, toCamera));

    const material = new THREE.MeshBasicNodeMaterial();
    material.name = "StrandHair";
    material.side = THREE.DoubleSide;
    material.positionNode = Fn(() =>
        here.xyz.add(
            across.mul(
                attribute("strandSide", "float").mul(drawn.div(scale).mul(0.5))
            )
        )
    )();
    // Along the hair, which way the hair faces, how deep, and which strand.
    const tangentView = varying(
        normalize(modelViewMatrix.mul(vec4(tangent, 0)).xyz)
    );
    const facingView = varying(
        normalize(modelViewMatrix.mul(vec4(here.xyz.sub(middle), 0)).xyz)
    );
    const depthLight = varying(here.w);
    const t = varying(along);
    const strand = varying(hash(float(instanceIndex)));
    const strandCut = varying(hash(float(instanceIndex).add(0.5)).mul(0.98));
    material.colorNode = Fn(() => {
        const T = normalize(tangentView);
        const N = normalize(facingView);
        const Ld = normalize(cameraViewMatrix.mul(vec4(lightDir, 0)).xyz);
        const V = normalize(positionView.negate());
        // Across the hair, as a ribbon is lit, and as the volume faces.
        const tl = dot(T, Ld);
        const across = sqrt(saturate(float(1).sub(tl.mul(tl))));
        const volume = pow(saturate(dot(N, Ld).mul(0.5).add(0.5)), 1.5);
        const diffuse = mix(across.mul(0.6).add(0.2), volume, 0.65);
        // Two sheens: a white one and, shifted towards the root, a tinted
        // one; only where the volume faces the light.
        const H = normalize(Ld.add(V));
        const sheenOf = (shift: number, power: number) => {
            const Ts = normalize(T.add(N.mul(shift)));
            const th = dot(Ts, H);
            return pow(sqrt(saturate(float(1).sub(th.mul(th)))), power);
        };
        const facing = smoothstep(-0.1, 0.4, dot(N, Ld));
        const base = mix(rootColour, tipColour, pow(t, 0.7)).mul(
            strand.mul(0.3).add(0.85)
        );
        const sheen = sheenOf(-0.08, 140)
            .mul(0.6)
            .add(sheenOf(0.12, 28).mul(0.5).mul(base.mul(2.5)))
            .mul(facing)
            .mul(L.sheen);
        const deep = mix(float(0.3), float(1), depthLight);
        const nearRoot = mix(float(0.6), float(1), smoothstep(0, 0.2, t));
        const shade = deep.mul(nearRoot);
        return vec3(
            base
                .mul(ambient.add(lightColour.mul(diffuse)))
                .add(lightColour.mul(sheen))
                .mul(shade)
        );
    })();
    // Where a strand would be thinner than it is drawn, it is drawn there
    // or not at all, by a draw of its own: on average the hair covers what
    // thinner strands would, and stays opaque, so needs no sorting.
    material.opacityNode = coverage;
    material.alphaTestNode = strandCut;

    const mesh = new THREE.Mesh(ribbons[0].geometry, material);
    mesh.name = "StrandHair";
    mesh.frustumCulled = false;

    const report = (count: number, ribbon: (typeof ribbons)[number]) => ({
        strands: count,
        points: ribbon.segments + 1,
        triangles: count * ribbon.segments * 2,
    });
    const centreWorld = new THREE.Vector3();
    const use = (count: number, ribbon: (typeof ribbons)[number]) => {
        ribbon.geometry.instanceCount = count;
        mesh.geometry = ribbon.geometry;
        widthScale.value = N / count;
        return report(count, ribbon);
    };
    // How long a stretch between places is, on average, in the mesh.
    let segment = 0;
    for (let s = 0; s < Math.min(N, 500); s++)
        for (let k = 1; k < P; k++) {
            const a = (s * P + k) * 3;
            const p = groom.position;
            segment += Math.hypot(
                p[a] - p[a - 3],
                p[a + 1] - p[a - 2],
                p[a + 2] - p[a - 1]
            );
        }
    segment /= Math.min(N, 500) * (P - 1);

    return {
        mesh,
        look: { root: rootColour.value, tip: tipColour.value },
        setView(camera, height) {
            const angle =
                (2 * Math.tan((camera.fov * Math.PI) / 360)) /
                (height * camera.zoom);
            pixelAngle.value = angle;
            mesh.updateWorldMatrix(true, false);
            centreWorld.set(...centre).applyMatrix4(mesh.matrixWorld);
            const scale = new THREE.Vector3()
                .setFromMatrixColumn(mesh.matrixWorld, 0)
                .length();
            const pixel =
                centreWorld.distanceTo(
                    camera.getWorldPosition(new THREE.Vector3())
                ) * angle;
            // As many strands as can each be at least the narrowest
            // drawn, together covering what all of them would.
            const thin = Math.max(1, (pixel * L.minPixels) / L.width);
            const count = Math.max(
                Math.min(N, 200),
                Math.min(N, Math.ceil(N / thin))
            );
            // Places along a strand a few pixels apart at most.
            const segmentPixels = (segment * scale) / pixel;
            let ribbon = ribbons[0];
            for (const r of ribbons)
                if (segmentPixels * r.stride <= 4) ribbon = r;
            return use(count, ribbon);
        },
        setWhole() {
            pixelAngle.value = 0;
            return use(N, ribbons[0]);
        },
        dispose() {
            places.dispose();
            material.dispose();
            for (const r of ribbons) r.geometry.dispose();
        },
    };
}
