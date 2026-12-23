import type { NextApiRequest, NextApiResponse } from "next";
import { allDocs, guideForSite, publishSite } from "@features/docs/content";

/** The agents' guide to publishing, also served at /games/llms.txt. */
const GAMES_GUIDE = "build-a-game";

/**
 * The guide's commands publish to oncyber.io. On any other site (a
 * preview, a development server) it names this one instead.
 */
function withSiteNote(body: string, req: NextApiRequest) {
    const host = req.headers.host || "";
    const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
    return guideForSite(
        body,
        host ? publishSite(`${local ? "http" : "https"}://${host}`) : ""
    );
}

/** Served at /docs.md and /docs/<page>.md. */
export default function handler(req: NextApiRequest, res: NextApiResponse) {
    const slug = typeof req.query.slug === "string" ? req.query.slug : "";
    const doc = allDocs().find((entry) => entry.slug === slug);
    if (!doc) {
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.status(404).send(
            "Not found. Every doc is listed, as Markdown, at /llms.txt."
        );
        return;
    }
    res.setHeader("Content-Type", "text/markdown; charset=utf-8");
    // Agents fetch these often: the CDN keeps them, as it does /llms.txt.
    res.setHeader(
        "Cache-Control",
        "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400"
    );
    res.status(200).send(
        slug === GAMES_GUIDE ? withSiteNote(doc.body, req) : doc.body
    );
}
