import { defaultAvatarId } from "./defaultAvatar";

describe("defaultAvatarId", () => {
    it("gives signed-out visitors Summer", () => {
        expect(defaultAvatarId(null)).toBe("regulars-summer");
        expect(defaultAvatarId(undefined)).toBe("regulars-summer");
        expect(defaultAvatarId({})).toBe("regulars-summer");
    });

    it("treats the anonymous studio draft as signed out", () => {
        expect(defaultAvatarId({ walletId: "anon" })).toBe("regulars-summer");
    });

    it("gives signed-in users their pfp avatar", () => {
        expect(defaultAvatarId({ walletId: "0xabc" })).toBe("square");
        expect(
            defaultAvatarId({
                walletId: "0xabc",
                avatarContractAddress: "0xnotanaddress",
            })
        ).toBe("square");
        expect(
            defaultAvatarId({
                walletId: "0xabc",
                avatarContractAddress: "0xnft",
            })
        ).toBe("check");
    });
});
