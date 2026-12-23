import { z } from "zod";
import { proc, NoApi } from "@utils/rpc/server";
import {
    publishBeginSchema,
    PUBLISH_ID,
    UPLOAD_ID,
} from "@features/games/publish/publishedGames";
import {
    stageSchema,
    changeSchema,
} from "@features/games/publish/gameVersions";
import {
    assertMayPublish,
    beginPublish,
    listVersions,
    changeVersion,
    writePart,
    readPart,
} from "@features/games/publish/publishedGamesServer";

const id = z.string().regex(PUBLISH_ID);
const index = z.number().int().min(0).max(191);
// A separate method is essential. A pre-versions server would silently
// discard unknown fields on begin and publish a preview as live.
export const stage = proc({
    auth: true,
    schema: publishBeginSchema.extend({ version: stageSchema }),
    async handler(input) {
        assertMayPublish(this.userId);
        return beginPublish(this.userId, input);
    },
});
export const versions = proc({
    auth: true,
    schema: z.object({ id }),
    async handler(input) {
        assertMayPublish(this.userId);
        return listVersions(this.userId, input.id);
    },
});
export const setVersion = proc({
    auth: true,
    schema: changeSchema,
    async handler(input) {
        assertMayPublish(this.userId);
        return changeVersion(this.userId, input);
    },
});
export const sourceWrite = proc({
    auth: true,
    schema: z.object({
        uploadId: z.string().regex(UPLOAD_ID),
        index,
        bytes: z.string().min(1).max(524288),
    }),
    async handler(input) {
        assertMayPublish(this.userId);
        return writePart(this.userId, input);
    },
});
export const sourceRead = proc({
    auth: true,
    schema: z.object({
        id,
        index,
        revision: z.number().int().positive().safe(),
    }),
    async handler(input) {
        assertMayPublish(this.userId);
        return readPart(this.userId, input);
    },
});
export default NoApi;
