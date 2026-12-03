import type { NextApiRequest, NextApiResponse } from "next";

export const config = {
    api: { bodyParser: false, responseLimit: false, externalResolver: true },
};

/**
 * Development only: a game's own dev server on this machine, served from
 * this site's address, at /api/dev/game-live/<port>/. /games/<id>?live=<port>
 * frames it here, so the game's frame shares the page's origin as a
 * committed build does (games/runtime/src/page.ts talks only to that
 * origin). The dev server's hot-reload socket goes straight to its port.
 * The game's vite config sets `base` to this path (games/van/vite.config.js).
 */
export default async function handler(
    req: NextApiRequest,
    res: NextApiResponse
) {
    if (process.env.NODE_ENV !== "development") return res.status(404).end();
    if (req.method !== "GET" && req.method !== "HEAD")
        return res.status(405).end();
    const port = Number(req.query.port);
    if (!Number.isInteger(port) || port < 1024 || port > 65535)
        return res.status(400).end();
    // The dev server is asked for the whole path: its base is this one.
    const at = req.url?.indexOf("/api/dev/game-live/") ?? -1;
    if (at < 0) return res.status(400).end();
    const target = `http://127.0.0.1:${port}${req.url!.slice(at)}`;
    let answer: Response;
    try {
        answer = await fetch(target, {
            method: req.method,
            headers: { accept: req.headers.accept ?? "*/*" },
        });
    } catch {
        return res
            .status(502)
            .send(
                `No game dev server on port ${port}: run npm run dev in the game.`
            );
    }
    res.status(answer.status);
    for (const name of ["content-type", "cache-control", "etag"]) {
        const value = answer.headers.get(name);
        if (value) res.setHeader(name, value);
    }
    res.send(Buffer.from(await answer.arrayBuffer()));
}
