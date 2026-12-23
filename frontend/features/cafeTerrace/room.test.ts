import { WorldRoom } from "./room";

function fakeRoom(players: Record<string, object>) {
    return {
        sessionId: "me",
        state: { players: new Map(Object.entries(players)) },
        send: jest.fn(),
    };
}

function connected(players: Record<string, object>) {
    const onChange = jest.fn();
    const shared = new WorldRoom(
        { userId: "u", name: "Me", pfp: "", avatarUrl: "" },
        onChange
    );
    const room = fakeRoom(players);
    (shared as any).room = room;
    return { city: shared, room, onChange };
}

it("sends the game's pose as the native move message", () => {
    const { city, room } = connected({});
    city.setPose({ x: 1, y: 2, z: 3, h: 0.5, a: 9 });
    expect(room.send).toHaveBeenCalledWith("move", [1, 2, 3, 0.5, 9, true]);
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
    const { city, room, onChange } = connected({
        me: { ...peer, positionX: 0 },
        ada: peer,
    });
    const [first] = city.samplePeers();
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
    expect(city.samplePeers()[0].fresh).toBe(false);
    (room.state.players.get("ada") as any).positionX = 11;
    expect(city.samplePeers()[0].fresh).toBe(true);
});

it("clamps out-of-range animation codes from the room", () => {
    const { city } = connected({
        x: {
            positionX: 0,
            positionY: 0,
            positionZ: 0,
            rotation: 0,
            animation: -1,
        },
    });
    expect(city.samplePeers()[0].a).toBe(0);
});

it("shows a sent chat line at once and relays it to the room", () => {
    const { city, room, onChange } = connected({});
    expect(city.sendChat("  Bonsoir  ")).toBe(true);
    expect(room.send).toHaveBeenCalledWith(
        "chat-channel",
        expect.objectContaining({ type: "MESSAGE", text: "Bonsoir" })
    );
    expect(onChange).toHaveBeenLastCalledWith(
        expect.objectContaining({
            messages: [
                expect.objectContaining({ text: "Bonsoir", sessionId: "me" }),
            ],
        })
    );
    expect(city.sendChat("   ")).toBe(false);
});

it("sends a DM to one person in the room, and shows it in that thread", () => {
    const { city, room, onChange } = connected({});
    expect(city.sendChat("psst", "x")).toBe(true);
    expect(room.send).toHaveBeenCalledWith(
        "chat-peer",
        expect.objectContaining({
            to: "x",
            data: expect.objectContaining({ type: "MESSAGE", text: "psst" }),
        })
    );
    expect(onChange).toHaveBeenLastCalledWith(
        expect.objectContaining({
            messages: [
                expect.objectContaining({ text: "psst", recipientId: "x" }),
            ],
        })
    );
});
