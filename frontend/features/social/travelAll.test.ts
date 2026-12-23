import {
    TRAVEL_ALL_COMMAND,
    isHere,
    readTravelAll,
    readTravelAllPacket,
    readTravelDestination,
    travelAllCommand,
} from "./travelAll";

const luna = {
    href: "/games/luna-luna-1987",
    title: "Luna Luna",
    id: "luna-luna-1987",
};
const mod = { sessionId: "a", self: "b", moderator: true };
const who = { name: "Rayan", avatar: "https://x.test/p.png" };

describe("travel all", () => {
    it("takes only paths on this site", () => {
        expect(readTravelDestination(luna)).toEqual(luna);
        for (const href of [
            "https://evil.test/",
            "//evil.test",
            "/\\evil",
            "javascript:alert(1)",
            "/a b",
            "",
            3,
        ])
            expect(readTravelDestination({ href, title: "x" })).toBeNull();
        expect(readTravelDestination({ href: "/void" })!.title).toBe(
            "another world"
        );
    });

    it("ignores itself, non-moderators and the page you're on", () => {
        expect(
            readTravelAll({ destination: luna }, mod, who, "/void", 5)
        ).toEqual({
            sessionId: "a",
            name: "Rayan",
            avatar: who.avatar,
            destination: luna,
            receivedAt: 5,
        });
        expect(
            readTravelAll(
                { destination: luna },
                { ...mod, moderator: false },
                who,
                "/void"
            )
        ).toBeNull();
        expect(
            readTravelAll(
                { destination: luna },
                { ...mod, self: "a" },
                who,
                "/void"
            )
        ).toBeNull();
        expect(
            readTravelAll(
                { destination: luna },
                mod,
                who,
                "/games/luna-luna-1987/"
            )
        ).toBeNull();
        expect(isHere({ href: "/void?x=1", title: "" }, "/void")).toBe(true);
    });

    it("round-trips the room packet, also JSON-encoded", () => {
        const packet = travelAllCommand(luna);
        expect(packet.command.type).toBe(TRAVEL_ALL_COMMAND);
        expect(readTravelAllPacket(packet)).toEqual({ destination: luna });
        expect(readTravelAllPacket(JSON.stringify(packet))).toEqual({
            destination: luna,
        });
        expect(readTravelAllPacket({ type: "MESSAGE", text: "hi" })).toBeNull();
    });
});
