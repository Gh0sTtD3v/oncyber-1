import {
    STANDARD_AVATAR_SIZE,
    lobbyAvatarScale,
    spaceAvatarSize,
    visitorAvatarSize,
} from "./avatarSize";

describe("avatar size", () => {
    it("starts everyone at the standard size, whatever was saved before", () => {
        expect(visitorAvatarSize(undefined)).toBe(STANDARD_AVATAR_SIZE);
        // An old saved size (mixed units) no longer counts.
        expect(visitorAvatarSize({ default_vrm_scale: 0.25 } as any)).toBe(
            STANDARD_AVATAR_SIZE
        );
    });

    it("keeps a size the visitor picked", () => {
        expect(visitorAvatarSize({ avatar_size: 0.55 })).toBe(0.55);
    });

    it("reads junk as not picked", () => {
        for (const avatar_size of [0, -1, 2, "0.5", NaN, null]) {
            expect(visitorAvatarSize({ avatar_size })).toBe(
                STANDARD_AVATAR_SIZE
            );
        }
    });

    it("lets a space's own avatar size win", () => {
        expect(spaceAvatarSize(0.23, { avatar_size: 0.9 })).toBe(0.23);
        expect(spaceAvatarSize(undefined, { avatar_size: 0.9 })).toBe(0.9);
        expect(spaceAvatarSize(0, null)).toBe(STANDARD_AVATAR_SIZE);
    });

    it("scales the lobby's person-height fit by the visitor's pick", () => {
        expect(lobbyAvatarScale(undefined)).toBe(1);
        expect(lobbyAvatarScale({ avatar_size: 0.35 })).toBeCloseTo(0.5);
    });
});
