import { api } from "@utils/rpc/server";
import {
    stage,
    versions,
    setVersion,
    sourceWrite,
    sourceRead,
} from "./versions";
import { begin } from "./begin";
import { finish } from "./finish";
import { health } from "./health";
import { link } from "./link";
import { mine } from "./mine";
import { unpublish } from "./unpublish";

/**
 * Publishing a game from outside the repository
 * (docs/games/publishing.md). Called by the `oncyber` command with a
 * session token, never by a game's frame. Every procedure needs a
 * signed-in account that `GAMES_PUBLISHING` lets publish.
 */
const GamePublishService = {
    cors: false,
    auth: true,

    begin,
    stage,
    versions,
    setVersion,
    sourceWrite,
    sourceRead,
    finish,
    health,
    link,
    mine,
    unpublish,
};

export default api(GamePublishService);
