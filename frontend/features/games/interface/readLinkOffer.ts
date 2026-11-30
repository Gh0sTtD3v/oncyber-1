/**
 * A game's `link` message: a page outside Oncyber it offers the visitor
 * (docs/games/contract.md). The page shows the offer and opens it only on
 * the visitor's own click, and only for https on a host the game lists in
 * game.json's `page.links` (or a subdomain of one). Pure.
 */
export interface LinkOffer {
    href: string;
    host: string;
    label: string;
}

export function readLinkOffer(
    data: unknown,
    hosts: readonly string[] | undefined
): LinkOffer | null {
    if (!hosts?.length || !data || typeof data !== "object") return null;
    const { href, label } = data as { href?: unknown; label?: unknown };
    if (typeof href !== "string" || href.length > 2048) return null;
    let url: URL;
    try {
        url = new URL(href);
    } catch {
        return null;
    }
    if (url.protocol !== "https:" || url.username || url.password || url.port)
        return null;
    const host = url.hostname.toLowerCase();
    if (!hosts.some((h) => host === h || host.endsWith(`.${h}`))) return null;
    return {
        href: url.href,
        host,
        label:
            typeof label === "string"
                ? label.replace(/[\u0000-\u001f]/g, "").slice(0, 60)
                : "",
    };
}
