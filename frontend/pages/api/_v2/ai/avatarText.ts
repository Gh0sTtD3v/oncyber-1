import { z } from "zod";

import { proc, NoApi } from "@utils/rpc/server";
import { getExhibitById } from "pages/api/exhibit";
import { attemptClientKey } from "@utils/worldPassword/attempts";
import { reserveAvatarChatMessage } from "@utils/ai/avatarChatLimiter";
import { getUserOpenAiKey } from "@utils/ai/userOpenAiKey";
import { knowledgeFiles } from "@utils/ai/botKnowledge";
import { getBot } from "@utils/ai/aiBots";
import { textReply } from "@utils/ai/textReply";
import {
    artworksPromptOf,
    artworkTitlesOf,
} from "@features/ai-avatar/spaceArtworks";
import { normalizeAiAvatar } from "@features/ai-avatar/aiAvatarSettings";
import {
    avatarChatAccess,
    isEditor,
} from "@features/ai-avatar/avatarChatAccess";

/** Messages of the conversation sent with each new one, at most. */
export const MAX_HISTORY = 20;
/** Longest message, as the space's chat allows (bot replies run longer). */
const MAX_TURN_CHARS = 1200;

/**
 * A placed AI avatar's typed reply to a visitor's direct message, as its
 * bot and on the bot owner's OpenAI key, under the same rules as talking to
 * it. Its setup comes from the saved space and bot; the request brings only
 * the conversation, which ends with the visitor's new message. It may also
 * walk or play an animation: the reply lists those for the page to do.
 */
export const avatarText = proc({
    cors: true,
    // Signed-out visitors are allowed when the avatar allows guests.
    auth: false,

    schema: z.object({
        exhibitId: z.string().min(1).max(128),
        avatarId: z
            .string()
            .min(1)
            .max(128)
            .regex(/^[\w.@:+-]+$/),
        history: z
            .array(
                z.object({
                    from: z.enum(["visitor", "bot"]),
                    text: z.string().trim().min(1).max(MAX_TURN_CHARS),
                })
            )
            .min(1)
            .max(MAX_HISTORY),
    }),

    async handler({ exhibitId, avatarId, history }) {
        if (history[history.length - 1].from !== "visitor")
            return { type: "refused" as const, reason: "unavailable" };
        const exhibit = await getExhibitById(exhibitId);
        const artworks: Record<string, any> = (exhibit?.artworks as any) ?? {};
        const avatar = artworks[avatarId]?.data;
        if (!exhibit || !avatar) throw new Error("Avatar not found");
        const settings = normalizeAiAvatar(avatar.ai);
        const access = avatarChatAccess({
            exhibit,
            settings,
            userId: this.userId,
        });
        if (access !== "ok")
            return { type: "refused" as const, reason: access };
        if (!settings.botId)
            return { type: "refused" as const, reason: "no-bot" };

        // A bot answers only in spaces its owner edits.
        const bot = await getBot(settings.botId);
        if (!bot || !isEditor(exhibit, bot.owner))
            return { type: "refused" as const, reason: "bot" };

        const apiKey = await getUserOpenAiKey(bot.owner);
        if (!apiKey) return { type: "refused" as const, reason: "no-key" };

        const visitor = this.userId
            ? `user:${this.userId.toLowerCase()}`
            : attemptClientKey(this.req as any);
        if (!(await reserveAvatarChatMessage(exhibitId, visitor)))
            return { type: "refused" as const, reason: "busy" };

        const result = await textReply({
            apiKey,
            exhibitId,
            character: bot,
            knowledgeFiles: await knowledgeFiles(bot.id),
            history,
            artworks: artworksPromptOf(artworks),
            artworkTitles: artworkTitlesOf(artworks),
        });
        if (result.ok === false)
            return { type: "refused" as const, reason: result.reason };
        return {
            type: "reply" as const,
            name: bot.name,
            text: result.text,
            // Walks and animations for the visitor's page to carry out.
            actions: result.actions,
        };
    },
});

/**
 * Not found, All apis are accessible from index file
 */
export default NoApi;
