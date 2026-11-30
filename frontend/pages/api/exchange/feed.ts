import type { NextApiRequest, NextApiResponse } from "next";
import {
    EXCHANGE_ORIGIN,
    EXCHANGE_SOURCES,
    creditArtPath,
    creditInks,
    creditsToDraw,
    shapeFeed,
    type ExchangeFeed,
} from "@features/exchange/exchangeFeed";

/**
 * GET /api/exchange/feed: the exchange world's live data
 * (features/exchange/exchangeFeed.ts). Public market data, read from
 * jack.art at most every 30 seconds per server and cached at the edge.
 * The world runs in a sandboxed frame with no origin, so the answer is
 * open to any origin; it carries nothing about the visitor.
 */
const FRESH_MS = 30_000;
const LIMIT = 4 * 1024 * 1024;
let cached: { until: number; feed: ExchangeFeed } | null = null;
let pending: Promise<ExchangeFeed> | null = null;
/** A Credit's picture never changes: keep the ones read. */
const art = new Map<number, string>();

async function read(path: string, json: boolean) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
        const response = await fetch(`${EXCHANGE_ORIGIN}${path}`, {
            signal: controller.signal,
            redirect: "error",
            headers: { accept: json ? "application/json" : "image/svg+xml" },
        });
        if (!response.ok) throw new Error(`exchange ${response.status}`);
        const text = await response.text();
        if (text.length > LIMIT) throw new Error("exchange answer too large");
        return json ? JSON.parse(text) : text;
    } finally {
        clearTimeout(timer);
    }
}

async function load(): Promise<ExchangeFeed> {
    const [market, chain, holders] = await Promise.all([
        read(EXCHANGE_SOURCES.market, true),
        read(EXCHANGE_SOURCES.chain, true),
        read(EXCHANGE_SOURCES.holders, true).catch(() => null),
    ]);
    const shaped = shapeFeed(market, chain, holders);
    const wanted = creditsToDraw(shaped).filter((id) => !art.has(id));
    // A few at a time; a picture that fails is simply not drawn.
    for (let i = 0; i < wanted.length; i += 8)
        await Promise.all(
            wanted.slice(i, i + 8).map(async (id) => {
                const inks = creditInks(
                    await read(creditArtPath(id), false).catch(() => "")
                );
                if (inks) art.set(id, inks);
            })
        );
    while (art.size > 4000) art.delete(art.keys().next().value);
    const drawn: Record<string, string> = {};
    for (const id of creditsToDraw(shaped))
        if (art.has(id)) drawn[id] = art.get(id);
    return { ...shaped, art: drawn };
}

export default async function exchangeFeed(
    req: NextApiRequest,
    res: NextApiResponse
) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    if (req.method === "OPTIONS") return res.status(204).end();
    if (req.method !== "GET") {
        res.setHeader("Allow", "GET");
        return res.status(405).end();
    }
    try {
        if (!cached || cached.until <= Date.now()) {
            pending ??= load().finally(() => (pending = null));
            const feed = await pending;
            cached = { until: Date.now() + FRESH_MS, feed };
        }
        res.setHeader(
            "Cache-Control",
            "public, max-age=15, s-maxage=30, stale-while-revalidate=120"
        );
        return res.status(200).json(cached.feed);
    } catch (error) {
        console.warn("[exchange] feed", (error as Error)?.message);
        if (cached) {
            res.setHeader("Cache-Control", "public, max-age=10");
            return res.status(200).json(cached.feed);
        }
        res.setHeader("Cache-Control", "no-store");
        return res.status(502).json({ error: "Exchange unavailable" });
    }
}
