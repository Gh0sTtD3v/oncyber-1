import { z } from "zod";
import { proc, NoApi } from "@utils/rpc/server";
import { gamesPreviewEnabled } from "@features/games/catalog";
import { mayLiveEdit } from "@features/games/live/liveGames";
import {
    LIVE_ERROR_MAX,
    liveEditingAllowed,
    liveStatus,
} from "@features/games/live/gameLive";
import { reportLiveStatus } from "@utils/firestore/gameLive";

/**
 * The open live page says how the swap of the account's newest draft went
 * (the frame's `live-status`), so `oncyber live` can tell whoever pushed it
 * (a person, or their agent) whether it runs, without looking at the page.
 * Kept on the draft; a report about an older version is dropped.
 */
export const report = proc({
    auth: true,

    schema: z.object({
        game: z.string().min(1).max(63),
        version: z.number().int().min(1),
        state: z.enum(["applied", "failed", "rolled-back"]),
        ms: z.number().min(0).max(600_000).optional(),
        error: z
            .string()
            .max(LIVE_ERROR_MAX * 2)
            .optional(),
        // Lines and columns in the draft's module (liveWhere keeps pairs).
        where: z.array(z.number()).max(64).optional(),
    }),

    async handler(input) {
        if (!this.userId) throw new Error("Unauthorized");
        if (!liveEditingAllowed() || !gamesPreviewEnabled())
            throw new Error("Live editing is not on for this site");
        if (!(await mayLiveEdit(input.game, this.userId)))
            throw new Error("Unknown game");
        const kept = await reportLiveStatus(
            input.game,
            this.userId,
            liveStatus(input)
        );
        return { kept };
    },
});

export default NoApi;
