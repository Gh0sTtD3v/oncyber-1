import { z } from "zod";

import { proc, NoApi } from "@utils/rpc/server";
import { getExhibitById } from "pages/api/exhibit";
import { attemptClientKey } from "@utils/worldPassword/attempts";
import { reserveAvatarChatMessage } from "@utils/ai/avatarChatLimiter";
import {
    avatarVoiceSecretHint,
    clearAvatarVoiceSecret,
    getAvatarVoiceSecret,
    isProjectSecret,
    setAvatarVoiceSecret,
} from "@utils/ai/avatarVoiceSecrets";
import { reportVoiceUsage, requestVoiceSession } from "@utils/ai/aiConsole";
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

/** A placed avatar with a voice, when the caller may talk to it. */
async function voicedAvatar(
    ctx: { userId?: string },
    exhibitId: string,
    avatarId: string
) {
    const exhibit = await getExhibitById(exhibitId);
    const avatar = (exhibit?.artworks as any)?.[avatarId]?.data;
    if (!exhibit || !avatar) throw new Error("Avatar not found");
    const settings = normalizeAiAvatar(avatar.ai);
    const access = avatarChatAccess({
        exhibit,
        settings,
        userId: ctx.userId,
    });
    if (access !== "ok") return { refused: access };
    if (!settings.botId) return { refused: "off" as const };
    const secret = await getAvatarVoiceSecret(exhibitId, avatarId);
    if (!secret) return { refused: "no-secret" as const };
    return { botId: settings.botId, secret };
}

/**
 * Studio: whether an avatar's project secret is set, set it, or remove it.
 * Only the space's editors. The secret itself is never returned.
 */
export const avatarVoiceSecret = proc({
    cors: true,
    auth: true,

    schema: z.object({
        ...ids,
        action: z.enum(["status", "set", "clear"]),
        secret: z.string().max(300).optional(),
    }),

    async handler({ exhibitId, avatarId, action, secret }) {
        const exhibit = await getExhibitById(exhibitId);
        if (!exhibit || !isEditor(exhibit, this.userId))
            throw new Error("Only the space's editors can do this");

        if (action === "set") {
            const value = secret?.trim();
            if (!isProjectSecret(value))
                return { type: "invalid" as const, hint: null };
            const hint = await setAvatarVoiceSecret(exhibitId, avatarId, value);
            return { type: "ok" as const, hint };
        }
        if (action === "clear") {
            await clearAvatarVoiceSecret(exhibitId, avatarId);
            return { type: "ok" as const, hint: null };
        }
        return {
            type: "ok" as const,
            hint: await avatarVoiceSecretHint(exhibitId, avatarId),
        };
    },
});

/**
 * A voice session for one avatar: the console's one-minute token and the
 * names it answers to. Asked by the visitor who runs the room's AI voices.
 */
export const avatarVoiceSession = proc({
    cors: true,
    // Signed-out visitors are allowed when the avatar allows guests.
    auth: false,

    schema: z.object(ids),

    async handler({ exhibitId, avatarId }) {
        const avatar = await voicedAvatar(this, exhibitId, avatarId);
        if ("refused" in avatar)
            return { type: "refused" as const, reason: avatar.refused };

        const visitor = this.userId
            ? `user:${this.userId.toLowerCase()}`
            : attemptClientKey(this.req as any);
        if (!(await reserveAvatarChatMessage(exhibitId, visitor)))
            return { type: "refused" as const, reason: "busy" };

        const result = await requestVoiceSession(avatar);
        if (result.ok === false)
            return { type: "refused" as const, reason: result.reason };
        return { type: "session" as const, ...result.value };
    },
});

/**
 * What one spoken response cost, passed on to the console so the owner's
 * usage includes conversations in the space. The count comes from the
 * model's own report in the visitor's browser.
 */
export const avatarVoiceUsage = proc({
    cors: true,
    auth: false,

    schema: z.object({
        ...ids,
        tokens: z.number().int().min(1).max(200_000),
    }),

    async handler({ exhibitId, avatarId, tokens }) {
        const avatar = await voicedAvatar(this, exhibitId, avatarId);
        if ("refused" in avatar) return { ok: false };
        return { ok: await reportVoiceUsage({ ...avatar, tokens }) };
    },
});

/**
 * Not found, All apis are accessible from index file
 */
export default NoApi;
