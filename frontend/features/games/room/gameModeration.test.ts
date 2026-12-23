import {
    KICK_COMMAND,
    MUTE_MIC,
    VOICE_STATE_COMMAND,
    commandForVisitor,
    readRoomCommand,
    roomCommand,
} from "./gameModeration";

const me = { sessionId: "s1", userId: "0xme", moderator: false };

it("reads a command from the envelope a space sends, text or object", () => {
    const sent = roomCommand(KICK_COMMAND, { sessionId: "s1" });
    expect(readRoomCommand(sent)).toEqual({
        type: KICK_COMMAND,
        data: { sessionId: "s1" },
    });
    expect(readRoomCommand(JSON.stringify(sent))?.type).toBe(KICK_COMMAND);
    expect(readRoomCommand(JSON.stringify(JSON.stringify(sent)))?.type).toBe(
        KICK_COMMAND
    );
    for (const not of [
        null,
        "hello",
        "{",
        { type: "MESSAGE", message: "hi" },
        { type: "RTM_COMMAND" },
        { type: "RTM_COMMAND", command: { type: 4 } },
    ])
        expect(readRoomCommand(not)).toBeNull();
    expect(
        readRoomCommand({ type: "RTM_COMMAND", command: { type: "X" } })
    ).toEqual({ type: "X", data: {} });
});

it("acts only on a command that names this visitor", () => {
    const kick = (data: Record<string, unknown>) =>
        commandForVisitor({ type: KICK_COMMAND, data }, me);
    expect(kick({ sessionId: "s1" })).toBe("removed");
    expect(kick({ sessionId: "s2" })).toBeNull();
    // A space's kick names the account.
    expect(kick({ userId: "0xme" })).toBe("removed");
    expect(kick({ userId: "0xother" })).toBeNull();
    // A session that isn't ours wins over a matching account.
    expect(kick({ sessionId: "s2", userId: "0xme" })).toBeNull();
    expect(kick({})).toBeNull();
    expect(kick({ userId: "" })).toBeNull();
});

it("mutes on the moderator's mute, and never touches a moderator", () => {
    const mute = { sessionId: "s1", action: MUTE_MIC };
    expect(
        commandForVisitor({ type: VOICE_STATE_COMMAND, data: mute }, me)
    ).toBe("muted");
    expect(
        commandForVisitor(
            {
                type: VOICE_STATE_COMMAND,
                data: { sessionId: "s1", action: "STOP_SHARED_STREAM" },
            },
            me
        )
    ).toBeNull();
    const moderator = { ...me, moderator: true };
    expect(
        commandForVisitor({ type: VOICE_STATE_COMMAND, data: mute }, moderator)
    ).toBeNull();
    expect(
        commandForVisitor(
            { type: KICK_COMMAND, data: { sessionId: "s1" } },
            moderator
        )
    ).toBeNull();
    expect(
        commandForVisitor({ type: "SUMMON_COMMAND", data: mute }, me)
    ).toBeNull();
});
