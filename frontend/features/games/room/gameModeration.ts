/**
 * A game room's moderator commands, as the page sends and reads them. They
 * ride the room's chat channel in the same envelope a space uses
 * (MultiplayerProvider's RTM commands), so one moderator command means the
 * same in a gallery and in a game.
 *
 * The room's server relays these from moderators only
 * (multiplayer/src/rooms/cyber/events/ChatEventsHandler.ts). The page checks
 * the sender again against the room's own player list, whose moderator flag
 * only the server sets: a command from anyone else is dropped here too.
 */
export const ROOM_COMMAND = "RTM_COMMAND";
/** Remove one visitor. `{ sessionId, userId }`. */
export const KICK_COMMAND = "KICK_COMMAND";
/** Turn one visitor's microphone off. `{ sessionId, action }`. */
export const VOICE_STATE_COMMAND = "ADMIN_SET_USER_VOICE_STATE";
export const MUTE_MIC = "MUTE_MIC";

export type RoomCommand = { type: string; data: Record<string, unknown> };

export const roomCommand = (type: string, data: Record<string, unknown>) => ({
    type: ROOM_COMMAND,
    command: { type, data },
});

/**
 * The command in a chat-channel or chat-peer payload, or null. A payload
 * may arrive JSON-encoded (a space sends peer commands as text): read as
 * many layers as the server does.
 */
export function readRoomCommand(value: unknown): RoomCommand | null {
    let payload: any = value;
    for (let n = 0; typeof payload === "string" && n < 3; n++) {
        try {
            payload = JSON.parse(payload);
        } catch {
            return null;
        }
    }
    const command = payload?.type === ROOM_COMMAND ? payload.command : null;
    if (!command || typeof command.type !== "string" || !command.type)
        return null;
    const data = command.data;
    return {
        type: command.type,
        data: data && typeof data === "object" ? data : {},
    };
}

/** What a moderator's command asks of this visitor, if anything. */
export function commandForVisitor(
    command: RoomCommand,
    self: { sessionId: string; userId: string; moderator: boolean }
): "removed" | "muted" | null {
    const { sessionId, userId } = command.data;
    const named =
        (typeof sessionId === "string" && sessionId === self.sessionId) ||
        // A space names the account; a session is exact.
        (sessionId === undefined &&
            typeof userId === "string" &&
            !!userId &&
            userId === self.userId);
    if (!named) return null;
    // Moderators don't remove or mute each other, as in a space.
    if (self.moderator) return null;
    if (command.type === KICK_COMMAND) return "removed";
    if (
        command.type === VOICE_STATE_COMMAND &&
        command.data.action === MUTE_MIC
    )
        return "muted";
    return null;
}
