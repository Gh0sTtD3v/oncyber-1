import { api } from "@utils/rpc/server";
import {
    balance,
    claim,
    finish,
    grant,
    job,
    queue,
    quote,
    reviewShots,
} from "./procedures";

/**
 * The play tester's site half (docs/games/playtest.md): quotes and credits,
 * the AI reviewer, and play tests in Oncyber's cloud. Called by
 * `pnpm games:playtest`, the `oncyber` command and the cloud worker, never
 * by a game's frame.
 */
const PlaytestService = {
    cors: false,

    quote,
    balance,
    reviewShots,
    queue,
    job,
    grant,
    claim,
    finish,
};

export default api(PlaytestService);

// Screenshots for the reviewer are larger than the default request limit.
export const config = { api: { bodyParser: { sizeLimit: "4mb" } } };
