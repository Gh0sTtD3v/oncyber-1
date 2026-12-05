/**
 * A phone's own avatar loads its original VRM (Rayan, 2026-12-04), whose
 * textures can be 2–4K. This keeps them sharp but bounded: every image
 * texture in the scene is downscaled once so neither side exceeds `max`.
 * Textures shared by several materials are resized once. Compressed (KTX2)
 * textures and images already small enough are left alone.
 */

const TEXTURE_KEYS_CACHE = new WeakMap();

function textureKeys(material) {
    const proto = Object.getPrototypeOf(material);
    let keys = TEXTURE_KEYS_CACHE.get(proto);
    if (keys) return keys;
    keys = new Set();
    for (let o = material; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
        for (const key of Object.getOwnPropertyNames(o)) keys.add(key);
    }
    keys = [...keys];
    TEXTURE_KEYS_CACHE.set(proto, keys);
    return keys;
}

/** The image textures a material uses, as fields or uniforms. */
export function materialTextures(material) {
    const found = [];
    const take = (value) => {
        if (value?.isTexture && !value.isCompressedTexture) found.push(value);
    };
    for (const key of [...textureKeys(material), ...Object.keys(material)]) {
        let value;
        try {
            value = material[key];
        } catch {
            continue;
        }
        take(value);
    }
    for (const uniform of Object.values(material.uniforms || {})) {
        take(uniform?.value);
    }
    return found;
}

/** A bitmap no larger than `width` x `height`, filtered at high quality. */
export function resizeBitmap(image, width, height) {
    if (typeof createImageBitmap !== "function") return null;
    return createImageBitmap(image, {
        resizeWidth: width,
        resizeHeight: height,
        resizeQuality: "high",
        premultiplyAlpha: "none",
        colorSpaceConversion: "none",
    });
}

/** Bytes on the GPU for RGBA8 with mipmaps (about 4/3 of the top level). */
export const gpuBytes = (pixels) => Math.round(pixels * 4 * (4 / 3));

export async function capSceneTextures(scene, max = 1024, resize = resizeBitmap) {
    const textures = new Set();
    scene?.traverse?.((object) => {
        const materials = Array.isArray(object.material)
            ? object.material
            : object.material
            ? [object.material]
            : [];
        for (const material of materials) {
            for (const texture of materialTextures(material)) textures.add(texture);
        }
    });
    let before = 0;
    let after = 0;
    let resized = 0;
    await Promise.all(
        [...textures].map(async (texture) => {
            const image = texture.image;
            const width = image?.width;
            const height = image?.height;
            if (!width || !height) return;
            before += width * height;
            const scale = max / Math.max(width, height);
            if (scale >= 1) {
                after += width * height;
                return;
            }
            const next = {
                width: Math.max(1, Math.round(width * scale)),
                height: Math.max(1, Math.round(height * scale)),
            };
            let bitmap = null;
            try {
                bitmap = await resize(image, next.width, next.height);
            } catch (error) {
                console.warn("capSceneTextures: resize failed", error);
            }
            if (!bitmap) {
                after += width * height;
                return;
            }
            texture.image = bitmap;
            texture.needsUpdate = true;
            if (typeof image.close === "function") image.close();
            after += next.width * next.height;
            resized++;
        })
    );
    return {
        textures: textures.size,
        resized,
        bytesBefore: gpuBytes(before),
        bytesAfter: gpuBytes(after),
    };
}
