/**
 * AI bots: characters their owners make in the AI bots dashboard.
 * Storage: `aiBots/{botId}` = `{ owner, ...fields, createdAt, updatedAt }`,
 * read and written only here with the Admin SDK (owners are lower case);
 * Firestore security rules must not let clients read it.
 *
 * Server only.
 */
import { randomBytes } from "crypto";
import { db } from "@utils/firebaseAdmin";
import {
    AI_BOT_LIMITS,
    AiBot,
    AiBotFields,
    DEFAULT_BOT_FIELDS,
    isBotId,
    normalizeBotFields,
} from "@features/ai-avatar/aiBot";
import { deleteBotKnowledge } from "./botKnowledge";

export const BOTS_COLLECTION = "aiBots";

const bots = () => db.collection(BOTS_COLLECTION);
const owner = (userId: string) => userId.toLowerCase();

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

export function newBotId(): string {
    const bytes = randomBytes(16);
    let id = "bot_";
    for (const b of bytes) id += ALPHABET[b % ALPHABET.length];
    return id;
}

export interface StoredBot extends AiBot {
    owner: string;
}

function fromDoc(id: string, data: any): StoredBot {
    return {
        id,
        owner: String(data?.owner ?? ""),
        ...normalizeBotFields(data),
        createdAt: Number(data?.createdAt) || 0,
        updatedAt: Number(data?.updatedAt) || 0,
    };
}

/** Without its owner: what the owner's browser gets. */
export function publicBot({ owner: _owner, ...bot }: StoredBot): AiBot {
    return bot;
}

export async function getBot(botId: string): Promise<StoredBot | null> {
    if (!isBotId(botId)) return null;
    const doc = await bots().doc(botId).get();
    return doc.exists ? fromDoc(doc.id, doc.data()) : null;
}

/** An account's bots, newest first. */
export async function listBots(userId: string): Promise<StoredBot[]> {
    const snap = await bots().where("owner", "==", owner(userId)).get();
    return snap.docs
        .map((doc) => fromDoc(doc.id, doc.data()))
        .sort((a, b) => b.createdAt - a.createdAt);
}

/** A bot only its owner may change. */
async function ownBot(userId: string, botId: string) {
    const bot = await getBot(botId);
    if (!bot || bot.owner !== owner(userId)) throw new Error("Bot not found");
    return bot;
}

export async function createBot(
    userId: string,
    fields: Partial<AiBotFields> = {}
): Promise<StoredBot | null> {
    const count = await bots()
        .where("owner", "==", owner(userId))
        .count()
        .get();
    if (count.data().count >= AI_BOT_LIMITS.bots) return null;
    const now = Date.now();
    const id = newBotId();
    const data = {
        owner: owner(userId),
        ...normalizeBotFields({ ...DEFAULT_BOT_FIELDS, ...fields }),
        createdAt: now,
        updatedAt: now,
    };
    await bots().doc(id).set(data);
    return fromDoc(id, data);
}

export async function updateBot(
    userId: string,
    botId: string,
    fields: Partial<AiBotFields>
): Promise<StoredBot> {
    const bot = await ownBot(userId, botId);
    const next = normalizeBotFields({ ...bot, ...fields });
    const updatedAt = Date.now();
    await bots()
        .doc(botId)
        .update({ ...next, updatedAt });
    return { ...bot, ...next, updatedAt };
}

export async function deleteBot(userId: string, botId: string) {
    await ownBot(userId, botId);
    await deleteBotKnowledge(botId);
    await bots().doc(botId).delete();
}

/** Throws unless the account owns the bot. */
export async function assertOwnBot(userId: string, botId: string) {
    await ownBot(userId, botId);
}
