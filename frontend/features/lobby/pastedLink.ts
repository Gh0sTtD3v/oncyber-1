/**
 * A link pasted into world search (galleries and the lobby): when it points
 * at a world on this site, or at the same path on another Oncyber address,
 * search offers that world as a card, and choosing it travels there in 3D.
 */
import { useEffect, useState } from "react";
import type { LandingCard } from "../landing-carousel/types";
import { SITE_TITLE } from "@utils/siteMeta";

/** First path segments that are pages, not worlds you can travel into. */
const NOT_WORLDS = new Set([
    "_next",
    "about",
    "api",
    "cli-auth",
    "collections",
    "create",
    "design",
    "dev",
    "discover",
    "docs",
    "feed",
    "gl",
    "landing-carousel",
    "marketplace",
    "mints",
    "privacy",
    "studio",
    "templates",
    "world-warmup",
]);

/** Oncyber's own addresses, whose paths are the same on every copy. */
function oncyberHost(host: string) {
    const name = host.toLowerCase().replace(/^www\./, "");
    return (
        name === "oncyber.io" ||
        name === "oncyber.com" ||
        // Branch previews: oncyber-git-<branch>-oncyber.vercel.app.
        /^oncyber(?:-[a-z0-9-]+)?\.vercel\.app$/.test(name)
    );
}

/** A world's path on this site: one segment, or /games|/spaces/<id>. */
function worldPath(pathname: string) {
    let parts: string[];
    try {
        parts = pathname.split("/").filter(Boolean).map(decodeURIComponent);
    } catch {
        return null;
    }
    if (parts.some((part) => part === "." || part === "..")) return null;
    if (parts.length === 1) return NOT_WORLDS.has(parts[0]) ? null : parts;
    if (
        parts.length === 2 &&
        (parts[0] === "games" || parts[0] === "spaces") &&
        parts[1] !== "mine"
    )
        return parts;
    return null;
}

/**
 * The same-site path (with its query) that a pasted link leads to, or null
 * when the text isn't a link to a world. `here` is this page's address.
 */
export function pastedWorldHref(text: string, here: string): string | null {
    const value = text.trim();
    if (!value || /\s/.test(value)) return null;
    let url: URL;
    let current: URL;
    try {
        current = new URL(here);
        const absolute = /^[a-z][a-z0-9+.-]*:\/\//i.test(value);
        const hosted = /^(www\.)?oncyber\.(io|com)\//i.test(value);
        if (!absolute && !hosted && !value.startsWith("/")) return null;
        url = new URL(hosted ? `https://${value}` : value, current);
    } catch {
        return null;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    if (url.host !== current.host && !oncyberHost(url.hostname)) return null;
    const parts = worldPath(url.pathname);
    if (!parts) return null;
    const href = `/${parts.map(encodeURIComponent).join("/")}${url.search}`;
    // Already here: nothing to travel to.
    if (href.split("?")[0] === current.pathname.replace(/\/$/, "")) return null;
    return href;
}

/**
 * Where a pasted path may be: itself, and for one bare name that isn't a
 * page, the game with that id ("/luna-luna-1987" is /games/luna-luna-1987).
 */
export function worldCandidates(href: string): string[] {
    const [path, query] = href.split("?");
    const single = /^\/[^/]+$/.test(path);
    return single
        ? [href, `/games${path}${query === undefined ? "" : `?${query}`}`]
        : [href];
}

/** Title and cover from a page's own link preview tags. */
export function pagePreview(html: string): { title?: string; image?: string } {
    const meta = (property: string) => {
        const tag = html.match(
            new RegExp(
                `<meta\\b[^>]*\\bproperty=["']${property}["'][^>]*>`,
                "i"
            )
        )?.[0];
        const content = tag?.match(/\bcontent=["']([^"']*)["']/i)?.[1];
        return content ? decodeEntities(content).trim() : undefined;
    };
    return { title: meta("og:title"), image: meta("og:image") };
}

function decodeEntities(text: string) {
    return text
        .replace(/&quot;/g, '"')
        .replace(/&#x27;|&#39;/g, "'")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&");
}

/** A card for a pasted world: what the page says it is, or its address. */
export function pastedWorldCard(
    href: string,
    preview: { title?: string; image?: string } = {}
): LandingCard {
    const path = href.split("?")[0];
    // The site's own title means the page has none of its own.
    const own = preview.title === SITE_TITLE ? undefined : preview.title;
    const title =
        own?.replace(/\s*[|·–-]\s*oncyber\b.*$/i, "").trim() ||
        decodeURIComponent(path.split("/").pop() || path);
    return {
        id: `pasted-${href}`,
        title,
        href,
        actionLabel: `Travel to ${title}`,
        description: "",
        creator: "",
        owner: "",
        room: "",
        visits: 0,
        chains: [],
        collections: [],
        tags: [],
        imageUrls: preview.image ? [preview.image] : [],
        portrait: false,
        destinationStatus: "Pasted link",
    };
}

/**
 * The card for a world link in `query`, once this site says the page
 * exists (`checking` until then). No card for anything else.
 */
export function usePastedWorldCard(query: string): {
    card: LandingCard | null;
    checking: boolean;
} {
    const [found, setFound] = useState<{
        href: string;
        card: LandingCard | null;
    } | null>(null);
    const href =
        typeof window === "undefined"
            ? null
            : pastedWorldHref(query, window.location.href);
    useEffect(() => {
        if (!href || typeof fetch !== "function") return;
        const controller = new AbortController();
        const page = async (path: string) => {
            const response = await fetch(path, {
                headers: { accept: "text/html" },
                credentials: "same-origin",
                signal: controller.signal,
            });
            return response.ok
                ? pastedWorldCard(path, pagePreview(await response.text()))
                : null;
        };
        (async () => {
            let card: LandingCard | null = null;
            for (const path of worldCandidates(href)) {
                card = await page(path);
                if (card) break;
            }
            return card;
        })()
            .then((card) => {
                if (!controller.signal.aborted) setFound({ href, card });
            })
            .catch(() => {
                if (!controller.signal.aborted) setFound({ href, card: null });
            });
        return () => controller.abort();
    }, [href]);
    const current = href && found?.href === href ? found : null;
    return { card: current?.card ?? null, checking: !!href && !current };
}

/** The search text is a web address (so "no worlds found" reads wrong). */
export function pastedLinkQuery(query: string) {
    return /^(https?:\/\/|(www\.)?oncyber\.(io|com)\/)\S+$/i.test(query.trim());
}
