import { avatarChatAccess } from "./avatarChatAccess";
import { DEFAULT_AI_AVATAR } from "./aiAvatarSettings";

const on = { ...DEFAULT_AI_AVATAR, enabled: true };
const exhibit = { owner: "0xOwner", editors: ["0xowner", "0xEd"] };

describe("avatarChatAccess", () => {
    it("is off when the AI is off", () => {
        expect(
            avatarChatAccess({
                exhibit,
                settings: DEFAULT_AI_AVATAR,
                userId: "u",
            })
        ).toBe("off");
    });

    it("lets signed-in visitors talk, and guests only when allowed", () => {
        expect(avatarChatAccess({ exhibit, settings: on, userId: "u" })).toBe(
            "ok"
        );
        expect(avatarChatAccess({ exhibit, settings: on })).toBe("sign-in");
        expect(
            avatarChatAccess({
                exhibit,
                settings: { ...on, allowGuests: true },
            })
        ).toBe("ok");
    });

    it("keeps guests out when the space requires signing in", () => {
        expect(
            avatarChatAccess({
                exhibit: { ...exhibit, gating: { noAnonymous: true } },
                settings: { ...on, allowGuests: true },
            })
        ).toBe("sign-in");
    });

    it("refuses visitors of locked spaces, but not its editors", () => {
        for (const gating of [
            { password: { rev: "r" } },
            { whitelist: ["0xa"] },
            { nftOwnership: [{}] },
            { date: { start: 0, end: 1 } },
        ]) {
            const locked = { ...exhibit, gating };
            expect(
                avatarChatAccess({ exhibit: locked, settings: on, userId: "u" })
            ).toBe("restricted");
            expect(
                avatarChatAccess({
                    exhibit: locked,
                    settings: on,
                    userId: "0xED",
                })
            ).toBe("ok");
        }
    });

    it("ignores room capacity", () => {
        expect(
            avatarChatAccess({
                exhibit: { ...exhibit, gating: { roomCapacity: 5 } },
                settings: on,
                userId: "u",
            })
        ).toBe("ok");
    });
});
