// Keep Three and Vite URL imports in index.js so this policy can be tested
// without a GPU, browser, worker or network.
export function createTexturePolicy({
    ktx2,
    images,
    renderer,
    constants: C,
    signal,
    workers = typeof Worker !== "undefined",
    timeoutMs = 8000,
}) {
    // UASTC targets for new optional variants. Avoid adding a second
    // low-precision conversion on ETC-only or S3TC-only devices.
    const formats = new Map([
        [C.RGBA_ASTC_4x4_Format, ["WEBGL_compressed_texture_astc", "astc"]],
        [C.RGBA_BPTC_Format, ["EXT_texture_compression_bptc", "bc"]],
    ]);
    function supported([extension, family]) {
        if (renderer?.isWebGPURenderer)
            return renderer.hasFeature?.("texture-compression-" + family);
        return renderer?.extensions?.has(extension);
    }
    function valid(t, { width, height } = {}, color) {
        const format = formats.get(t?.format);
        if (
            !Number.isInteger(width) ||
            width <= 0 ||
            !Number.isInteger(height) ||
            height <= 0 ||
            !Number.isInteger(t?.format) ||
            !format ||
            !supported(format) ||
            !t.isCompressedTexture ||
            t.flipY !== false ||
            t.premultiplyAlpha ||
            t.image?.width !== width ||
            t.image?.height !== height
        )
            return false;
        if (
            color
                ? t.colorSpace !== C.SRGBColorSpace
                : t.colorSpace !== C.LinearSRGBColorSpace &&
                  t.colorSpace !== C.NoColorSpace
        )
            return false;
        const levels = 1 + Math.floor(Math.log2(Math.max(width, height)));
        if (t.mipmaps?.length !== levels) return false;
        for (let i = 0; i < levels; i++) {
            const mip = t.mipmaps[i];
            if (
                mip?.width !== width ||
                mip.height !== height ||
                mip.data?.byteLength !==
                    Math.ceil(width / 4) * Math.ceil(height / 4) * 16
            )
                return false;
            width = Math.max(1, width >> 1);
            height = Math.max(1, height >> 1);
        }
        return true;
    }

    // Resolve once, before the texture reaches its material. A worker blocked
    // by browser policy may never report an error, or may finish very late.
    async function optional(start, dimensions, color) {
        let texture;
        try {
            if (
                !workers ||
                ![...formats.values()].some((format) => supported(format))
            )
                return;
            texture = await read(start, signal, timeoutMs);
            if (
                valid(
                    texture,
                    dimensions ?? texture?.image,
                    color ?? texture?.colorSpace === C.SRGBColorSpace
                )
            ) {
                return texture;
            }
        } catch {
            // An optional variant must never prevent the original loading.
        }
        texture?.dispose?.();
    }

    async function loadTexture(descriptor) {
        const { src, ktx2: url, width, height, usage } = descriptor;
        const color = usage === "color" || usage === "art";
        if (!src || !(color || usage === "normal" || usage === "data")) {
            throw new TypeError(
                "A texture needs an original src and a known usage"
            );
        }
        const space = color ? C.SRGBColorSpace : C.NoColorSpace;
        let texture;
        if (
            url &&
            Number.isInteger(width) &&
            width > 0 &&
            Number.isInteger(height) &&
            height > 0
        ) {
            texture = await optional(
                () => ktx2.loadAsync(url),
                descriptor,
                color
            );
        }
        texture ??= await read(() => images.loadAsync(src), signal);
        texture.colorSpace = space;
        return texture;
    }

    // GLTFLoader's built-in Basis handler uses the core image only when
    // no transcoder was supplied. A failed decode can instead resolve null.
    // Keep parser-owned image loading, sampler settings and associations.
    function basisuFallback(parser) {
        const name = "KHR_texture_basisu";
        return {
            name,
            loadTexture(index) {
                const def = parser.json.textures[index];
                const basis = def.extensions?.[name];
                if (!basis) return null;
                if (!parser.options.ktx2Loader) {
                    if (parser.json.extensionsRequired?.includes(name))
                        throw new Error("Required KTX2 loader missing");
                    return null;
                }
                const start = () =>
                    parser.loadTextureImage(
                        index,
                        basis.source,
                        parser.options.ktx2Loader
                    );
                if (
                    def.source == null ||
                    parser.json.extensionsRequired?.includes(name)
                )
                    return start();
                return optional(start).then(
                    (t) => t ?? read(() => parser.loadTexture(index), signal)
                );
            },
        };
    }
    return { loadTexture, basisuFallback };
}

function read(start, signal, timeoutMs) {
    return new Promise((resolve, reject) => {
        let done = false;
        let timer;
        function finish(error, texture) {
            if (done) return texture?.dispose?.();
            done = true;
            clearTimeout(timer);
            signal.removeEventListener("abort", cancel);
            if (error) reject(error);
            else resolve(texture);
        }
        const cancel = () => finish(new Error("Texture loader disposed"));
        if (signal.aborted) return cancel();
        signal.addEventListener("abort", cancel, { once: true });
        if (timeoutMs)
            timer = setTimeout(
                () => finish(new Error("Texture decode timed out")),
                timeoutMs
            );
        try {
            start().then(
                (texture) => finish(null, texture),
                (error) => finish(error)
            );
        } catch (error) {
            finish(error);
        }
    });
}
