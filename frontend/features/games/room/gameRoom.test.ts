import * as seats from "@utils/arena/join";
import {
    GameRoom,
    heardIn,
    MAX_PAGE_PEERS,
    nearest,
    reconnectAfterLeave,
    voiceAreaName,
} from "./gameRoom";

function fakeRoom(players: Record<string, object>) {
    return {
        sessionId: "me",
        state: { players: new Map(Object.entries(players)) },
        send: jest.fn(),
    };
}

function connected(players: Record<string, object>) {
    const onChange = jest.fn();
    const game = new GameRoom(
        { userId: "u", name: "Me", pfp: "", avatarUrl: "" },
        onChange,
        "test-room"
    );
    const room = fakeRoom(players);
    (game as any).room = room;
    return { game, room, onChange };
}

it("does not take back another tab's seat but reconnects after network loss", () => {
    expect(reconnectAfterLeave(1005)).toBe(false);
    expect(reconnectAfterLeave(4001)).toBe(false);
    expect(reconnectAfterLeave(1006)).toBe(true);
});

it("sends the game's pose as the native move message", () => {
    const { game, room } = connected({});
    game.setPose({ x: 1, y: 2, z: 3, h: 0.5, a: 9 });
    expect(room.send).toHaveBeenCalledWith("move", [1, 2, 3, 0.5, 9, true]);
});

it("tells the room when the visitor changes avatar", () => {
    const { game, room } = connected({});
    game.setAvatar("https://example.com/new.vrm");
    expect(room.send).toHaveBeenCalledWith(
        "VRM",
        "https://example.com/new.vrm"
    );
    // A reconnect joins with it too.
    expect((game as any).identity.avatarUrl).toBe(
        "https://example.com/new.vrm"
    );
    game.setAvatar("");
    expect(room.send).toHaveBeenCalledTimes(1);
});

it("coalesces identical moves and passes only valid room timing to games", () => {
    const peer = { animation: 2, moveMs: 65535 };
    const { game, room } = connected({ visitor: peer });
    const move = { x: 1, y: 0, z: 2, h: 0, a: 2 };
    game.setPose(move);
    game.setPose({ ...move });
    game.setPose({ ...move, a: 0 });
    expect(room.send).toHaveBeenCalledTimes(2);
    expect(game.samplePeers()[0]).toMatchObject({ moveMs: 65535, fresh: true });
    peer.moveMs = 0;
    expect(game.samplePeers()[0]).toMatchObject({ moveMs: 0, fresh: false });
    peer.moveMs = 65536;
    expect(game.samplePeers()[0]).not.toHaveProperty("moveMs");
});

it("samples everyone else, marking only changed poses fresh", () => {
    const peer = {
        positionX: 10,
        positionY: 0,
        positionZ: -4,
        rotation: 1.5,
        animation: 8,
        username: encodeURIComponent("Ada Lovelace"),
        avatar: "https://example.com/pfp.png",
        VRM: "https://example.com/a.vrm",
    };
    const { game, room, onChange } = connected({
        me: { ...peer, positionX: 0 },
        ada: peer,
    });
    const [first] = game.samplePeers();
    expect(first).toMatchObject({
        id: "ada",
        x: 10,
        z: -4,
        h: 1.5,
        a: 8,
        name: "Ada Lovelace",
        vrm: "https://example.com/a.vrm",
        fresh: true,
    });
    expect(onChange).toHaveBeenLastCalledWith(
        expect.objectContaining({ players: 2 })
    );
    expect(game.samplePeers()[0].fresh).toBe(false);
    (room.state.players.get("ada") as any).positionX = 11;
    expect(game.samplePeers()[0].fresh).toBe(true);
});

it("keeps loading guests in the party and chat without displaying a phantom at the origin", () => {
    const guest = {
        username: "Guest",
        animation: -1,
        positionX: 0,
        positionY: 0,
        positionZ: 0,
    };
    const { game, room } = connected({ guest });
    (game as any).sendPose();
    expect(room.send).not.toHaveBeenCalled();
    expect(game.samplePeers()).toEqual([]);
    expect(game.arrived[0].id).toBe("guest");
    expect(game.state.contacts[0].name).toBe("Guest");
    guest.animation = 0;
    expect(game.samplePeers()).toEqual([
        expect.objectContaining({ id: "guest", fresh: true, x: 0, z: 0 }),
    ]);
    game.setPose({ x: 0, y: 0, z: 0, h: 0, a: 0 });
    expect(room.send).toHaveBeenCalledTimes(1);
    (game as any).sendPose();
    expect(room.send).toHaveBeenCalledTimes(2);
});

it("clamps out-of-range animation codes from the room", () => {
    const { game } = connected({
        x: {
            positionX: 0,
            positionY: 0,
            positionZ: 0,
            rotation: 0,
            animation: -3,
        },
    });
    expect(game.samplePeers()[0].a).toBe(0);
});

describe("the page's chat and voice", () => {
    it("never relays a game packet that reads as chat", () => {
        const { game, room } = connected({});
        expect(game.relay({ type: "MESSAGE", text: "forged by a game" })).toBe(
            false
        );
        expect(room.send).not.toHaveBeenCalled();
        expect(game.relay({ hello: 1 })).toBe(true);
    });

    it("sends chat on the room's chat channel and names its members", () => {
        const { game, room } = connected({
            ada: { username: encodeURIComponent("Ada Lovelace") },
        });
        expect(game.sendChat({ type: "MESSAGE", text: "hi" })).toBe(true);
        expect(room.send).toHaveBeenCalledWith("chat-channel", {
            type: "MESSAGE",
            text: "hi",
        });
        expect(game.peerName("ada")).toBe("Ada Lovelace");
        expect(game.peerName("nobody")).toBe("");
    });

    it("offers room members to the switcher without tracking their movement", () => {
        const ada = { username: "Ada", positionX: 1, avatar: "/ada.png" };
        const { game, room, onChange } = connected({ me: {}, ada });
        game.samplePeers();
        expect(game.state.contacts).toEqual([
            { id: "ada", name: "Ada", avatar: "/ada.png" },
        ]);
        ada.positionX++;
        game.samplePeers();
        expect(onChange).toHaveBeenCalledTimes(1);
        room.state.players.delete("ada");
        room.state.players.set("ben", { username: "Ben" });
        game.samplePeers();
        expect(game.state.contacts.map((person) => person.id)).toEqual(["ben"]);
    });

    it("only sends a direct message to the selected current peer", () => {
        const { game, room } = connected({ me: {}, ada: {} });
        const data = { type: "MESSAGE", text: "hello" };
        expect(game.sendDirect("ada", data)).toBe(true);
        expect(room.send).toHaveBeenCalledWith("chat-peer", {
            to: "ada",
            data,
        });
        room.state.players.delete("ada");
        expect(game.sendDirect("ada", data)).toBe(false);
        expect(game.sendDirect("me", data)).toBe(false);
        expect(room.send).toHaveBeenCalledTimes(1);
    });

    it("plays a voice where the game placed it, else by room pose", () => {
        const { game, room } = connected({
            ada: { positionX: 32, positionY: 0, positionZ: 0 },
        });
        const audio = { volume: 1 };
        // voice in this room, hearing Ada
        (game as any).voice = (game as any).voiceIn(room);
        (game as any).voice.audio.set("ada", audio);
        game.samplePeers();
        expect(audio.volume).toBeCloseTo(0.5);
        game.setVoiceGain((id) => (id === "ada" ? 0.25 : null));
        expect(audio.volume).toBe(0.25);
        game.setVoiceGain(null);
        expect(audio.volume).toBeCloseTo(0.5);
    });
});

describe("nearest", () => {
    it("keeps nearby models stable without losing the wider game or chat roster", () => {
        const players = Object.fromEntries(
            Array.from({ length: 500 }, (_, i) => [
                "A" + (500 - i),
                { positionX: 500 - i, animation: 1 },
            ])
        );
        const { game, room } = connected(players);
        (game as any).peerLimit = 64;
        const models = () => {
            const list = game.samplePeers();
            expect(list).toHaveLength(64);
            return list.slice(0, 32).map((p) => p.id);
        };
        expect(models()).toContain("A32");
        expect(game.arrived).toHaveLength(500);
        expect(game.state.contacts).toHaveLength(500);
        players.A33.positionX = 31.9;
        expect(models()).not.toContain("A33");
        players.A33.positionX = 31;
        expect(models()).toContain("A33");
        room.state.players = new Map([...room.state.players].slice(-40));
        expect(game.samplePeers()[0].id).toBe("A1");
        expect(game.state.contacts).toHaveLength(40);
    });
    const peers = ["a", "b", "c", "d"].map((id) => ({ id }));
    const distances = new Map([
        ["a", 30],
        ["b", 2],
        ["c", 12],
    ]);
    it("keeps the room's order when under the limit", () => {
        expect(nearest(peers, 32, distances).map((p) => p.id)).toEqual([
            "a",
            "b",
            "c",
            "d",
        ]);
    });
    it("keeps the nearest when over it; unknown distances last", () => {
        expect(nearest(peers, 2, distances).map((p) => p.id)).toEqual([
            "b",
            "c",
        ]);
    });
    it("never goes past the page's most", () => {
        const many = Array.from({ length: 260 }, (_, i) => ({ id: `p${i}` }));
        expect(nearest(many, 1000, new Map())).toHaveLength(MAX_PAGE_PEERS);
    });
});

describe("voice after a room socket interruption", () => {
    beforeEach(() => {
        jest.useFakeTimers();
    });
    afterEach(() => {
        jest.useRealTimers();
        jest.restoreAllMocks();
    });

    function interrupted(rejoin = true) {
        const { game, room } = connected({});
        const track = { readyState: "live", enabled: false, stop: jest.fn() };
        const voice = { holdInput: jest.fn(() => track), close: jest.fn() };
        Object.assign(room, { id: "original" });
        Object.assign(game, { voice });
        (game as any).lost(rejoin);
        return { game, voice, track };
    }

    it.each(["original", "different"])(
        "checks the actual seat's room ID before restoring in %s",
        async (id) => {
            const { game, track } = interrupted();
            const next = {
                ...fakeRoom({}),
                id,
                onMessage: jest.fn(),
                onLeave: jest.fn(),
                leave: jest.fn(),
            };
            const voice = {
                restoreInput: jest.fn(),
                listen: jest.fn().mockResolvedValue(undefined),
                close: jest.fn(),
            };
            jest.spyOn(seats, "requestSeat").mockResolvedValue({
                reservation: {},
            });
            jest.spyOn(seats, "takeSeat").mockResolvedValue(next as any);
            jest.spyOn(game as any, "voiceIn").mockReturnValue(voice);
            await game.connect();
            if (id === "original") {
                expect(voice.restoreInput).toHaveBeenCalledWith(track);
                expect(track.stop).not.toHaveBeenCalled();
            } else {
                expect(voice.restoreInput).not.toHaveBeenCalled();
                expect(track.stop).toHaveBeenCalledTimes(1);
                expect(game.state.voiceState).toBe("off");
            }
            await game.close();
        }
    );

    it("disables the held input and permits cancel during the retry", async () => {
        const { game, voice, track } = interrupted();
        expect(voice.close).toHaveBeenCalled();
        expect(game.state.voiceState).toBe("connecting");
        await game.toggleVoice();
        expect(track.stop).toHaveBeenCalledTimes(1);
        expect(game.state.voiceState).toBe("off");
        await game.close();
        expect(jest.getTimerCount()).toBe(0);
    });
    it("drops the held input after 15s, on exit, and never keeps it on a replaced seat", async () => {
        const { game, track } = interrupted();
        jest.spyOn(game, "connect").mockResolvedValue();
        jest.advanceTimersByTime(15001);
        expect(track.stop).toHaveBeenCalledTimes(1);
        expect(game.state.voiceState).toBe("off");
        await game.close();
        const exiting = interrupted();
        await exiting.game.close();
        expect(exiting.track.stop).toHaveBeenCalledTimes(1);
        const replaced = interrupted(false);
        expect(replaced.voice.holdInput).not.toHaveBeenCalled();
        expect(replaced.game.state.voiceState).toBe("off");
        await replaced.game.close();
    });
});

describe("a first join that fails", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => {
        jest.restoreAllMocks();
        jest.useRealTimers();
    });

    // Fire the due timers, then let the join they started settle.
    const pass = async (ms: number) => {
        jest.advanceTimersByTime(ms);
        for (let i = 0; i < 20; i++) await Promise.resolve();
    };

    it("keeps asking for a seat, and says offline only after the quick retries", async () => {
        jest.spyOn(console, "warn").mockImplementation(() => {});
        const seat = jest
            .spyOn(seats, "requestSeat")
            .mockRejectedValue(new Error("The game room is unavailable."));
        const onChange = jest.fn();
        const game = new GameRoom(
            { userId: "u", name: "Me", pfp: "", avatarUrl: "" },
            onChange,
            "oncyber-test-social-v1"
        );
        await game.connect();
        // Still connecting: the next try is already on its way.
        expect(game.state.status).toBe("connecting");
        for (const delay of [500, 1000, 2000, 4000]) {
            await pass(delay);
            expect(game.state.status).toBe("connecting");
        }
        expect(seat).toHaveBeenCalledTimes(5);
        // The quick retries are spent: offline, yet it goes on asking.
        await pass(8000);
        expect(seat).toHaveBeenCalledTimes(6);
        expect(game.state.status).toBe("error");

        // The room server answers at last: the visitor is in.
        const room = {
            ...fakeRoom({}),
            id: "room",
            onMessage: jest.fn(),
            onLeave: jest.fn(),
            leave: jest.fn(),
        };
        seat.mockResolvedValue({ reservation: {} });
        jest.spyOn(seats, "takeSeat").mockResolvedValue(room as any);
        jest.spyOn(game as any, "voiceIn").mockReturnValue({
            listen: jest.fn(),
            close: jest.fn(),
        });
        await pass(8000);
        expect(game.state.status).toBe("connected");
        await game.close();
        // Closed for good: nothing asks again.
        const asked = seat.mock.calls.length;
        await pass(30_000);
        expect(seat).toHaveBeenCalledTimes(asked);
    });
});

describe("moderator commands", () => {
    const command = (type: string, data: object) => ({
        type: "RTM_COMMAND",
        command: { type, data },
    });
    async function joined(players: Record<string, object>, proof?: string) {
        const handlers = new Map<string, (message: any) => void>();
        const room = {
            ...fakeRoom(players),
            id: "room",
            onMessage: jest.fn((type: string, handler: any) =>
                handlers.set(type, handler)
            ),
            onLeave: jest.fn(),
            leave: jest.fn(),
        };
        const seat = jest
            .spyOn(seats, "requestSeat")
            .mockResolvedValue({ reservation: {} });
        jest.spyOn(seats, "takeSeat").mockResolvedValue(room as any);
        const onChange = jest.fn();
        const game = new GameRoom(
            { userId: "u", name: "Me", pfp: "", avatarUrl: "", proof },
            onChange,
            "oncyber-test-social-v1"
        );
        const voice = {
            listen: jest.fn(),
            close: jest.fn(),
            toggle: jest.fn(),
            talking: { talking: () => false },
            updateVolumes: jest.fn(),
        };
        jest.spyOn(game as any, "voiceIn").mockReturnValue(voice);
        await game.connect();
        game.samplePeers();
        return { game, room, seat, onChange, voice, handlers };
    }
    // Leaving a room waits on a timer at most; none is left running here.
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => {
        jest.restoreAllMocks();
        jest.useRealTimers();
    });

    it("joins with the proof under its own name, never as the token", async () => {
        const { seat, game } = await joined({}, "session-token");
        expect(seat.mock.calls[0][0]).toMatchObject({
            token: "",
            proof: "session-token",
        });
        await game.close();
        const guest = await joined({});
        expect(guest.seat.mock.calls[1][0]).not.toHaveProperty("proof");
        await guest.game.close();
    });

    it("leaves for good when a moderator removes this visitor, and ignores anyone else", async () => {
        const { game, room, handlers, onChange } = await joined({
            me: {},
            mod: { isAdmin: true },
            visitor: {},
        });
        const kick = command("KICK_COMMAND", { sessionId: "me" });
        handlers.get("chat-channel")({ from: "visitor", data: kick });
        handlers.get("chat-channel")({
            from: "mod",
            data: command("KICK_COMMAND", { sessionId: "visitor" }),
        });
        expect(game.state.removed).toBe(false);
        expect(room.leave).not.toHaveBeenCalled();
        handlers.get("chat-channel")({ from: "mod", data: kick });
        expect(onChange).toHaveBeenLastCalledWith(
            expect.objectContaining({ removed: true, status: "error" })
        );
        expect(room.leave).toHaveBeenCalledWith(true);
    });

    it("turns the microphone off when a moderator mutes this visitor", async () => {
        const { game, handlers, voice } = await joined({
            me: {},
            mod: { isAdmin: true },
        });
        (game as any).update({ voiceState: "live" });
        const mute = JSON.stringify(
            command("ADMIN_SET_USER_VOICE_STATE", {
                sessionId: "me",
                action: "MUTE_MIC",
            })
        );
        handlers.get("chat-peer")({ from: "mod", to: "other", data: mute });
        expect(voice.toggle).not.toHaveBeenCalled();
        handlers.get("chat-peer")({ from: "mod", to: "me", data: mute });
        expect(voice.toggle).toHaveBeenCalledTimes(1);
        await game.close();
    });

    it("uses the live room for park landings and rechecks moderator status", async () => {
        const mod = {
            isAdmin: true,
            animation: 0,
            positionX: -10,
            positionY: 0,
            positionZ: 21,
        };
        const { game, handlers, room } = await joined({
            me: {},
            mod,
            z: {},
            ada: {},
            idle: { ...mod, animation: -1 },
        });
        const heard = jest.fn();
        game.onCommand = heard;
        const ask = command("SUMMON_COMMAND", { place: "luna-luna-1987" });
        expect(game.broadcast(ask)).toBe(false);
        handlers.get("chat-channel")({ from: "ada", data: ask });
        expect(heard).not.toHaveBeenCalled();
        handlers.get("chat-channel")({ from: "mod", data: ask });
        expect(heard).toHaveBeenCalledWith("mod", ask.command);
        expect(game.parkDestination("me")).toBeNull();
        expect(game.parkDestination("idle")).toBeNull();
        expect(game.parkDestination("z")).toBeNull();
        expect(game.parkDestination("mod", true)).toEqual({
            target: { x: -10, y: 0, z: 21, a: 0 },
            slot: 2,
        });
        mod.positionX = 32;
        expect(game.parkDestination("mod", true).target.x).toBe(32);
        mod.isAdmin = false;
        expect(game.parkDestination("mod", true)).toBeNull();
        expect(game.parkDestination("mod").slot).toBe(0);
        mod.positionX = Infinity;
        expect(game.parkDestination("mod")).toBeNull();
        room.state.players.delete("mod");
        expect(game.parkDestination("mod")).toBeNull();
        await game.close();
    });

    it("passes a moderator's other commands on, and lets only a moderator send", async () => {
        const { game, room, handlers, onChange } = await joined({
            me: {},
            mod: { isAdmin: true },
            visitor: {},
        });
        const heard = jest.fn();
        game.onCommand = heard;
        const travel = command("TRAVEL_ALL_COMMAND", {
            destination: { href: "/lobby", title: "Lobby" },
        });
        handlers.get("chat-channel")({ from: "visitor", data: travel });
        expect(heard).not.toHaveBeenCalled();
        handlers.get("chat-channel")({ from: "mod", data: travel });
        expect(heard).toHaveBeenCalledWith("mod", travel.command);
        expect(onChange).toHaveBeenLastCalledWith(
            expect.objectContaining({
                moderator: false,
                contacts: [
                    expect.objectContaining({ id: "mod", mod: true }),
                    expect.not.objectContaining({ mod: true }),
                ],
            })
        );
        room.send.mockClear();
        expect(game.remove("visitor")).toBe(false);
        expect(game.mute("visitor")).toBe(false);
        expect(game.broadcast(travel)).toBe(false);
        expect(room.send).not.toHaveBeenCalled();
        await game.close();

        const mine = await joined({
            me: { isAdmin: true },
            mod: { isAdmin: true },
            visitor: {},
        });
        expect(mine.game.state.moderator).toBe(true);
        mine.room.send.mockClear();
        expect(mine.game.remove("mod")).toBe(false);
        expect(mine.game.remove("visitor")).toBe(true);
        expect(mine.room.send).toHaveBeenCalledWith(
            "chat-channel",
            command("KICK_COMMAND", { sessionId: "visitor" })
        );
        expect(mine.game.mute("visitor")).toBe(true);
        expect(mine.room.send).toHaveBeenLastCalledWith("chat-peer", {
            to: "visitor",
            data: command("ADMIN_SET_USER_VOICE_STATE", {
                sessionId: "visitor",
                action: "MUTE_MIC",
            }),
        });
        // Their own echo of a broadcast is not news to them.
        mine.game.onCommand = heard;
        heard.mockClear();
        mine.handlers.get("chat-channel")({ from: "me", data: travel });
        expect(heard).not.toHaveBeenCalled();
        await mine.game.close();
    });
});

test("a voice area reads as a place, and a match as yours", () => {
    expect(voiceAreaName("chess-bench")).toBe("Chess bench");
    expect(voiceAreaName("table:boats:t1")).toBe("your match");
    expect(voiceAreaName("--")).toBe("");
});

test("the people you hear are the plan's heard peers, not the warm ones", () => {
    const peers = new Map([
        ["a", { id: "a", hear: true, send: true, mode: "near" as const }],
        ["b", { id: "b", hear: false, send: false, mode: "near" as const }],
        ["c", { id: "c", hear: true, send: false, mode: "stage" as const }],
    ]);
    expect(
        heardIn({ radius: 20, floor: 0, unitsPerMeter: 1, area: null, peers })
    ).toEqual(["a", "c"]);
});
