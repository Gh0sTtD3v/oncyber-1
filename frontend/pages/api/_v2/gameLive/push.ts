import { z } from "zod";
import { proc, NoApi } from "@utils/rpc/server";
import { findGame, gamesPreviewEnabled } from "@features/games/catalog";
import {
    LIVE_DRAFT_MAX,
    liveEditingAllowed,
} from "@features/games/live/gameLive";
import { pushLiveDraft } from "@utils/firestore/gameLive";

/**
 * Keep a draft of a game's code for the signed-in account: what its open
 * `/games/<id>?live` pages swap in next (docs/games/live.md). Only on sites
 * where live editing runs, and only for a catalogued game.
 */
export const push = proc({
    auth: true,

    schema: z.object({
        game: z.string().min(1).max(63),
        code: z.string().min(1).max(LIVE_DRAFT_MAX),
    }),

    async handler({ game, code }) {
        if (!this.userId) throw new Error("Unauthorized");
        if (!liveEditingAllowed() || !gamesPreviewEnabled())
            throw new Error("Live editing is not on for this site");
        if (!findGame(game)) throw new Error("Unknown game");
        return pushLiveDraft(game, this.userId, code);
    },
});

export default NoApi;
