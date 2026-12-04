import type { NextApiRequest, NextApiResponse } from "next";
import { gamesPreviewEnabled } from "@features/games/gamesPreview";
import { liveEditingAllowed } from "@features/games/live/gameLive";
import { readLiveToken } from "@features/games/live/liveToken";
import { pullLiveDraft } from "@utils/firestore/gameLive";

/**
 * One draft of a game's code, as a module, for the live page's frame
 * (docs/games/live.md): `/api/games/live/<game>/<token>.js`. The frame is
 * sandboxed, with no origin and no cookie, so the signed token is the
 * permission (liveToken.ts); its draft is the one version it names.
 */
export default async function handler(
    req: NextApiRequest,
    res: NextApiResponse
) {
    if (!liveEditingAllowed() || !gamesPreviewEnabled())
        return res.status(404).end();
    if (req.method !== "GET") return res.status(405).end();
    const file = String(req.query.file ?? "");
    const ticket = readLiveToken(
        file.replace(/\.js$/, ""),
        process.env.SECRET_JWT_KEY ?? ""
    );
    if (!ticket || ticket.game !== req.query.game) return res.status(404).end();
    const draft = await pullLiveDraft(
        ticket.game,
        ticket.user,
        ticket.version - 1
    );
    if (!draft?.code || draft.version !== ticket.version)
        return res.status(410).end();
    // A module script from an opaque-origin frame is a CORS request.
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Content-Type", "text/javascript; charset=utf-8");
    res.setHeader("Cache-Control", "private, max-age=900, immutable");
    res.setHeader("X-Robots-Tag", "noindex");
    return res.status(200).send(draft.code);
}
