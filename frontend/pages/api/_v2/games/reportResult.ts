import { z } from "zod";
import { proc, NoApi } from "@utils/rpc/server";
import { findGame, gamesPreviewEnabled } from "@features/games/catalog";
import { recordsResults } from "@features/games/publish/publishedGamesServer";
import { gameResultSchema } from "@features/games/results/gameResults";
import { recordGameResult } from "@utils/firestore/gameResults";

/**
 * Record the result of a match the signed-in visitor just played. The
 * result is stored under `this.userId` only (its own match record and its
 * own standing), once per match, and marked unverified: it is what one
 * browser reported.
 *
 * `agreedBy` is the page's "party agreed" verdict (docs/games/trust.md).
 * It is only the reporting page's word: one player can name made-up
 * opponents in it. So it ranks nothing yet. Every result is stored as
 * `solo-unverified` until the room server vouches for a match (its roster
 * and the members' own reports compared here, not in the page).
 */
export const reportResult = proc({
    auth: true,

    schema: z.object({
        game: z.string().min(1).max(63),
        result: gameResultSchema,
        agreedBy: z.array(z.string().min(1).max(64)).max(16).optional(),
    }),

    async handler({ game, result, agreedBy }) {
        if (!this.userId) throw new Error("Unauthorized");
        // Games are hidden at launch, and so is what they record.
        if (!gamesPreviewEnabled() || !(await knownGame(game)))
            throw new Error("Unknown game");
        // Parsed again as plain data: no `name: undefined` reaches Firestore.
        const clean = JSON.parse(JSON.stringify(result));
        void agreedBy;
        return recordGameResult(
            this.userId,
            game,
            clean,
            Date.now(),
            "solo-unverified"
        );
    },
});

/**
 * A game whose results are kept: one in the catalog, or a published game
 * of the site's own (docs/games/publishing.md).
 */
const knownGame = async (game: string) =>
    Boolean(findGame(game)) || recordsResults(game);

/**
 * Not found, All apis are accessible from index file
 */
export default NoApi;
