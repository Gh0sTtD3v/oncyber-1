import type { parkWorker } from "./parkCast";
import type { ConversationSocial } from "@features/lobby/LobbyChat";

export type Worker = NonNullable<ReturnType<typeof parkWorker>>;

/** Only an explicit vocative at the start of a locally authored message.
 * Never infer from an incoming line, someone else's DM, a mention in
 * passing, or a name shared by another real visitor in this room. */
export function addressesWorker(
    text: string,
    worker: Worker,
    players: ConversationSocial["players"]
) {
    const name = worker.name.toLowerCase();
    if (
        players.some(
            (p) => p.name.trim().replace(/^@/, "").toLowerCase() === name
        )
    )
        return false;
    const line = text.trim().toLowerCase();
    const addressed = line.match(
        /^(?:(?:hey|hello|hi|moin|hallo|hola|bonjour|salut|excuse me)[,!]?\s+)?(@?)(\p{L}+)(.*)$/u
    );
    if (!addressed || addressed[2] !== name) return false;
    const suffix = addressed[3];
    if (suffix && !/^[\s,:!?.—-]/.test(suffix)) return false;
    return (
        !!addressed[1] ||
        !suffix.trim() ||
        /^[,:!?.—-]/.test(suffix) ||
        /^\s+(?:can|could|would|will|do|did|are|have) you\b|^\s+(?:where|what|why|how|which|when|please|tell me|show me|help)\b/.test(
            suffix
        )
    );
}
