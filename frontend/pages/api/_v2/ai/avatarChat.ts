import { z } from "zod";
import { Configuration, OpenAIApi } from "openai";

import { proc, NoApi } from "@utils/rpc/server";
import { getExhibitById } from "pages/api/exhibit";
import { attemptClientKey } from "@utils/worldPassword/attempts";
import { reserveAvatarChatMessage } from "@utils/ai/avatarChatLimiter";
import {
    AI_AVATAR_LIMITS,
    aiAvatarName,
    normalizeAiAvatar,
} from "@features/ai-avatar/aiAvatarSettings";
import {
    artworkFacts,
    buildSystemPrompt,
    parseAvatarReply,
    trimHistory,
} from "@features/ai-avatar/avatarChatPrompt";
import { avatarChatAccess } from "@features/ai-avatar/avatarChatAccess";

/** Model for avatar conversations; server-only `AI_AVATAR_MODEL` overrides. */
const DEFAULT_MODEL = "gpt-4o-mini";

let client: OpenAIApi | null = null;
function modelClient() {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) return null;
    client ??= new OpenAIApi(new Configuration({ apiKey }));
    return client;
}

/**
 * A visitor's message to an AI avatar, answered in character. The persona,
 * the guest rule and the artworks it may talk about are read from the saved
 * space, never from the request; the request only names the avatar and
 * carries the conversation.
 */
export const avatarChat = proc({
    cors: true,
    // Signed-out visitors are allowed when the avatar allows guests.
    auth: false,

    schema: z.object({
        exhibitId: z.string().min(1).max(128),
        avatarId: z.string().min(1).max(128),
        messages: z
            .array(
                z.object({
                    role: z.enum(["visitor", "avatar"]),
                    text: z.string().max(AI_AVATAR_LIMITS.message * 2),
                })
            )
            .min(1)
            .max(AI_AVATAR_LIMITS.history * 2),
    }),

    async handler({ exhibitId, avatarId, messages }) {
        const exhibit = await getExhibitById(exhibitId);
        const avatar = (exhibit?.artworks as any)?.[avatarId]?.data;
        if (!exhibit || !avatar) throw new Error("Avatar not found");

        const settings = normalizeAiAvatar(avatar.ai);
        const access = avatarChatAccess({
            exhibit,
            settings,
            userId: this.userId,
        });
        if (access !== "ok")
            return { type: "refused" as const, reason: access };

        const history = trimHistory(messages);
        if (history[history.length - 1]?.role !== "visitor") {
            throw new Error("The last message must be the visitor's");
        }

        const openai = modelClient();
        if (!openai) return { type: "refused" as const, reason: "unavailable" };

        const visitor = this.userId
            ? `user:${this.userId.toLowerCase()}`
            : attemptClientKey(this.req as any);
        if (!(await reserveAvatarChatMessage(exhibitId, visitor))) {
            return { type: "refused" as const, reason: "busy" };
        }

        const artworks = artworkFacts(exhibit.artworks as any, avatarId);
        const system = buildSystemPrompt({
            name: aiAvatarName(avatar),
            settings,
            spaceTitle: (exhibit as any).info?.title,
            artworks,
        });

        const completion = await openai.createChatCompletion({
            model: process.env.AI_AVATAR_MODEL || DEFAULT_MODEL,
            temperature: 0.7,
            max_tokens: 300,
            // JSON answers; the parser also copes with plain text.
            response_format: { type: "json_object" },
            messages: [
                { role: "system", content: system },
                ...history.map((m) => ({
                    role: m.role === "visitor" ? "user" : "assistant",
                    content: m.text,
                })),
            ],
        } as any);

        const answer = parseAvatarReply(
            completion.data.choices?.[0]?.message?.content,
            { guide: settings.guide, artworkIds: artworks.map((a) => a.id) }
        );
        return { type: "reply" as const, ...answer };
    },
});

/**
 * Not found, All apis are accessible from index file
 */
export default NoApi;
