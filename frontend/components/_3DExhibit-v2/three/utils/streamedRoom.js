// @ts-check
import { GLTFLoader } from "../loader/GLTFLoader";
import {
    createRoomTextureUpgradeScheduler,
    waitForRoomTextureUpgradeSlot,
} from "@utils/roomTextureUpgradeTask";
import { forEachRoomTextureBinding } from "./roomTextureUpgrade";
import { copyTextureBinding } from "./ktx2RoomTexture";
import { levelForDimension, levelSize } from "./ktx2Stream";
import {
    createStreamingKtx2Loader,
    ktx2Entry,
    releaseKtx2Entries,
    streamStats,
    transcodeKtx2,
} from "./ktx2StreamLoader";
import { RenderDemand } from "./renderDemand";

export { streamedRoomUrl } from "./roomModelSource";

/**
 * Streamed rooms, a prototype behind ?texstream (Void first).
 *
 * The room is a glTF of geometry and materials whose textures are separate
 * KTX2 files named by content hash (prepared by
 * cloud-functions/functions/scripts/prepareStreamedRoom.mjs). The room shows
 * with every texture at about 256 px, read from the start of each file. Then
 * it grows: all textures to 512, then 1024, and so on up to this device's
 * limit, each step one range request for exactly the next mip level. Nothing
 * is downloaded twice, and the geometry is downloaded once.
 *
 * ?texstream=void loads /ktx-stream/void/room.gltf; ?texstream=/path/room.gltf
 * any same-site path. ?texstreammax=1024 caps the size.
 */

/**
 * The largest texture side this device grows a room to.
 *
 * @param {{ gpuTier?: string, isMobile?: boolean, maxTextureSize?: number, search?: string }} options
 */
export function streamedRoomTargetDimension({
    gpuTier = "mid",
    isMobile = false,
    maxTextureSize = 4096,
    search = typeof location !== "undefined" ? location.search : "",
}) {
    const asked = Number(new URLSearchParams(search).get("texstreammax"));
    const tier =
        isMobile || gpuTier === "low" ? 1024 : gpuTier === "high" ? 4096 : 2048;
    const limit = Math.min(maxTextureSize || 4096, 4096);
    return Math.min(asked > 0 ? asked : tier, limit);
}

/**
 * The order a room grows in: every texture one size at a time, smallest
 * first, so the whole room sharpens evenly.
 *
 * @param {{ url: string, width: number, height: number, level: number }[]} textures
 * @param {number} target largest side to reach
 * @returns {{ url: string, level: number, dimension: number }[]}
 */
export function streamSteps(textures, target) {
    const steps = [];
    for (const texture of textures) {
        const header = {
            width: texture.width,
            height: texture.height,
            levelCount: 32,
        };
        const last = levelForDimension(header, target);
        for (let level = texture.level - 1; level >= last; level--) {
            const size = levelSize(header, level);
            steps.push({
                url: texture.url,
                level,
                dimension: Math.max(size.width, size.height),
            });
        }
    }
    // Stable: within one size, textures keep the room's order.
    return steps.sort((a, b) => a.dimension - b.dimension);
}

/**
 * The loader and controller of one streamed room.
 *
 * @param {{ ktx2Loader: any, dracoLoader?: any, renderer?: any, gpuTier?: string, isMobile?: boolean }} options
 */
export function createStreamedRoom({
    ktx2Loader,
    dracoLoader,
    renderer,
    gpuTier,
    isMobile,
}) {
    const abort = new AbortController();
    const signal = abort.signal;
    const loader = createStreamingKtx2Loader(ktx2Loader, { signal });
    const gltfLoader = new GLTFLoader().setCrossOrigin("anonymous");
    gltfLoader.setKTX2Loader(/** @type {any} */ (loader));
    if (dracoLoader) gltfLoader.setDRACOLoader(dracoLoader);
    const target = streamedRoomTargetDimension({
        gpuTier,
        isMobile,
        maxTextureSize: renderer?.capabilities?.maxTextureSize,
    });
    const stats = {
        target,
        textures: 0,
        firstMs: 0,
        firstBytes: 0,
        sharpMs: 0,
        bytes: 0,
        requests: 0,
        poolHits: 0,
        swaps: 0,
        maxSwapMs: 0,
        maxFrameMs: 0,
        framesOver50ms: 0,
        state: "loading",
    };
    const bytesAtStart = streamStats.bytes;
    const requestsAtStart = streamStats.requests;
    const hitsAtStart = streamStats.poolHits;
    const publish = () => {
        stats.bytes = streamStats.bytes - bytesAtStart;
        stats.requests = streamStats.requests - requestsAtStart;
        stats.poolHits = streamStats.poolHits - hitsAtStart;
        if (typeof window !== "undefined")
            /** @type {any} */ (window).__oncyberTexStream = { ...stats };
    };
    /** @type {any[]} */
    let roots = [];
    let running = null;
    let disposed = false;
    let frameId = 0;
    let lastFrame = 0;
    const watchFrames = () => {
        if (typeof requestAnimationFrame !== "function" || frameId) return;
        const sample = (time) => {
            if (lastFrame && !document.hidden) {
                const gap = time - lastFrame;
                stats.maxFrameMs = Math.max(stats.maxFrameMs, Math.round(gap));
                if (gap > 50) stats.framesOver50ms++;
            }
            lastFrame = time;
            frameId = requestAnimationFrame(sample);
        };
        frameId = requestAnimationFrame(sample);
    };
    const stopFrames = () => {
        if (frameId) cancelAnimationFrame(frameId);
        frameId = 0;
        lastFrame = 0;
    };

    /** Puts a larger copy in place of every binding of a file. */
    const install = (url, texture, level) => {
        const began = performance.now();
        /** @type {Map<any, any>} */
        const replacements = new Map();
        forEachRoomTextureBinding(roots, (holder, key, current) => {
            if (current?.userData?.texstream?.url !== url) return;
            let next = replacements.get(current);
            if (!next) {
                next = replacements.size ? texture.clone() : texture;
                copyTextureBinding(current, next);
                next.userData = {
                    isShared: current.userData.isShared,
                    texstream: { ...current.userData.texstream, level },
                };
                replacements.set(current, next);
            }
            holder[key] = next;
        });
        if (!replacements.size) texture.dispose();
        for (const old of replacements.keys()) old.dispose();
        stats.swaps++;
        stats.maxSwapMs = Math.max(
            stats.maxSwapMs,
            Math.round(performance.now() - began)
        );
        RenderDemand.invalidate();
    };

    const grow = async () => {
        /** @type {Map<string, { url: string, width: number, height: number, level: number }>} */
        const textures = new Map();
        forEachRoomTextureBinding(roots, (_holder, _key, texture) => {
            const info = texture?.userData?.texstream;
            if (info && !textures.has(info.url)) textures.set(info.url, { ...info });
        });
        stats.textures = textures.size;
        const scheduler = createRoomTextureUpgradeScheduler();
        // Downloads run ahead of installs: the next few levels are on their
        // way while one is transcoded and swapped in.
        const steps = streamSteps([...textures.values()], target);
        const downloads = new Map();
        const download = (step) => {
            if (!downloads.has(step)) {
                const entry = ktx2Entry(step.url);
                const pending = entry.load(step.level, signal).then(() => entry);
                pending.catch(() => {});
                downloads.set(step, pending);
            }
            return downloads.get(step);
        };
        const AHEAD = 4;
        for (let i = 0; i < steps.length; i++) {
            for (let j = i; j < Math.min(steps.length, i + AHEAD); j++)
                download(steps[j]);
            const step = steps[i];
            const state = textures.get(step.url);
            if (!state || step.level >= state.level) continue;
            const entry = await download(step);
            await waitForRoomTextureUpgradeSlot(signal, scheduler);
            if (signal.aborted) return;
            const texture = await transcodeKtx2(ktx2Loader, entry.file(step.level));
            if (signal.aborted) {
                texture.dispose();
                return;
            }
            install(step.url, texture, step.level);
            state.level = step.level;
            publish();
        }
        // Times are from the start of the page load, like the room's own timings.
        stats.sharpMs = Math.round(performance.now());
        stats.state = "sharp";
        publish();
        console.info(
            `[texstream] ${stats.textures} textures: first at ${stats.firstMs} ms ` +
                `(${Math.round(stats.firstBytes / 1024)} KB), sharp (up to ${target} px) at ` +
                `${stats.sharpMs} ms, ${Math.round(stats.bytes / 1024)} KB in ` +
                `${stats.requests} requests (${stats.poolHits} textures already in memory), ` +
                `${stats.swaps} swaps, longest frame ${stats.maxFrameMs} ms, ` +
                `${stats.framesOver50ms} over 50 ms`
        );
    };

    const controller = {
        sharpening: false,
        allowed: true,
        allow() {},
        attach(scene, extras = []) {
            if (disposed) return;
            roots = [scene, ...extras];
            scene.roomTextureUpgrade = this;
            stats.firstMs = Math.round(performance.now());
            stats.firstBytes = streamStats.bytes - bytesAtStart;
            stats.state = "growing";
            publish();
            // Growing starts as soon as the room exists: every step is a
            // small download and a quick compressed upload.
            this.start();
        },
        start() {
            if (disposed || running || stats.state === "sharp") return;
            watchFrames();
            running = grow()
                .catch((error) => {
                    if (error?.name !== "AbortError") {
                        stats.state = "failed";
                        publish();
                        console.warn("[texstream] stopped growing", error);
                    }
                })
                .finally(() => {
                    running = null;
                    stopFrames();
                });
        },
        stop() {},
        dispose() {
            if (disposed) return;
            disposed = true;
            abort.abort();
            stopFrames();
            releaseKtx2Entries(loader.urls);
            roots = [];
        },
    };
    return { gltfLoader, controller, stats };
}
