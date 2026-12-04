import { spaceAvatarScale } from "./avatarScale";

describe("spaceAvatarScale", () => {
    it("uses the space's avatar size when it sets one", () => {
        expect(
            spaceAvatarScale({
                spaceSize: 0.23,
                visitorSize: 0.7,
                uploadedSize: 0.4,
            })
        ).toBe(0.23);
    });

    it("keeps the visitor's size when they change to a new upload", () => {
        // A new upload saved its native height (0.4); the visitor's size in
        // older spaces is 0.7 and must not shrink.
        expect(spaceAvatarScale({ visitorSize: 0.7, uploadedSize: 0.4 })).toBe(
            0.7
        );
    });

    it("falls back to the upload's own size for a visitor with none", () => {
        expect(spaceAvatarScale({ visitorSize: null, uploadedSize: 0.4 })).toBe(
            0.4
        );
    });

    it("reads 0 and junk as not set", () => {
        expect(
            spaceAvatarScale({ spaceSize: 0, visitorSize: "0.7" })
        ).toBeNull();
        expect(spaceAvatarScale({})).toBeNull();
    });
});
