import { chatLines } from "./useGameSocial";

describe("game chat lines", () => {
    const messages = [
        {
            id: "1",
            from: "me",
            self: true,
            name: "rayan",
            text: "gm",
            sentAt: 1,
        },
        {
            id: "2",
            from: "p2",
            self: false,
            name: "ana",
            text: "hi",
            sentAt: 2,
        },
    ] as any;

    it("shows the visitor's own profile picture on their own lines", () => {
        const [own, other] = chatLines(messages, "me", "/punk.png");
        expect(own).toMatchObject({ sessionId: "me", avatar: "/punk.png" });
        // Others' pictures come from the room's player list.
        expect(other).not.toHaveProperty("avatar");
    });

    it("leaves the picture out when the visitor has none", () => {
        expect(chatLines(messages, "me")[0]).not.toHaveProperty("avatar");
    });
});
