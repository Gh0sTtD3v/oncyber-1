import { worldModsEnabled, worldRoomFile } from "@features/worldMods/roomFiles";

/**
 * Streamed rooms (prototype, utils/streamedRoom.js): ?texstream=1 loads
 * /ktx-stream/<this space's room slug>/room.gltf, ?texstream=void that room's; ?texstream=/path/room.gltf any same-site path.
 */
const SAFE_PATH = /^\/[\w\-][\w\-./]*\.gltf$/;

export function streamedRoomUrl(
    search = typeof location !== "undefined" ? location.search : "",
    roomSlug = null
) {
    let value = new URLSearchParams(search).get("texstream");
    if (!value) return null;
    // ?texstream=1: this space's own room, so geometry always matches.
    if (value === "1") value = roomSlug;
    if (!value) return null;
    if (SAFE_PATH.test(value) && !value.includes("..")) return value;
    if (/^[a-z0-9_-]+$/i.test(value)) return `/ktx-stream/${value}/room.gltf`;
    return null;
}

/**
 * The options the classic room kit picks its model with. Scene3D starts the
 * room download early with the same options, so both choose the same file.
 *
 * @param {{ preferLowResolution?: boolean, gpuTier?: string, isMobile?: boolean,
 *   compressedSupport?: boolean, skin?: any, editing?: boolean,
 *   worldMods?: boolean }} [options]
 */
export function classicRoomModelOptions({
    preferLowResolution = false,
    gpuTier,
    isMobile = false,
    compressedSupport = false,
    skin,
    editing = false,
    worldMods = worldModsEnabled(),
} = {}) {
    return {
        // A world's rebuilt room (features/worldMods/roomFiles). The editor
        // and the uploader work on the author's own file.
        worldMods: !editing && !!worldMods,
        preferLowResolution: !!preferLowResolution,
        quality: gpuTier,
        isMobile: !!isMobile,
        compressedSupport: !!compressedSupport,
        skin,
        // A direct visit on a desktop whose GPU is not low starts with the mid
        // file and sharpens to high once the frame rate allows (see
        // roomTextureUpgradeController). Phones, lobby entry, low GPUs and
        // the editor keep their own order.
        midFirst:
            !editing &&
            !isMobile &&
            !preferLowResolution &&
            !!gpuTier &&
            gpuTier !== "low",
    };
}

/** Room variants share authored geometry; their primary difference is texture size. */
export function selectRoomModelSource(room = {}, options = {}) {
    const {
        preferLowResolution = false,
        quality = "high",
        isMobile = false,
        compressedSupport = false,
        skin,
        midFirst = false,
        worldMods = false,
        hour = new Date().getHours(),
    } = options;
    const low = preferLowResolution || quality === "low";
    // Compressed files (KTX2 textures) are far smaller to download and stay
    // compressed on the GPU: The Zone's 1024 copy is 11 MB against 70 MB for
    // the PNG mid. A desktop direct visit arrives on the 1024 KTX2 copy, then
    // swaps in the 2048 or 4096 KTX2 textures once its frame rate allows
    // (selectRoomTextureUpgradeSource); KTX2 textures upload without a stall.
    // A room without a 1024 copy takes its bigger KTX2 copy directly.
    const compressed =
        compressedSupport && (preferLowResolution || isMobile || midFirst);
    const desktopCompressed =
        compressed && midFirst && !low && !isMobile && !preferLowResolution;
    // A high GPU falls back to the 4096 KTX2 copy before the 2048 one; a mid
    // GPU the other way round.
    const desktopTiers =
        quality === "high"
            ? ["high_compressed", "mid_compressed"]
            : ["mid_compressed", "high_compressed"];
    const tiers = [
        ...(compressed ? ["low_compressed"] : []),
        ...(desktopCompressed ? desktopTiers : []),
        ...(low
            ? ["low", "mid", "high"]
            : midFirst
            ? ["mid", "high", "low"]
            : ["high", "mid", "low"]),
    ];
    // Starting below high means the room may sharpen after arrival.
    const refine = !low && midFirst;
    const night = room.type === "cycle" && !(hour > 6 && hour < 20);
    const select = (paths, source) => {
        if (!paths) return null;
        // Preserve an authored night variant even when only its high tier exists.
        const keys = night
            ? [...tiers.map((tier) => `night_${tier}`), ...tiers]
            : tiers;
        for (const key of keys) {
            if (typeof paths[key] === "string" && paths[key].trim()) {
                const quality = key.replace(/^night_/, "");
                return {
                    url: paths[key],
                    quality,
                    source,
                    cycle: key.startsWith("night_") ? "night" : "day",
                    ...(refine &&
                    quality !== "high" &&
                    quality !== "mid_compressed" &&
                    quality !== "high_compressed"
                        ? { refine: true }
                        : {}),
                };
            }
        }
        return null;
    };
    const selectedSkin = room.skins?.[skin];
    const skinModel = select(selectedSkin?.paths, "skin");
    if (skinModel) return { ...skinModel, background: selectedSkin.background };
    const roomPaths = {
        ...room.paths,
        high: room.paths?.high || room.path,
        low: room.paths?.low || room.path_low,
        mid: room.paths?.mid || room.path_mid,
    };
    // A rebuilt room stands in for the file it was built from, for every
    // tier (its textures are KTX2). The world's own files stay the fallback.
    const rebuilt =
        worldMods && compressedSupport && !night
            ? worldRoomFile(room.slug)
            : null;
    if (
        rebuilt &&
        Object.values(roomPaths).some(
            (url) => roomFileIdentity(url) === rebuilt.replaces
        )
    ) {
        return { url: rebuilt.url, quality: "mod", source: "mod", cycle: "day" };
    }
    const model = select(roomPaths, "room");
    if (model) return model;
    return {
        url: room.uPath?.fileURL,
        quality: "original",
        source: "upload",
        cycle: "day",
    };
}

/**
 * Every other file this room could load, in the order to try them when the
 * selected one cannot be read (a gateway that answers with an empty file, for
 * instance): the same tiers selectRoomModelSource walks, minus its choice.
 */
export function roomModelFallbacks(room = {}, options = {}, selected) {
    const fallbacks = [];
    const seen = new Set([selected?.url]);
    let remaining = room;
    // Each pass drops the chosen file, so the next pass returns the next one.
    // A rebuilt room falls back to the world's own files.
    const ownFiles = { ...options, worldMods: false };
    for (let i = 0; i < 12; i++) {
        const next = selectRoomModelSource(remaining, ownFiles);
        if (!next?.url || next.source === "upload") break;
        if (!seen.has(next.url)) {
            seen.add(next.url);
            fallbacks.push({ ...next, refine: undefined });
        }
        remaining = withoutRoomModelUrl(remaining, next.url);
    }
    return fallbacks;
}

function withoutRoomModelUrl(room, url) {
    const strip = (paths) =>
        paths &&
        Object.fromEntries(
            Object.entries(paths).filter(([, value]) => value !== url)
        );
    const skins = room.skins
        ? Object.fromEntries(
              Object.entries(room.skins).map(([name, skin]) => [
                  name,
                  { ...skin, paths: strip(skin?.paths) },
              ])
          )
        : room.skins;
    return {
        ...room,
        skins,
        paths: strip({
            ...room.paths,
            high: room.paths?.high || room.path,
            low: room.paths?.low || room.path_low,
            mid: room.paths?.mid || room.path_mid,
        }),
        path: undefined,
        path_low: undefined,
        path_mid: undefined,
        uPath: undefined,
    };
}

/** Bounded development evidence: never expose signed queries or complete URLs. */
export function publishRoomModelSource(source) {
    if (
        process.env.NODE_ENV !== "development" ||
        typeof document === "undefined"
    )
        return;
    try {
        const target = document.documentElement;
        target.setAttribute("data-native-model-quality", source.quality);
        target.setAttribute("data-native-model-source", source.source);
        target.setAttribute("data-native-model-cycle", source.cycle);
        const url = new URL(source.url, document.baseURI);
        const file =
            url.searchParams.get("filename") ||
            url.pathname.split("/").pop() ||
            "model";
        target.setAttribute("data-native-model-file", file.slice(0, 96));
    } catch {
        // Diagnostic data never participates in scene readiness.
    }
}

/** Stay within the exact authored skin and day/night export chosen for arrival. */
/**
 * What a room file is, apart from how it is labelled: the IPFS content id
 * when the URL has one, otherwise the URL without its `filename` label.
 * Uploaded rooms often list the same file under every tier
 * (`/ipfs/<cid>?filename=…-low.glb`, `…-mid.glb`, `…-high.glb`).
 */
export function roomFileIdentity(url) {
    if (typeof url !== "string") return "";
    const ipfs = url.match(/\/ipfs\/([A-Za-z0-9]{32,})/);
    if (ipfs) return `ipfs:${ipfs[1]}`;
    try {
        const parsed = new URL(url.trim(), "https://local.invalid");
        parsed.searchParams.delete("filename");
        parsed.hash = "";
        return parsed.toString().replace(/^https?:/, "");
    } catch {
        return url.trim();
    }
}

/** True when two room URLs point at the same file. */
export function isSameRoomFile(a, b) {
    return !!a && !!b && roomFileIdentity(a) === roomFileIdentity(b);
}

export function selectRoomTextureUpgradeSource(
    room = {},
    initial,
    options = {}
) {
    // A rebuilt room is one file: it has no sharper copy to swap in.
    if (!initial || initial.source === "upload" || initial.source === "mod")
        return null;
    const paths =
        initial.source === "skin"
            ? room.skins?.[options.skin]?.paths
            : {
                  ...room.paths,
                  high: room.paths?.high || room.path,
                  mid: room.paths?.mid || room.path_mid,
              };
    if (!paths) return null;
    const plain =
        options.isMobile || options.quality === "low"
            ? ["mid"]
            : ["high", "mid"];
    // From a KTX2 room, sharpen with KTX2 copies when the room has them: a
    // direct visit on a high GPU to 4096, others to 2048 (lobby refinement
    // stops at 2048). PNG/JPEG files stay the fallback.
    const fromCompressed =
        options.compressedSupport && /_compressed$/.test(initial.quality);
    const targetTiers = fromCompressed
        ? [
              ...(plain.length === 1
                  ? ["mid_compressed"]
                  : options.quality === "high" && options.sharpening
                  ? ["high_compressed", "mid_compressed"]
                  : ["mid_compressed"]),
              ...plain,
          ]
        : plain;
    const rank = {
        low_compressed: 0,
        low: 0,
        mid_compressed: 1,
        mid: 1,
        high_compressed: 2,
        high: 2,
    };
    for (const quality of targetTiers) {
        if (!(rank[quality] > rank[initial.quality])) continue;
        const key = initial.cycle === "night" ? `night_${quality}` : quality;
        const url = paths[key];
        // A tier that is the same file as the one loaded has nothing to add:
        // downloading it again would only repeat the whole room.
        if (
            typeof url === "string" &&
            url.trim() &&
            !isSameRoomFile(url, initial.url)
        ) {
            return {
                url,
                quality,
                source: initial.source,
                cycle: initial.cycle,
            };
        }
    }
    return null;
}
