import {
    createWorldTravelParty,
    travelCompanionOf,
    type TravelPartyPeers,
} from "./worldTravelParty";

const flush = async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
};
const person = (id: string, x: number, extra: any = {}) => ({
    sessionId: id,
    position: { x, y: 0, z: 0 },
    userData: {
        username: `name-${id}`,
        avatar: "https://example.com/p.png",
        VRM: `/avatars/${id}.vrm`,
        ...extra,
    },
});
const peers = () => {
    const calls: any[] = [];
    const instance: TravelPartyPeers = {
        prepare: (snapshots, origin) =>
            calls.push(["prepare", snapshots, origin]),
        depart: (elapsed, origin) => calls.push(["depart", elapsed, origin]),
        show: (visible) => calls.push(["show", visible]),
        dispose: () => calls.push(["dispose"]),
    };
    return { instance, calls };
};

describe("the room leaving together", () => {
    it("reads a player as someone to draw, and refuses odd addresses", () => {
        expect(travelCompanionOf(person("a", 0), 0)).toEqual({
            id: "a",
            name: "name-a",
            avatar: "https://example.com/p.png",
            vrmUrl: "/avatars/a.vrm",
        });
        const odd = travelCompanionOf(
            person("b", 0, { avatar: "javascript:1", VRM: "//host/x.vrm" }),
            3
        );
        expect(odd.avatar).toBeUndefined();
        expect(odd.vrmUrl).toBeUndefined();
        expect(travelCompanionOf({ userData: {} }, 4).id).toBe("player-4");
        expect(travelCompanionOf(null, 0)).toBeNull();
    });

    it("lists everyone but the visitor, nearest first, each once, up to 39", () => {
        const main = person("me", 0);
        const crowd = Array.from({ length: 60 }, (_, index) =>
            person(`p${index}`, 60 - index)
        );
        const party = createWorldTravelParty({
            players: () => [main, ...crowd, crowd[59]],
            main: () => main,
            createPeers: async () => peers().instance,
        });
        const members = party.members();
        expect(members).toHaveLength(39);
        expect(members[0].id).toBe("p59");
        expect(members[1].id).toBe("p58");
        expect(new Set(members.map((member) => member.id)).size).toBe(39);
        const phone = createWorldTravelParty({
            players: () => [main, ...crowd],
            main: () => main,
            createPeers: async () => peers().instance,
            max: 15,
        });
        expect(phone.members()).toHaveLength(15);
    });

    it("loads the room out of sight, then shows it where the trip stands it", async () => {
        const main = person("me", 0);
        const others = [person("a", 1), person("b", 2)];
        const { instance, calls } = peers();
        const party = createWorldTravelParty({
            players: () => [main, ...others],
            main: () => main,
            createPeers: async () => instance,
        });
        await flush();
        expect(calls[0]).toEqual(["show", false]);
        expect(calls[1][0]).toBe("prepare");
        expect(calls[1][1].map((peer: any) => peer.id)).toEqual(["a", "b"]);
        const placed = [
            {
                ...party.members()[0],
                offset: { x: 1.3, y: 0, z: 0 },
                rotation: 0.4,
            },
        ];
        party.place(placed, { x: 5, y: 0, z: 5 });
        expect(calls[2][0]).toBe("prepare");
        expect(calls[2][1]).toEqual(placed);
        expect(calls[2][2]).toEqual({ x: 5, y: 0, z: 5 });
        expect(calls[3]).toEqual(["show", true]);
        party.depart(120, { x: 5, y: 0, z: 5 });
        expect(calls[4]).toEqual(["depart", 120, { x: 5, y: 0, z: 5 }]);
        party.dispose();
        party.dispose();
        expect(calls.filter(([name]) => name === "dispose")).toHaveLength(1);
        party.depart(200, { x: 0, y: 0, z: 0 });
        expect(calls[calls.length - 1]).toEqual(["dispose"]);
    });

    it("catches up when the trip starts before the rigs can be made", async () => {
        const main = person("me", 0);
        const { instance, calls } = peers();
        let ready = (_: TravelPartyPeers) => {};
        const party = createWorldTravelParty({
            players: () => [main, person("a", 1)],
            main: () => main,
            createPeers: () => new Promise((resolve) => (ready = resolve)),
        });
        const placed = [
            {
                ...party.members()[0],
                offset: { x: 1, y: 0, z: 0 },
                rotation: 0,
            },
        ];
        party.place(placed, { x: 0, y: 0, z: 0 });
        party.depart(300, { x: 0, y: 0, z: 0 });
        expect(calls).toHaveLength(0);
        ready(instance);
        await flush();
        expect(calls.map(([name]) => name)).toEqual([
            "prepare",
            "show",
            "depart",
        ]);
        expect(calls[2][1]).toBe(300);
    });

    it("lets go of rigs that arrive after the visitor stayed", async () => {
        const main = person("me", 0);
        const { instance, calls } = peers();
        const party = createWorldTravelParty({
            players: () => [main, person("a", 1)],
            main: () => main,
            createPeers: async () => instance,
        });
        party.dispose();
        await flush();
        expect(calls).toEqual([["dispose"]]);
    });
});
