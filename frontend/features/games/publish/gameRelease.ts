/**
 * Where a game's frame loads from. A published game is a hosted release: an
 * immutable set of files outside the repository, named by a hash of their
 * contents. A small pointer says which release each game uses; this file
 * reads pointers and turns one into the frame's address. Games with no
 * pointer still load the build committed under public/game-builds/<id>/.
 *
 * Pointers are written by `pnpm games:publish` and `pnpm games:release`
 * (scripts/games/releases/). See docs/games/releases.md.
 *
 * One reader for everyone: the game page, the kill switch, the lobby's
 * hidden prepare frame and the health reports all take the frame and the
 * release id from `loadGameFrame` (gameReleaseServer.ts): the page in its
 * props, the lobby from /api/games/paused.
 */

export type HostFeature = "commerce" | "moments";

export interface GameFrame {
    /** Supported by this promoted build. The host independently grants access. */
    hostFeatures?: HostFeature[];
    /** A retained build in an isolated visit. */
    preview?: number;
    /** The frame's `src`: the release's `index.html`. */
    src: string;
    /** The release id, when the frame is a hosted release. */
    release: string | null;
    /**
     * hosted: from a pointer. committed: public/game-builds/<id>. draft:
     * the working build. dev: the game's own development server on the
     * visitor's machine (`devFrame`).
     */
    source: "hosted" | "committed" | "draft" | "dev" | "branch";
    /** Private to the review build, never selected by a game message. */
    branchRoom?: string;
    /**
     * Where a review build's saved values are kept in the browser. One per
     * branch, not per release: a new build of the branch reads what the
     * last one saved, as a new release of a published game does.
     */
    savedNamespace?: string;
}

export interface HostedRelease {
    release: string;
    base: string;
}

const GAME_ID = /^[a-z0-9][a-z0-9-]{0,62}$/;
const RELEASE_ID = /^[0-9a-f]{16}$/;
/**
 * Where this app serves releases: a local releases folder, and the releases
 * the committed pointer stores on IPFS (pages/api/games/releases).
 */
export const LOCAL_RELEASES_PATH = "/api/games/releases";
/** An IPFS content id: CIDv0 (base58, "Qm…") or CIDv1 in base32 ("b…"). */
const CID = /^(?:Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{58,120})$/;

/**
 * The gateway folder of a release stored on IPFS through Pinata, or null:
 * the pointer entry's `base`, when the entry says backend `pinata`, its
 * `address` is a CID and the base is an https URL ending in /ipfs/<cid>/
 * with no credentials, query or fragment. A gateway cannot send a release's
 * own Content-Security-Policy, so the page never loads this URL: this app's
 * releases route fetches from it and adds the headers
 * (docs/games/releases.md). scripts/games/releases/storage.mjs holds the
 * same test for the publishing side.
 */
export function pinnedGatewayBase(entry: unknown): string | null {
    const { backend, address, base } = (entry ?? {}) as Record<string, unknown>;
    if (backend !== "pinata" || typeof address !== "string") return null;
    if (!CID.test(address)) return null;
    if (typeof base !== "string" || base.length > 512) return null;
    let url: URL;
    try {
        url = new URL(base);
    } catch {
        return null;
    }
    if (url.protocol !== "https:" || url.href !== base) return null;
    if (url.username || url.password || url.search || url.hash) return null;
    if (!url.pathname.endsWith(`/ipfs/${address}/`)) return null;
    return base;
}

/**
 * Any release a pointer file lists for a game on IPFS, current or not (a
 * rollback target is as servable as the current one): its gateway folder.
 */
export function pinnedRelease(
    pointers: unknown,
    id: string,
    release: string
): HostedRelease | null {
    if (!GAME_ID.test(id) || !RELEASE_ID.test(release)) return null;
    const file = pointers as any;
    if (file?.version !== 1 || typeof file.games !== "object" || !file.games)
        return null;
    const entry = Object.hasOwn(file.games, id) ? file.games[id] : null;
    if (!entry || !Array.isArray(entry.releases)) return null;
    const listed = entry.releases.find(
        (candidate: any) => candidate?.release === release
    );
    const base = pinnedGatewayBase(listed);
    return base ? { release, base } : null;
}

/**
 * Where the site serves the committed builds: `public/game-builds/<id>/`,
 * at /game-builds/<id>/. Not under /games/: a host answers a folder's
 * address with the index file inside it, so a build kept at /games/<id>/
 * was served at /games/<id>, in place of the game's page. The same address
 * is in networkPolicy.js (the files' headers) and gamesPreview.ts (hidden
 * with the rest); gameRelease.test.ts holds the three together.
 */
export const GAME_BUILDS_PATH = "/game-builds";

/** The folder a committed build's files load from, ending in "/". */
export const committedBuildBase = (id: string) => `${GAME_BUILDS_PATH}/${id}/`;

/**
 * Whether this site frames a game from a development server
 * (`devFrame`): on a development server and on preview deployments, never
 * on production. Each variable by name, as gamesPreview.ts reads them.
 */
export function devFramesAllowed(
    env: Record<string, string | undefined> = {
        NODE_ENV: process.env.NODE_ENV,
        NEXT_PUBLIC_VERCEL_ENV: process.env.NEXT_PUBLIC_VERCEL_ENV,
    }
): boolean {
    return (
        env.NODE_ENV === "development" ||
        env.NEXT_PUBLIC_VERCEL_ENV === "preview"
    );
}

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * The frame for `/games/<id>?dev=<where>`: the game served by its own
 * development server (`npm run dev` in games/<id>), so edits show in the
 * real page, with its identity, party, voice and media, as the server
 * reloads them (docs/games/live-dev.md). `where` is a port (`14750`, on
 * 127.0.0.1) or an http(s) address on this machine's loopback ending in
 * "/". Anything else, a host elsewhere above all, is null: only the
 * visitor's own machine can serve a dev frame.
 *
 * The frame's address is not on the page's origin, so it names the page's
 * (`page`, an http(s) origin) in its fragment: the runtime addresses the
 * page by it (games/runtime/src/pageOrigin.ts).
 */
export function devFrame(where: unknown, page?: string): GameFrame | null {
    const named = (src: string): GameFrame => ({
        src: pageOriginOk(page)
            ? `${src}#oncyber-page=${encodeURIComponent(page)}`
            : src,
        release: null,
        source: "dev",
    });
    if (typeof where !== "string" || where.length > 256) return null;
    if (/^\d{2,5}$/.test(where)) {
        const port = Number(where);
        if (port < 1024 || port > 65535) return null;
        return named(`http://127.0.0.1:${port}/`);
    }
    let url: URL;
    try {
        url = new URL(where);
    } catch {
        return null;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!LOOPBACK.has(url.hostname)) return null;
    if (url.username || url.password || url.search || url.hash) return null;
    if (!url.pathname.endsWith("/")) return null;
    return named(url.href);
}

/** Whether `origin` is an http(s) origin and nothing more. */
function pageOriginOk(origin: unknown): origin is string {
    if (typeof origin !== "string") return false;
    try {
        const url = new URL(origin);
        return (
            (url.protocol === "http:" || url.protocol === "https:") &&
            url.origin === origin
        );
    } catch {
        return false;
    }
}

/** The build in public/game-builds/<id>: the fallback, and the draft in development. */
export function committedFrame(id: string): GameFrame {
    return {
        src: `${committedBuildBase(id)}index.html`,
        release: null,
        source: "committed",
    };
}

/**
 * A base URL the page may load a release from, or null. Either this app's
 * own releases route for exactly this game and release, or an https URL
 * (http on loopback in development). It must end in "/" and carry no
 * credentials, query or fragment.
 */
export function releaseBase(
    id: string,
    release: string,
    base: unknown,
    development = false
): string | null {
    if (typeof base !== "string" || base.length > 512) return null;
    if (base === `${LOCAL_RELEASES_PATH}/${id}/${release}/`) return base;
    let url: URL;
    try {
        url = new URL(base);
    } catch {
        return null;
    }
    const loopback =
        development &&
        url.protocol === "http:" &&
        (url.hostname === "localhost" || url.hostname === "127.0.0.1");
    if (url.protocol !== "https:" && !loopback) return null;
    if (url.username || url.password || url.search || url.hash) return null;
    if (!url.pathname.endsWith("/")) return null;
    return url.href;
}

/**
 * The folder a frame's files load from, ending in "/": the release's base
 * URL, or /game-builds/<id>/ for the committed build. The page reads what travels
 * with the build (its credits) from here, so it describes the build shown.
 */
export function frameBase(id: string, frame?: GameFrame | null): string {
    const src = frame?.src ?? committedFrame(id).src;
    return src.slice(0, src.lastIndexOf("/") + 1);
}

/** The release a pointer file names for a game, if it names a usable one. */
export function pointedRelease(
    pointers: unknown,
    id: string,
    development = false
): HostedRelease | null {
    if (!GAME_ID.test(id)) return null;
    const file = pointers as any;
    if (file?.version !== 1 || typeof file.games !== "object" || !file.games)
        return null;
    const entry = Object.hasOwn(file.games, id) ? file.games[id] : null;
    if (!entry || !Array.isArray(entry.releases)) return null;
    if (typeof entry.current !== "string" || !RELEASE_ID.test(entry.current))
        return null;
    const current = entry.releases.find(
        (candidate: any) => candidate?.release === entry.current
    );
    // A release on IPFS loads through this app's route, never from the
    // gateway: the route sends the headers a gateway cannot.
    if (current?.backend === "pinata")
        return pinnedGatewayBase(current)
            ? {
                  release: entry.current,
                  base: `${LOCAL_RELEASES_PATH}/${id}/${entry.current}/`,
              }
            : null;
    const base = releaseBase(id, entry.current, current?.base, development);
    return base ? { release: entry.current, base } : null;
}

/**
 * The frame for a game: the first pointer file that names a usable release
 * wins, then the committed build. `draft` (development only) skips pointers
 * and shows the working build, which is never a release.
 */
export function resolveGameFrame(
    id: string,
    pointerFiles: unknown[],
    { development = false, draft = false } = {}
): GameFrame {
    if (draft && development) return { ...committedFrame(id), source: "draft" };
    for (const pointers of pointerFiles) {
        const hosted = pointedRelease(pointers, id, development);
        if (hosted)
            return {
                src: `${hosted.base}index.html`,
                release: hosted.release,
                source: "hosted",
            };
    }
    return committedFrame(id);
}
