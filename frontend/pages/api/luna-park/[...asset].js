// A read-only, deployment-bound pack for the normal multiplayer frame.
import { createHash } from "node:crypto";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
    gameKillSwitch,
    killSwitchForRelease,
} from "../../../features/games/health/gameDisabled";
import { parkDeployment } from "../../../features/games/lunaParkServer";
import inventory from "../../../luna-park.files.json";

export const config = { api: { bodyParser: false, responseLimit: "5mb" } };

function policy({ origin, root }) {
    const files = origin + root;
    const media = files + " blob: data: https://cyber.mypinata.cloud";
    // The host vouches for built-in avatars and their picker thumbnails.
    // Keep script, worker, audio and navigation scopes unchanged.
    const regulars = " " + origin + "/models/regulars/";
    return (
        "default-src 'none'; base-uri 'none'; form-action 'none'; " +
        "object-src 'none'; style-src " +
        files +
        " 'unsafe-inline'; " +
        "frame-ancestors " +
        origin +
        "; sandbox allow-scripts allow-pointer-lock; " +
        "script-src " +
        files +
        " 'wasm-unsafe-eval'; worker-src " +
        files +
        " blob:; " +
        "img-src " +
        media +
        regulars +
        "; media-src " +
        media +
        "; " +
        "font-src " +
        files +
        " data:; connect-src " +
        media +
        regulars
    );
}

// No request parameter ever participates in a filesystem path. Verify the
// complete individual file before sending any part, including range requests.
async function load(item) {
    const input = await open(join(process.cwd(), "luna-park.bin"), "r");
    try {
        const stat = await input.stat();
        if (!stat.isFile() || stat.size !== inventory.bytes) return null;
        const bytes = Buffer.alloc(item.bytes);
        let filled = 0;
        while (filled < bytes.length) {
            const { bytesRead } = await input.read(
                bytes,
                filled,
                bytes.length - filled,
                item.offset + filled
            );
            if (!bytesRead) return null;
            filled += bytesRead;
        }
        return createHash("sha256").update(bytes).digest("hex") === item.sha256
            ? bytes
            : null;
    } finally {
        await input.close();
    }
}

function extent(header, size) {
    if (header === undefined) return [0, size - 1];
    const match =
        typeof header === "string" &&
        /^bytes=(\d{0,10})-(\d{0,10})$/.exec(header);
    if (!match || (!match[1] && !match[2])) return null;
    const start = match[1]
        ? Number(match[1])
        : Math.max(0, size - Number(match[2]));
    const end =
        match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    return start <= end ? [start, end] : null;
}

function* chunks(bytes) {
    for (let i = 0; i < bytes.length; i += 65536)
        yield bytes.subarray(i, i + 65536);
}

export default async function parkAsset(req, res) {
    const stop = (code) => {
        res.statusCode = code;
        res.end();
    };
    res.setHeader("Cache-Control", "private, no-store, max-age=0");
    res.setHeader("CDN-Cache-Control", "no-store");
    res.setHeader("Vercel-CDN-Cache-Control", "no-store");
    res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    // Only the opaque-origin game needs CORS. No credentials or header
    // reflection. A refusal carries it too, so the game reads a status
    // instead of an unexplained network failure.
    res.setHeader("Vary", "Origin");
    if (req.headers.origin === "null")
        res.setHeader("Access-Control-Allow-Origin", "null");
    const build = parkDeployment(req.headers);
    if (
        !build ||
        inventory.checkpoint !==
            "ca7bea90e19e7618f6557fbd88f24c1d27589263870dbb0ffe80de93e69c880f" ||
        inventory.release !==
            "80db03e81496da925592c565055d3a924d7a1e4f4ce47d5499d6eaa7b8cb13d9" ||
        inventory.sha256 !==
            "1e4c16d28212ea6d8f8067d5592a8c151e771ba4528b3d68b511d3e32b452a96" ||
        killSwitchForRelease(gameKillSwitch("luna-luna-1987"), build.release)
            .paused
    )
        return stop(404);
    const { deployment, release, root } = build;
    if (req.method !== "GET" && req.method !== "HEAD") {
        res.setHeader("Allow", "GET, HEAD");
        return stop(405);
    }
    // Match both the raw URL and Next's parsed catch-all. No query switches.
    if (!req.url?.startsWith(root)) return stop(404);
    const key = req.url.slice(root.length);
    const parts = req.query?.asset;
    if (
        !Array.isArray(parts) ||
        parts.length !== 2 + key.split("/").length ||
        !parts.every(
            (part) => typeof part === "string" && !part.includes("/")
        ) ||
        parts.join("/") !== deployment + "/" + release + "/" + key ||
        !Object.hasOwn(inventory.files, key)
    )
        return stop(404);

    const game = key === "index.html";
    if (game && req.headers["sec-fetch-dest"] !== "iframe") return stop(404);
    const item = inventory.files[key];
    const range = req.headers.range;
    const slice = extent(range, item.bytes);
    if (!slice || (range !== undefined && game)) {
        res.setHeader("Content-Range", "bytes */" + item.bytes);
        return stop(416);
    }
    const data = await load(item).catch(() => null);
    if (!data) return stop(503);
    if (game) {
        res.removeHeader("Access-Control-Allow-Origin");
        res.setHeader("Content-Security-Policy", policy(build));
        res.setHeader(
            "Permissions-Policy",
            "camera=(), microphone=(), geolocation=(), payment=()"
        );
    } else {
        res.setHeader("Accept-Ranges", "bytes");
        // The address names this deployment and this release, and the bytes
        // were just checked against the release's inventory: a file never
        // changes under its address. Browsers keep it, and the CDN answers
        // whole-file requests without running this function again. The
        // frame document above stays uncached and keeps every check.
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        if (range === undefined) {
            res.setHeader("CDN-Cache-Control", "max-age=31536000");
            res.setHeader("Vercel-CDN-Cache-Control", "max-age=31536000");
        }
    }
    const [start, end] = slice;
    res.statusCode = range === undefined ? 200 : 206;
    if (range !== undefined)
        res.setHeader(
            "Content-Range",
            "bytes " + start + "-" + end + "/" + data.length
        );
    res.setHeader("Content-Type", item.mime);
    res.setHeader("Content-Length", end - start + 1);
    if (req.method === "HEAD") return res.end();
    await pipeline(Readable.from(chunks(data.subarray(start, end + 1))), res);
}
