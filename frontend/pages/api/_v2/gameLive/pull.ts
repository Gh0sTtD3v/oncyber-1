import { z } from "zod";
import { proc, NoApi } from "@utils/rpc/server";
import { gamesPreviewEnabled } from "@features/games/catalog";
import { mayLiveEdit } from "@features/games/live/liveGames";
import { liveEditingAllowed } from "@features/games/live/gameLive";
import {
    LIVE_TOKEN_MS,
    liveDraftUrl,
    liveToken,
} from "@features/games/live/liveToken";
import { pullLiveDraft } from "@utils/firestore/gameLive";

/**
 * The signed-in account's newest draft of a game, for its own open live
 * page (docs/games/live.md): its version, and when it is newer than
 * `after`, the address its frame loads it from. Null when the account has
 * pushed none.
 */
export const pull = proc({
    auth: true,

    schema: z.object({
        game: z.string().min(1).max(63),
        after: z.number().int().min(0),
    }),

    async handler({ game, after }) {
        if (!this.userId) throw new Error("Unauthorized");
        if (!liveEditingAllowed() || !gamesPreviewEnabled())
            throw new Error("Live editing is not on for this site");
        if (!(await mayLiveEdit(game, this.userId)))
            throw new Error("Unknown game");
        const draft = await pullLiveDraft(game, this.userId, after);
        if (!draft) return null;
        const { version, at } = draft;
        if (!draft.code) return { version, at };
        const token = liveToken(
            {
                game,
                user: this.userId,
                version,
                expires: Date.now() + LIVE_TOKEN_MS,
            },
            process.env.SECRET_JWT_KEY ?? ""
        );
        return { version, at, url: liveDraftUrl(game, token) };
    },
});

export default NoApi;
