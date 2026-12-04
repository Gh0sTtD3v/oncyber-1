import { GameRoom, MAX_PAGE_PEERS, nearest } from "./gameRoom";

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

it("clamps out-of-range animation codes from the room", () => {
    const { game } = connected({
        x: {
            positionX: 0,
            positionY: 0,
            positionZ: 0,
            rotation: 0,
            animation: -1,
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
