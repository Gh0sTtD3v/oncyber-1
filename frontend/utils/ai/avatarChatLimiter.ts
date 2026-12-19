/**
 * A limit on messages to AI avatars, shared by every server instance: the
 * counters live in Firestore (`aiAvatarChatCounters`), written only here with
 * the Admin SDK. Firestore security rules must not let clients read or write
 * this collection. Same fixed-window scheme as utils/worldPassword/attempts.
 *
 * Each message counts in three windows, all checked before the model is
 * asked (so parallel requests cannot slip past):
 * - one visitor in one space: 30 per 10 minutes;
 * - one visitor across all spaces: 120 per hour;
 * - one space, all visitors together: 600 per hour.
 * A visitor is their account when signed in, otherwise their address.
 *
 * Server only.
 */
import { createHash } from "crypto";
import { db } from "@utils/firebaseAdmin";

export const CHAT_COUNTERS_COLLECTION = "aiAvatarChatCounters";

export const AVATAR_CHAT_LIMITS = {
    visitorSpace: { max: 30, windowMs: 10 * 60 * 1000 },
    visitor: { max: 120, windowMs: 60 * 60 * 1000 },
    space: { max: 600, windowMs: 60 * 60 * 1000 },
} as const;

type Scope = keyof typeof AVATAR_CHAT_LIMITS;

const SCOPES = Object.keys(AVATAR_CHAT_LIMITS) as Scope[];

interface Counter {
    count: number;
    windowStart: number;
    expiresAt?: Date;
}

export type ChatLimiter = (
    exhibitId: string,
    visitor: string
) => Promise<boolean>;

function counterKey(scope: Scope, exhibitId: string, visitor: string) {
    const parts =
        scope === "visitorSpace"
            ? [exhibitId, visitor]
            : scope === "visitor"
            ? ["", visitor]
            : [exhibitId, ""];
    return createHash("sha256")
        .update(`${scope}\n${parts.join("\n")}`)
        .digest("hex")
        .slice(0, 40);
}

/** Whether a counter's window is still open at `now`. */
export function isLive(
    counter: Counter | undefined,
    now: number,
    scope: Scope
) {
    return (
        !!counter &&
        typeof counter.count === "number" &&
        typeof counter.windowStart === "number" &&
        now - counter.windowStart < AVATAR_CHAT_LIMITS[scope].windowMs
    );
}

export function createFirestoreChatLimiter(
    clock: () => number = () => Date.now()
): ChatLimiter {
    return async (exhibitId, visitor) => {
        const refs = SCOPES.map((scope) =>
            db
                .collection(CHAT_COUNTERS_COLLECTION)
                .doc(counterKey(scope, exhibitId, visitor))
        );
        return db.runTransaction(async (transaction) => {
            const docs = await transaction.getAll(...refs);
            const now = clock();
            const counters = docs.map(
                (doc) =>
                    (doc?.exists ? doc.data() : undefined) as
                        | Counter
                        | undefined
            );
            const full = SCOPES.some(
                (scope, i) =>
                    isLive(counters[i], now, scope) &&
                    counters[i].count >= AVATAR_CHAT_LIMITS[scope].max
            );
            if (full) return false;
            SCOPES.forEach((scope, i) => {
                const current = counters[i];
                const next: Counter = isLive(current, now, scope)
                    ? { ...current, count: current.count + 1 }
                    : { count: 1, windowStart: now };
                next.expiresAt = new Date(
                    next.windowStart + AVATAR_CHAT_LIMITS[scope].windowMs
                );
                transaction.set(refs[i], next);
            });
            return true;
        });
    };
}

let limiter: ChatLimiter = createFirestoreChatLimiter();

/** Counts one message; false when a limit is reached. */
export const reserveAvatarChatMessage: ChatLimiter = (exhibitId, visitor) =>
    limiter(exhibitId, visitor);

/** Tests only. Returns the limiter it replaced. */
export function setAvatarChatLimiter(next: ChatLimiter): ChatLimiter {
    const previous = limiter;
    limiter = next;
    return previous;
}
