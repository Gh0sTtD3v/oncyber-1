/**
 * AI bots' knowledge files, as text. Storage:
 * `aiBotKnowledge/{botId}/files/{fileId}` = `{ name, chars, text,
 * createdAt }`, read and written only here with the Admin SDK; Firestore
 * security rules must not let clients read it.
 *
 * Server only.
 */
import { db } from "@utils/firebaseAdmin";
import {
    KNOWLEDGE_LIMITS,
    knowledgeName,
    knowledgeText,
} from "@features/ai-avatar/knowledge";

export const KNOWLEDGE_COLLECTION = "aiBotKnowledge";

export interface KnowledgeFile {
    id: string;
    name: string;
    chars: number;
    createdAt: number;
}

const files = (botId: string) =>
    db.collection(KNOWLEDGE_COLLECTION).doc(botId).collection("files");

async function all(botId: string) {
    const snap = await files(botId).orderBy("createdAt").get();
    return snap.docs.map((doc) => ({ id: doc.id, ...(doc.data() as any) }));
}

/** The files, without their text: what Studio lists. */
export async function listKnowledge(botId: string): Promise<KnowledgeFile[]> {
    return (await all(botId)).map((f) => ({
        id: f.id,
        name: f.name,
        chars: f.chars,
        createdAt: f.createdAt,
    }));
}

/** The files with their text, oldest first: what a session uses. */
export async function knowledgeFiles(
    botId: string
): Promise<Array<{ name: string; text: string }>> {
    return (await all(botId)).map((f) => ({
        name: f.name,
        text: typeof f.text === "string" ? f.text : "",
    }));
}

export type AddResult =
    | { type: "ok"; file: KnowledgeFile }
    | { type: "empty" }
    | { type: "full" };

export async function addKnowledge(
    botId: string,
    { name, text }: { name: unknown; text: unknown }
): Promise<AddResult> {
    const clean = knowledgeText(text);
    if (!clean) return { type: "empty" };
    const existing = await files(botId).count().get();
    if (existing.data().count >= KNOWLEDGE_LIMITS.files)
        return { type: "full" };
    const file = {
        name: knowledgeName(name),
        chars: clean.length,
        text: clean,
        createdAt: Date.now(),
    };
    const doc = await files(botId).add(file);
    return {
        type: "ok",
        file: {
            id: doc.id,
            name: file.name,
            chars: file.chars,
            createdAt: file.createdAt,
        },
    };
}

export async function removeKnowledge(botId: string, fileId: string) {
    await files(botId).doc(fileId).delete();
}

/** All of a bot's files (when the bot is deleted). */
export async function deleteBotKnowledge(botId: string) {
    const snap = await files(botId).get();
    await Promise.all(snap.docs.map((doc) => doc.ref.delete()));
}
