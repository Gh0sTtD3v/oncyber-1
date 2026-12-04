/**
 * Which games an account may live-edit (docs/games/live.md): every game in
 * the catalog, and a game published from outside the repository
 * (docs/games/publishing.md) by the account that owns it. A draft is still
 * only ever its pusher's.
 */
import { findGame } from "../catalog";

export async function mayLiveEdit(
    game: string,
    account: string
): Promise<boolean> {
    if (findGame(game)) return true;
    const { publishedGame } = await import("../publish/publishedGamesServer");
    const record = await publishedGame(game);
    return !!record && !!account && record.owner === account;
}
