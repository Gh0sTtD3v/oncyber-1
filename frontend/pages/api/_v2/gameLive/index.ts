import { api } from "@utils/rpc/server";
import { push } from "./push";
import { pull } from "./pull";

// A draft is up to LIVE_DRAFT_MAX characters (features/games/live/gameLive.ts).
export const config = {
    api: { bodyParser: { sizeLimit: "2mb" } },
};

/**
 * Live editing on a deployed site (docs/games/live.md): a developer's tool
 * pushes drafts of a game's code, their open live page pulls them.
 */
const GameLiveService = {
    cors: false,
    auth: true,

    push,
    pull,
};

export default api(GameLiveService);
