import {
    STANDARD_AVATAR_SIZE,
    lobbyAvatarScale,
    savesPickedSize,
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

    it("starts at the space's size but follows the slider in the world", () => {
        // Arrival: the space's size, whatever the visitor saved.
        expect(spaceAvatarSize(0.23, { avatar_size: 0.9 }, null)).toBe(0.23);
        // The visitor moves the slider: their pick wins over the space's.
        expect(spaceAvatarSize(0.23, { avatar_size: 0.9 }, 0.5)).toBe(0.5);
        // A space with no size: the pick, else the saved size, as before.
        expect(spaceAvatarSize(undefined, { avatar_size: 0.9 }, 0.4)).toBe(0.4);
        expect(spaceAvatarSize(null, { avatar_size: 0.9 }, undefined)).toBe(
            0.9
        );
        // A junk pick counts as none.
        expect(spaceAvatarSize(0.23, null, 0)).toBe(0.23);
    });

    it("saves a picked size only where the space sets none", () => {
        expect(savesPickedSize(0.23)).toBe(false);
        expect(savesPickedSize(null)).toBe(true);
        expect(savesPickedSize(undefined)).toBe(true);
        expect(savesPickedSize(0)).toBe(true);
    });

    it("scales the lobby's person-height fit by the visitor's pick", () => {
        expect(lobbyAvatarScale(undefined)).toBe(1);
        expect(lobbyAvatarScale({ avatar_size: 0.35 })).toBeCloseTo(0.5);
    });
});
