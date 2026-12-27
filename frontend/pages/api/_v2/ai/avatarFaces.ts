import { z } from "zod";

import { proc, NoApi } from "@utils/rpc/server";
import { getExhibitById } from "pages/api/exhibit";
import { getBot } from "@utils/ai/aiBots";
import { normalizeAiAvatar } from "@features/ai-avatar/aiAvatarSettings";
import { isEditor, isLocked } from "@features/ai-avatar/avatarChatAccess";

/**
 * How a space's AI avatars appear on their name tags: each one's bot name
 * and picture, by avatar id, for everyone visiting (signed in or not).
 * Nothing private: no instructions, knowledge or key. Spaces behind a
 * password or another rule answer only their editors, and only bots their
 * own editors made count, as for a voice session.
 */
export const avatarFaces = proc({
    cors: true,
    auth: false,

    schema: z.object({ exhibitId: z.string().min(1).max(128) }),

    async handler({ exhibitId }) {
        const exhibit = await getExhibitById(exhibitId);
        if (!exhibit) return { faces: {} };
        if (
            isLocked((exhibit as any).gating) &&
            !isEditor(exhibit, this.userId)
        )
            return { faces: {} };
        const artworks: Record<string, any> = (exhibit.artworks as any) ?? {};
        const wanted = Object.entries(artworks)
            .map(([id, artwork]) => ({
                id,
                settings: normalizeAiAvatar(artwork?.data?.ai),
            }))
            .filter(({ settings }) => settings.enabled && settings.botId)
            .slice(0, 50);
        const bots = new Map<string, Awaited<ReturnType<typeof getBot>>>();
        await Promise.all(
            Array.from(new Set(wanted.map((w) => w.settings.botId))).map(
                async (botId) => bots.set(botId, await getBot(botId))
            )
        );
        const faces: Record<string, { name: string; picture: string }> = {};
        for (const { id, settings } of wanted) {
            const bot = bots.get(settings.botId);
            if (!bot || !isEditor(exhibit, bot.owner)) continue;
            faces[id] = { name: bot.name, picture: bot.picture };
        }
        return { faces };
    },
});

export default NoApi;
