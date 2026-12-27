import { z } from "zod";

import { proc, NoApi } from "@utils/rpc/server";
import {
    checkOpenAiKey,
    clearUserOpenAiKey,
    looksLikeOpenAiKey,
    setUserOpenAiKey,
    userOpenAiKeyHint,
} from "@utils/ai/userOpenAiKey";
import {
    assertOwnBot,
    createBot,
    deleteBot as removeBot,
    listBots,
    publicBot,
    updateBot,
} from "@utils/ai/aiBots";
import {
    addKnowledge,
    listKnowledge,
    removeKnowledge,
} from "@utils/ai/botKnowledge";
import { AI_BOT_LIMITS, BOT_ID_PATTERN } from "@features/ai-avatar/aiBot";
import { KNOWLEDGE_LIMITS } from "@features/ai-avatar/knowledge";

/**
 * The AI bots dashboard: a signed-in account's own OpenAI key, bots and
 * their knowledge files. Every call acts only on the caller's own account.
 */

const botId = z.string().regex(BOT_ID_PATTERN);

const fields = z
    .object({
        name: z.string().max(AI_BOT_LIMITS.name * 2),
        instructions: z.string().max(AI_BOT_LIMITS.instructions * 2),
        voice: z.string().max(20),
        nameGated: z.boolean(),
        altSpellings: z.union([
            z.string().max(1000),
            z.array(z.string().max(100)).max(50),
        ]),
        picture: z.string().max(300),
    })
    .partial();

/** Whether the account has an OpenAI key, set it, or remove it. Only a hint comes back. */
export const myOpenAiKey = proc({
    cors: true,
    auth: true,

    schema: z.object({
        action: z.enum(["status", "set", "clear"]),
        key: z.string().max(400).optional(),
    }),

    async handler({ action, key }) {
        const userId = this.userId;
        if (action === "set") {
            const value = key?.trim();
            if (!looksLikeOpenAiKey(value))
                return { type: "invalid" as const, hint: null };
            const check = await checkOpenAiKey(value);
            if (check !== "ok") return { type: check, hint: null };
            const hint = await setUserOpenAiKey(userId, value);
            return { type: "ok" as const, hint };
        }
        if (action === "clear") {
            await clearUserOpenAiKey(userId);
            return { type: "ok" as const, hint: null };
        }
        return { type: "ok" as const, hint: await userOpenAiKeyHint(userId) };
    },
});

/** The account's bots, newest first (Studio's bot menu lists these). */
export const myBots = proc({
    cors: true,
    auth: true,

    schema: z.object({}),

    async handler() {
        const bots = await listBots(this.userId);
        return { bots: bots.map(publicBot) };
    },
});

/** Creates a bot (no ID) or changes one of the account's own. */
export const saveBot = proc({
    cors: true,
    auth: true,

    schema: z.object({ botId: botId.optional(), fields }),

    async handler({ botId, fields }) {
        if (!botId) {
            const bot = await createBot(this.userId, fields as any);
            if (!bot) return { type: "full" as const, bot: null };
            return { type: "ok" as const, bot: publicBot(bot) };
        }
        const bot = await updateBot(this.userId, botId, fields as any);
        return { type: "ok" as const, bot: publicBot(bot) };
    },
});

/** Deletes one of the account's own bots, with its files. */
export const deleteBot = proc({
    cors: true,
    auth: true,

    schema: z.object({ botId }),

    async handler({ botId }) {
        await removeBot(this.userId, botId);
        return { ok: true };
    },
});

/**
 * A bot's knowledge files (as text). Listing returns names and sizes,
 * never the text.
 */
export const botKnowledge = proc({
    cors: true,
    auth: true,

    schema: z.object({
        botId,
        action: z.enum(["list", "add", "remove"]),
        name: z.string().max(400).optional(),
        // Generous: the server cuts to the limit.
        text: z
            .string()
            .max(KNOWLEDGE_LIMITS.fileChars * 2)
            .optional(),
        fileId: z
            .string()
            .max(64)
            .regex(/^[A-Za-z0-9]+$/)
            .optional(),
    }),

    async handler({ botId, action, name, text, fileId }) {
        await assertOwnBot(this.userId, botId);
        if (action === "add") {
            const result = await addKnowledge(botId, { name, text });
            if (result.type !== "ok") return { type: result.type, files: [] };
        }
        if (action === "remove" && fileId) await removeKnowledge(botId, fileId);
        return { type: "ok" as const, files: await listKnowledge(botId) };
    },
});

/**
 * Not found, All apis are accessible from index file
 */
export default NoApi;
