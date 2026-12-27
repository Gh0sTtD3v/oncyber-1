import { z } from "zod";

import { proc, NoApi } from "@utils/rpc/server";
import { getExhibitById } from "pages/api/exhibit";
import { attemptClientKey } from "@utils/worldPassword/attempts";
import { reserveAvatarChatMessage } from "@utils/ai/avatarChatLimiter";
import { getUserOpenAiKey } from "@utils/ai/userOpenAiKey";
import { knowledgeFiles } from "@utils/ai/botKnowledge";
import { getBot } from "@utils/ai/aiBots";
import { startVoiceSession } from "@utils/ai/realtimeSession";
import { artworksPromptOf } from "@features/ai-avatar/spaceArtworks";
import { normalizeAiAvatar } from "@features/ai-avatar/aiAvatarSettings";
import {
    avatarChatAccess,
    isEditor,
} from "@features/ai-avatar/avatarChatAccess";

const ids = {
    exhibitId: z.string().min(1).max(128),
    avatarId: z
        .string()
        .min(1)
        .max(128)
        // Placed artworks: "0.00X2.85X-4.60X0.00X0.00X0.00@f1797634480726".
        .regex(/^[\w.@:+-]+$/),
};

/**
 * A voice session for a placed AI avatar, as its bot and on the bot
 * owner's OpenAI key, when the caller may talk to it. Everything comes from
 * the saved space and the saved bot, never from the request.
 */
export const avatarVoiceSession = proc({
    cors: true,
    // Signed-out visitors are allowed when the avatar allows guests.
    auth: false,

    schema: z.object(ids),

    async handler({ exhibitId, avatarId }) {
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

        // A bot talks only in spaces its owner edits: nobody can spend
        // someone else's key by putting their bot ID in a space.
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

        // The other bots in the space, so a sentence naming several only
        // wakes the one named first.
        const otherIds = Array.from(
            new Set(
                Object.entries(artworks)
                    .filter(([id]) => id !== avatarId)
                    .map(([, a]) => normalizeAiAvatar(a?.data?.ai))
                    .filter((ai) => ai.enabled && ai.botId)
                    .map((ai) => ai.botId)
                    .filter((id) => id !== bot.id)
            )
        ).slice(0, 20);
        const others = await Promise.all(otherIds.map((id) => getBot(id)));
        const otherNames = others
            .filter(Boolean)
            .flatMap((other) => [other.name, ...other.altSpellings]);

        const result = await startVoiceSession({
            apiKey,
            exhibitId,
            character: bot,
            knowledgeFiles: await knowledgeFiles(bot.id),
            otherNames,
            artworks: artworksPromptOf(artworks),
        });
        if (result.ok === false)
            return { type: "refused" as const, reason: result.reason };
        return { type: "session" as const, ...result.value };
    },
});

/**
 * Not found, All apis are accessible from index file
 */
export default NoApi;
