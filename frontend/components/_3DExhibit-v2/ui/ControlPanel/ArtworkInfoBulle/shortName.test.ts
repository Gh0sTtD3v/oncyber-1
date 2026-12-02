import { shortName } from "./shortName";

describe("shortName", () => {
    test("keeps a wallet address's start and end", () => {
        expect(shortName("0x1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9f0e")).toBe(
            "0x1a2b…9f0e"
        );
        expect(shortName("tz1VSUr8wwNhLAzempoch5d6hLRiTh8Cjcjb")).toBe(
            "tz1VSU…jcjb"
        );
    });
    test("cuts a long name and keeps a short one", () => {
        expect(shortName("averyveryverylongname")).toBe("averyveryvery…");
        expect(shortName("coco")).toBe("coco");
    });
    test("is empty for nothing", () => {
        expect(shortName(undefined)).toBe("");
    });
});
