/**
 * The passes that rebuild a room file. Each one keeps the picture and the
 * room's behaviour (placeholders, portals, colliders, animations) and is
 * reported, so a world's recipe can be read as a list of what changed.
 */
import {
    Accessor,
    Document,
    Material,
    Mesh,
    Node,
    NodeIO,
    Primitive,
    Texture,
    type mat4,
    type vec3,
} from "@gltf-transform/core";
import {
    ALL_EXTENSIONS,
    KHRDracoMeshCompression,
    KHRTextureBasisu,
} from "@gltf-transform/extensions";
import { dedup, prune } from "@gltf-transform/functions";
import draco3d from "draco3dgltf";
import {
    channelDifference,
    channelStats,
    readPixels,
    srgbToLinear,
    stripProfile,
} from "./images.ts";
import { encodeKtx2 } from "./ktx2.ts";

export type Recipe = {
    /** Root groups whose still meshes are merged by material. */
    mergeGroups: string[];
    /**
     * Merged meshes cover at most one cube of this size, so they still drop
     * out of view and keep millimetre positions. Null: one mesh per material.
     */
    mergeCell: number | null;
    /** Node names never merged or renamed. */
    keep: RegExp[];
    /** Colour textures at least this wide or tall become KTX2. */
    ktx2MinSize: number;
    ktx2Quality: number;
    /** A texture whose channels all vary less than this (0 to 255) is one colour. */
    flatDeviation: number;
    /** Roughness is read from the colour when they differ less than this on average. */
    roughnessTolerance: number;
    positionBits: number;
    /** World-specific edits to the source, before the generic passes. */
    prepare?: (document: Document, report: Report) => void | Promise<void>;
};

export type Report = {
    notes: string[];
    before: Summary;
    after: Summary;
    checks: { name: string; ok: boolean; detail: string }[];
    textures: { name: string; change: string; before: number; after: number }[];
};

export type Summary = {
    fileBytes: number;
    imageBytes: number;
    geometryBytes: number;
    nodes: number;
    meshNodes: number;
    drawsVisible: number;
    trianglesVisible: number;
    materials: number;
    textures: number;
    animations: number;
};

export async function createIO() {
    return new NodeIO()
        .registerExtensions(ALL_EXTENSIONS)
        .registerDependencies({
            "draco3d.decoder": await draco3d.createDecoderModule(),
            "draco3d.encoder": await draco3d.createEncoderModule(),
        });
}

const INSTANCING = "EXT_mesh_gpu_instancing";

function rootGroups(document: Document) {
    const groups = new Map<string, Node>();
    for (const scene of document.getRoot().listScenes()) {
        for (const node of scene.listChildren()) {
            groups.set(node.getName().toLowerCase(), node);
        }
    }
    return groups;
}

function animatedNodes(document: Document) {
    const animated = new Set<Node>();
    for (const animation of document.getRoot().listAnimations()) {
        for (const channel of animation.listChannels()) {
            const node = channel.getTargetNode();
            if (node) animated.add(node);
        }
    }
    return animated;
}

function instanceCount(node: Node) {
    const batch: any = node.getExtension(INSTANCING);
    if (!batch) return 1;
    const first = batch.listAttributes()[0];
    return first ? first.getCount() : 1;
}

function primitiveTriangles(primitive: Primitive) {
    const indices = primitive.getIndices();
    const count = indices
        ? indices.getCount()
        : primitive.getAttribute("POSITION")!.getCount();
    return Math.floor(count / 3);
}

/** What the engine draws: display and collision, not the hidden groups. */
function summarize(document: Document, fileBytes: number): Summary {
    const root = document.getRoot();
    const groups = rootGroups(document);
    let drawsVisible = 0;
    let trianglesVisible = 0;
    for (const name of ["display", "collision", "floor", "grass"]) {
        groups.get(name)?.traverse((node) => {
            const mesh = node.getMesh();
            if (!mesh) return;
            const instances = instanceCount(node);
            for (const primitive of mesh.listPrimitives()) {
                drawsVisible += 1;
                trianglesVisible += primitiveTriangles(primitive) * instances;
            }
        });
    }
    let imageBytes = 0;
    for (const texture of root.listTextures()) {
        imageBytes += texture.getImage()?.byteLength || 0;
    }
    let geometryBytes = 0;
    const seen = new Set<Accessor>();
    for (const mesh of root.listMeshes()) {
        for (const primitive of mesh.listPrimitives()) {
            const accessors = [
                primitive.getIndices(),
                ...primitive.listAttributes(),
            ];
            for (const accessor of accessors) {
                if (!accessor || seen.has(accessor)) continue;
                seen.add(accessor);
                geometryBytes += accessor.getArray()?.byteLength || 0;
            }
        }
    }
    let meshNodes = 0;
    for (const node of root.listNodes()) if (node.getMesh()) meshNodes += 1;
    return {
        fileBytes,
        imageBytes,
        geometryBytes,
        nodes: root.listNodes().length,
        meshNodes,
        drawsVisible,
        trianglesVisible,
        materials: root.listMaterials().length,
        textures: root.listTextures().length,
        animations: root.listAnimations().length,
    };
}

// ---------------------------------------------------------------------------
// What must not change: taken before and after, then compared.

type Fingerprint = {
    placeholders: string[];
    portals: string[];
    animations: string[];
    colliders: Record<string, { triangles: number; min: vec3; max: vec3 }>;
    visibleTriangles: number;
};

function transformPoint(m: mat4, p: number[]): vec3 {
    return [
        m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
        m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
        m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
    ];
}

function worldBounds(node: Node) {
    const min: vec3 = [Infinity, Infinity, Infinity];
    const max: vec3 = [-Infinity, -Infinity, -Infinity];
    const matrix = node.getWorldMatrix();
    const point = [0, 0, 0];
    for (const primitive of node.getMesh()?.listPrimitives() || []) {
        const position = primitive.getAttribute("POSITION")!;
        for (let i = 0; i < position.getCount(); i++) {
            position.getElement(i, point);
            const world = transformPoint(matrix, point);
            for (let k = 0; k < 3; k++) {
                if (world[k] < min[k]) min[k] = world[k];
                if (world[k] > max[k]) max[k] = world[k];
            }
        }
    }
    return { min, max };
}

const round = (values: number[], digits = 2) =>
    values.map((value) => value.toFixed(digits)).join(",");

function fingerprint(document: Document): Fingerprint {
    const groups = rootGroups(document);
    const describe = (node: Node) => {
        const { min, max } = worldBounds(node);
        const vertices = (node.getMesh()?.listPrimitives() || []).reduce(
            (sum, primitive) =>
                sum + primitive.getAttribute("POSITION")!.getCount(),
            0
        );
        return `${node.getName()} v${vertices} ${round(min)} ${round(max)}`;
    };
    const list = (name: string) =>
        (groups.get(name)?.listChildren() || [])
            .filter((node) => node.getMesh())
            .map(describe);
    const colliders: Fingerprint["colliders"] = {};
    for (const name of [
        "collision",
        "collision_invisible",
        "floor",
        "floor_invisible",
    ]) {
        const group = groups.get(name);
        if (!group) continue;
        let triangles = 0;
        const min: vec3 = [Infinity, Infinity, Infinity];
        const max: vec3 = [-Infinity, -Infinity, -Infinity];
        group.traverse((node) => {
            const mesh = node.getMesh();
            if (!mesh) return;
            for (const primitive of mesh.listPrimitives()) {
                triangles +=
                    primitiveTriangles(primitive) * instanceCount(node);
            }
            const bounds = worldBounds(node);
            for (let k = 0; k < 3; k++) {
                min[k] = Math.min(min[k], bounds.min[k]);
                max[k] = Math.max(max[k], bounds.max[k]);
            }
        });
        colliders[name] = { triangles, min, max };
    }
    let visibleTriangles = 0;
    for (const name of ["display", "collision"]) {
        groups.get(name)?.traverse((node) => {
            for (const primitive of node.getMesh()?.listPrimitives() || []) {
                visibleTriangles +=
                    primitiveTriangles(primitive) * instanceCount(node);
            }
        });
    }
    return {
        placeholders: list("placeholder"),
        portals: list("portal"),
        animations: document
            .getRoot()
            .listAnimations()
            .map(
                (animation) =>
                    `${animation.getName()}:${animation
                        .listChannels()
                        .map(
                            (channel) =>
                                `${channel
                                    .getTargetNode()
                                    ?.getName()}.${channel.getTargetPath()}`
                        )
                        .join("+")}`
            ),
        colliders,
        visibleTriangles,
    };
}

function compare(before: Fingerprint, after: Fingerprint): Report["checks"] {
    const same = (a: string[], b: string[]) =>
        a.length === b.length && a.every((value, i) => value === b[i]);
    const checks: Report["checks"] = [
        {
            name: "placeholders: count, order, size and place",
            ok: same(before.placeholders, after.placeholders),
            detail: `${before.placeholders.length} before, ${after.placeholders.length} after`,
        },
        {
            name: "portals: count, order, size and place",
            ok: same(before.portals, after.portals),
            detail: `${before.portals.length} before, ${after.portals.length} after`,
        },
        {
            name: "animations: clips and what they move",
            ok: same(before.animations, after.animations),
            detail: `${before.animations.length} before, ${after.animations.length} after`,
        },
        {
            name: "triangles drawn",
            ok: before.visibleTriangles === after.visibleTriangles,
            detail: `${before.visibleTriangles} before, ${after.visibleTriangles} after`,
        },
    ];
    for (const [name, was] of Object.entries(before.colliders)) {
        const now = after.colliders[name];
        const moved = now
            ? Math.max(
                  ...was.min.map((value, k) => Math.abs(value - now.min[k])),
                  ...was.max.map((value, k) => Math.abs(value - now.max[k]))
              )
            : Infinity;
        checks.push({
            name: `${name}: triangles and bounds`,
            ok: !!now && now.triangles === was.triangles && moved < 0.01,
            detail: `${was.triangles} triangles before, ${
                now?.triangles
            } after; bounds moved ${moved.toFixed(4)}`,
        });
    }
    return checks;
}

// ---------------------------------------------------------------------------
// Materials

const pixelCache = new Map<Texture, Awaited<ReturnType<typeof readPixels>>>();
async function pixels(texture: Texture) {
    let cached = pixelCache.get(texture);
    if (!cached) {
        cached = await readPixels(texture.getImage()!);
        pixelCache.set(texture, cached);
    }
    return cached;
}

const hasTransform = (info: any) =>
    !!info?.getExtension?.("KHR_texture_transform");

/**
 * Roughness maps that only repeat the colour's red channel, and textures
 * that are one colour, are dropped: the first is marked for the world's mod
 * to read from the colour, the second becomes the material's own colour.
 */
async function simplifyMaterials(
    document: Document,
    recipe: Recipe,
    report: Report
) {
    let derived = 0;
    let flat = 0;
    for (const material of document.getRoot().listMaterials()) {
        const base = material.getBaseColorTexture();
        const rough = material.getMetallicRoughnessTexture();
        const baseStats = base ? channelStats(await pixels(base)) : null;
        const isFlat = (stats: { deviation: number[] }, channels: number[]) =>
            channels.every((c) => stats.deviation[c] <= recipe.flatDeviation);

        if (rough) {
            const roughPixels = await pixels(rough);
            const roughStats = channelStats(roughPixels);
            const metalConstant = roughStats.max[2] - roughStats.min[2] <= 2;
            const sameUv =
                material.getMetallicRoughnessTextureInfo()?.getTexCoord() ===
                    material.getBaseColorTextureInfo()?.getTexCoord() &&
                !hasTransform(material.getMetallicRoughnessTextureInfo()) &&
                !hasTransform(material.getBaseColorTextureInfo());
            let fromColour = false;
            if (base && metalConstant && sameUv) {
                const basePixels = await pixels(base);
                fromColour =
                    basePixels.width === roughPixels.width &&
                    basePixels.height === roughPixels.height &&
                    channelDifference(roughPixels, 1, basePixels, 0) <=
                        recipe.roughnessTolerance;
            }
            const roughFlat = isFlat(roughStats, [1, 2]);
            if (fromColour || roughFlat) {
                const factor = material.getRoughnessFactor();
                material.setMetallicRoughnessTexture(null);
                material.setRoughnessFactor(
                    (factor * roughStats.mean[1]) / 255
                );
                material.setMetallicFactor(
                    (material.getMetallicFactor() * roughStats.mean[2]) / 255
                );
                if (fromColour && !isFlat(baseStats!, [0])) {
                    // The mod multiplies this by the colour's red channel.
                    material.setExtras({
                        ...material.getExtras(),
                        roughnessFromColor: factor,
                    });
                    derived += 1;
                }
            }
        }

        if (base && isFlat(baseStats!, [0, 1, 2, 3])) {
            const [r, g, b, a] = material.getBaseColorFactor();
            const mean = baseStats!.mean;
            material.setBaseColorTexture(null);
            material.setBaseColorFactor([
                r * srgbToLinear(mean[0]),
                g * srgbToLinear(mean[1]),
                b * srgbToLinear(mean[2]),
                (a * mean[3]) / 255,
            ]);
            flat += 1;
        }
        const emissive = material.getEmissiveTexture();
        if (emissive) {
            const stats = channelStats(await pixels(emissive));
            if (isFlat(stats, [0, 1, 2])) {
                const [r, g, b] = material.getEmissiveFactor();
                material.setEmissiveTexture(null);
                material.setEmissiveFactor([
                    r * srgbToLinear(stats.mean[0]),
                    g * srgbToLinear(stats.mean[1]),
                    b * srgbToLinear(stats.mean[2]),
                ]);
            }
        }
    }
    report.notes.push(
        `${derived} roughness maps were copies of the colour's red channel: dropped, the mod reads roughness from the colour`,
        `${flat} materials had a one-colour texture: now a plain colour`
    );
}

/** UV sets no texture of the primitive's material reads. */
function dropUnusedAttributes(document: Document, report: Report) {
    let dropped = 0;
    const used = (material: Material | null) => {
        const sets = new Set<number>();
        if (!material) return sets;
        const infos: any[] = [
            [
                material.getBaseColorTexture(),
                material.getBaseColorTextureInfo(),
            ],
            [material.getEmissiveTexture(), material.getEmissiveTextureInfo()],
            [material.getNormalTexture(), material.getNormalTextureInfo()],
            [
                material.getOcclusionTexture(),
                material.getOcclusionTextureInfo(),
            ],
            [
                material.getMetallicRoughnessTexture(),
                material.getMetallicRoughnessTextureInfo(),
            ],
        ];
        for (const [texture, info] of infos) {
            if (texture && info) sets.add(info.getTexCoord());
        }
        // An extension with a texture of its own: keep every set.
        for (const extension of material.listExtensions()) {
            const getters = Object.getOwnPropertyNames(
                Object.getPrototypeOf(extension)
            ).filter((name) => /^get\w*Texture$/.test(name));
            if (getters.some((name) => (extension as any)[name]())) {
                for (let i = 0; i < 8; i++) sets.add(i);
            }
        }
        return sets;
    };
    for (const mesh of document.getRoot().listMeshes()) {
        for (const primitive of mesh.listPrimitives()) {
            const sets = used(primitive.getMaterial());
            for (const semantic of primitive.listSemantics()) {
                const match = /^TEXCOORD_(\d+)$/.exec(semantic);
                if (match && !sets.has(Number(match[1]))) {
                    primitive.setAttribute(semantic, null);
                    dropped += 1;
                }
            }
        }
    }
    report.notes.push(`${dropped} UV sets no texture reads were dropped`);
}

// ---------------------------------------------------------------------------
// Merging

type Part = { node: Node; primitive: Primitive; matrix: mat4; centre: vec3 };

function determinant3(m: mat4) {
    return (
        m[0] * (m[5] * m[10] - m[6] * m[9]) -
        m[4] * (m[1] * m[10] - m[2] * m[9]) +
        m[8] * (m[1] * m[6] - m[2] * m[5])
    );
}

/** Inverse transpose of the upper 3x3, for normals. */
function normalMatrix(m: mat4) {
    const a = m[0],
        b = m[1],
        c = m[2];
    const d = m[4],
        e = m[5],
        f = m[6];
    const g = m[8],
        h = m[9],
        i = m[10];
    const det = determinant3(m) || 1;
    // Rows of the cofactor matrix over the determinant.
    return [
        (e * i - f * h) / det,
        (c * h - b * i) / det,
        (b * f - c * e) / det,
        (f * g - d * i) / det,
        (a * i - c * g) / det,
        (c * d - a * f) / det,
        (d * h - e * g) / det,
        (b * g - a * h) / det,
        (a * e - b * d) / det,
    ];
}

function mergeParts(document: Document, parts: Part[], name: string) {
    const semantics = parts[0].primitive.listSemantics();
    const total = parts.reduce(
        (sum, part) =>
            sum + part.primitive.getAttribute("POSITION")!.getCount(),
        0
    );
    const arrays = new Map<string, Float32Array>();
    const sizes = new Map<string, number>();
    for (const semantic of semantics) {
        const size = parts[0].primitive
            .getAttribute(semantic)!
            .getElementSize();
        sizes.set(semantic, size);
        arrays.set(semantic, new Float32Array(total * size));
    }
    const indices: number[] = [];
    let offset = 0;
    const element: number[] = [];
    for (const { primitive, matrix } of parts) {
        const count = primitive.getAttribute("POSITION")!.getCount();
        const normal = normalMatrix(matrix);
        for (const semantic of semantics) {
            const accessor = primitive.getAttribute(semantic)!;
            const size = sizes.get(semantic)!;
            const out = arrays.get(semantic)!;
            for (let i = 0; i < count; i++) {
                accessor.getElement(i, element);
                const at = (offset + i) * size;
                if (semantic === "POSITION") {
                    const p = transformPoint(matrix, element);
                    out[at] = p[0];
                    out[at + 1] = p[1];
                    out[at + 2] = p[2];
                } else if (semantic === "NORMAL") {
                    const x =
                        normal[0] * element[0] +
                        normal[1] * element[1] +
                        normal[2] * element[2];
                    const y =
                        normal[3] * element[0] +
                        normal[4] * element[1] +
                        normal[5] * element[2];
                    const z =
                        normal[6] * element[0] +
                        normal[7] * element[1] +
                        normal[8] * element[2];
                    const length = Math.hypot(x, y, z) || 1;
                    out[at] = x / length;
                    out[at + 1] = y / length;
                    out[at + 2] = z / length;
                } else {
                    for (let k = 0; k < size; k++) out[at + k] = element[k];
                }
            }
        }
        const source = primitive.getIndices();
        const indexCount = source ? source.getCount() : count;
        const flip = determinant3(matrix) < 0;
        for (let i = 0; i + 2 < indexCount; i += 3) {
            const a = source ? source.getScalar(i) : i;
            const b = source ? source.getScalar(i + 1) : i + 1;
            const c = source ? source.getScalar(i + 2) : i + 2;
            indices.push(
                offset + a,
                offset + (flip ? c : b),
                offset + (flip ? b : c)
            );
        }
        offset += count;
    }
    const merged = document
        .createPrimitive()
        .setMaterial(parts[0].primitive.getMaterial())
        .setIndices(
            document
                .createAccessor()
                .setType("SCALAR")
                .setArray(
                    total > 65535
                        ? new Uint32Array(indices)
                        : new Uint16Array(indices)
                )
        );
    for (const semantic of semantics) {
        const size = sizes.get(semantic)!;
        merged.setAttribute(
            semantic,
            document
                .createAccessor()
                .setType(size === 1 ? "SCALAR" : (`VEC${size}` as any))
                .setArray(arrays.get(semantic)!)
        );
    }
    return document
        .createNode(name)
        .setMesh(document.createMesh(name).addPrimitive(merged));
}

/**
 * Still meshes of a group that share a material become one mesh (per cube
 * of the recipe's cell size). Animated, instanced, nested, kept and blended
 * meshes stay as they are: blending depends on the order things are drawn.
 */
function mergeStatic(document: Document, recipe: Recipe, report: Report) {
    const groups = rootGroups(document);
    const animated = animatedNodes(document);
    for (const groupName of recipe.mergeGroups) {
        const group = groups.get(groupName);
        if (!group) continue;
        const buckets = new Map<string, Part[]>();
        const taken = new Map<Node, Set<Primitive>>();
        let merged = 0;
        for (const node of group.listChildren()) {
            const mesh = node.getMesh();
            if (!mesh) continue;
            if (node.listChildren().length) continue;
            if (animated.has(node)) continue;
            if (node.getExtension(INSTANCING)) continue;
            if (recipe.keep.some((pattern) => pattern.test(node.getName())))
                continue;
            const matrix = node.getWorldMatrix();
            for (const primitive of mesh.listPrimitives()) {
                const material = primitive.getMaterial();
                if (material?.getAlphaMode() === "BLEND") continue;
                if (primitive.getMode() !== Primitive.Mode.TRIANGLES) continue;
                if (primitive.listTargets().length) continue;
                const position = primitive.getAttribute("POSITION")!;
                const min = position.getMin([0, 0, 0]);
                const max = position.getMax([0, 0, 0]);
                const lo = transformPoint(matrix, min);
                const hi = transformPoint(matrix, max);
                const centre: vec3 = [
                    (lo[0] + hi[0]) / 2,
                    (lo[1] + hi[1]) / 2,
                    (lo[2] + hi[2]) / 2,
                ];
                let cell = "";
                if (recipe.mergeCell) {
                    const extent = Math.max(
                        Math.abs(hi[0] - lo[0]),
                        Math.abs(hi[1] - lo[1]),
                        Math.abs(hi[2] - lo[2])
                    );
                    // Too big for a cell: it stays its own mesh.
                    if (extent > recipe.mergeCell * 1.5) continue;
                    cell = centre
                        .map((value) => Math.floor(value / recipe.mergeCell!))
                        .join(",");
                }
                const materialId = material
                    ? document.getRoot().listMaterials().indexOf(material)
                    : -1;
                const key = [
                    materialId,
                    primitive.listSemantics().sort().join("+"),
                    cell,
                ].join("|");
                const bucket = buckets.get(key) || [];
                bucket.push({ node, primitive, matrix, centre });
                buckets.set(key, bucket);
            }
        }
        let made = 0;
        for (const parts of buckets.values()) {
            if (parts.length < 2) continue;
            const material = parts[0].primitive.getMaterial();
            const name = `${
                material?.getName() || "Collider"
            }_merged_${made}_pbr`;
            group.addChild(mergeParts(document, parts, name));
            made += 1;
            merged += parts.length;
            for (const { node, primitive } of parts) {
                const set = taken.get(node) || new Set<Primitive>();
                set.add(primitive);
                taken.set(node, set);
            }
        }
        for (const [node, gone] of taken) {
            const mesh = node.getMesh()!;
            const left = mesh.listPrimitives().filter((p) => !gone.has(p));
            if (!left.length) {
                node.dispose();
                continue;
            }
            // A mesh may be shared by several nodes: give this node its own.
            const own = document.createMesh(mesh.getName());
            for (const primitive of left) own.addPrimitive(primitive);
            node.setMesh(own);
        }
        report.notes.push(
            `${groupName}: ${merged} still primitives merged into ${made} meshes`
        );
    }
}

// ---------------------------------------------------------------------------
// Textures

async function compressTextures(
    document: Document,
    recipe: Recipe,
    report: Report
) {
    const colour = new Set<Texture>();
    const data = new Set<Texture>();
    for (const material of document.getRoot().listMaterials()) {
        for (const texture of [
            material.getBaseColorTexture(),
            material.getEmissiveTexture(),
        ]) {
            if (texture) colour.add(texture);
        }
        for (const texture of [
            material.getMetallicRoughnessTexture(),
            material.getNormalTexture(),
            material.getOcclusionTexture(),
        ]) {
            if (texture) data.add(texture);
        }
    }
    let count = 0;
    let stripped = 0;
    for (const texture of document.getRoot().listTextures()) {
        const original = texture.getImage();
        const size = texture.getSize();
        if (!original || !size) continue;
        const image = stripProfile(original);
        if (image.byteLength < original.byteLength) {
            stripped += original.byteLength - image.byteLength;
            texture.setImage(image);
        }
        if (Math.max(size[0], size[1]) < recipe.ktx2MinSize) continue;
        if (!colour.has(texture) || data.has(texture)) continue;
        if (texture.getMimeType() === "image/ktx2") continue;
        // Block compression needs multiples of 4; an odd size stays as it is.
        if (size[0] % 4 || size[1] % 4) continue;
        const encoded = await encodeKtx2(image, {
            quality: recipe.ktx2Quality,
            srgb: true,
        });
        report.textures.push({
            name: texture.getName(),
            change: `${size[0]}x${size[1]} ${texture.getMimeType()} to KTX2`,
            before: image.byteLength,
            after: encoded.byteLength,
        });
        texture.setImage(encoded).setMimeType("image/ktx2");
        count += 1;
    }
    if (count) document.createExtension(KHRTextureBasisu).setRequired(true);
    report.notes.push(
        `${count} colour textures re-encoded as KTX2`,
        `${stripped} bytes of colour profiles and metadata removed from the other images (the engine ignores them)`
    );
}

// ---------------------------------------------------------------------------

/**
 * Moves some of a node's triangles to a new sibling node, so world code can
 * find them by name (a collider to lift, for instance). `pick` sees each
 * triangle's corners in world space. Returns how many triangles moved.
 */
export function splitTriangles(
    document: Document,
    nodeName: string,
    newName: string,
    pick: (a: vec3, b: vec3, c: vec3) => boolean
): number {
    const node = document
        .getRoot()
        .listNodes()
        .find((candidate) => candidate.getName() === nodeName);
    const mesh = node?.getMesh();
    const parent = node?.getParentNode();
    if (!node || !mesh || !parent) return 0;
    const world = node.getWorldMatrix();
    const moved = document.createMesh(newName);
    let count = 0;
    for (const primitive of mesh.listPrimitives()) {
        const position = primitive.getAttribute("POSITION")!;
        const indices = primitive.getIndices();
        const total = indices ? indices.getCount() : position.getCount();
        const at = (i: number) => (indices ? indices.getScalar(i) : i);
        const corner = (i: number) =>
            transformPoint(world, position.getElement(at(i), []));
        const stay: number[] = [];
        const go: number[] = [];
        for (let i = 0; i < total; i += 3) {
            const list = pick(corner(i), corner(i + 1), corner(i + 2))
                ? go
                : stay;
            list.push(at(i), at(i + 1), at(i + 2));
        }
        if (!go.length) continue;
        count += go.length / 3;
        const indexed = (list: number[]) =>
            document
                .createAccessor()
                .setType("SCALAR")
                .setArray(new Uint32Array(list))
                .setBuffer(document.getRoot().listBuffers()[0]);
        // The moved part gets its own, smaller vertex list.
        const used = [...new Set(go)];
        const slot = new Map(used.map((vertex, i) => [vertex, i]));
        const part = primitive
            .clone()
            .setIndices(indexed(go.map((vertex) => slot.get(vertex)!)));
        for (const semantic of primitive.listSemantics()) {
            const from = primitive.getAttribute(semantic)!;
            const size = from.getElementSize();
            const array = new (from.getArray()!.constructor as any)(
                used.length * size
            );
            const to = document
                .createAccessor()
                .setType(from.getType())
                .setNormalized(from.getNormalized())
                .setArray(array)
                .setBuffer(from.getBuffer());
            used.forEach((vertex, i) =>
                to.setElement(i, from.getElement(vertex, []))
            );
            part.setAttribute(semantic, to);
        }
        moved.addPrimitive(part);
        if (stay.length) primitive.setIndices(indexed(stay));
        else mesh.removePrimitive(primitive);
    }
    if (!count) return 0;
    const sibling = document
        .createNode(newName)
        .setMesh(moved)
        .setMatrix(node.getMatrix());
    parent.addChild(sibling);
    return count;
}

export async function rebuildRoom(
    source: Uint8Array,
    recipe: Recipe
): Promise<{ bytes: Uint8Array; report: Report }> {
    const io = await createIO();
    const document = await io.readBinary(source);
    document.setLogger({
        debug() {},
        info() {},
        warn: console.warn,
        error: console.error,
    } as any);
    const report: Report = {
        notes: [],
        before: summarize(document, source.byteLength),
        after: null as any,
        checks: [],
        textures: [],
    };
    const before = fingerprint(document);

    await recipe.prepare?.(document, report);
    await simplifyMaterials(document, recipe, report);
    dropUnusedAttributes(document, report);
    mergeStatic(document, recipe, report);
    await compressTextures(document, recipe, report);

    await document.transform(
        dedup(),
        prune({
            keepLeaves: true,
            keepAttributes: true,
            keepSolidTextures: true,
        })
    );
    document
        .createExtension(KHRDracoMeshCompression)
        .setRequired(true)
        .setEncoderOptions({
            method: KHRDracoMeshCompression.EncoderMethod.EDGEBREAKER,
            encodeSpeed: 5,
            decodeSpeed: 5,
            quantizationBits: {
                POSITION: recipe.positionBits,
                NORMAL: 10,
                COLOR: 8,
                TEX_COORD: 12,
                GENERIC: 12,
            },
            quantizationVolume: "mesh",
        });
    const bytes = await io.writeBinary(document);

    // Read the written file back: the checks are on what visitors get.
    const written = await (await createIO()).readBinary(bytes);
    report.after = summarize(written, bytes.byteLength);
    report.checks = compare(before, fingerprint(written));
    return { bytes, report };
}
