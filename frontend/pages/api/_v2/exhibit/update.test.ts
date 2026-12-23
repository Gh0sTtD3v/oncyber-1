/** @jest-environment node */
jest.mock("@utils/firebaseAdmin", () => ({ db: {} }));
import { patchSchema } from "./update";

const ok = (path: string[]) =>
    patchSchema.safeParse({ op: "replace", path, value: {} }).success;

describe("which patches a space's update takes", () => {
    test("one field of the info, not the whole object", () => {
        expect(ok(["info", "headline"])).toBe(true);
        // The whole info would carry its link past the kept fields.
        expect(ok(["info"])).toBe(false);
        expect(ok(["info", "customLink"])).toBe(false);
    });

    test("content and fields outside the list", () => {
        expect(ok(["artworks", "a"])).toBe(true);
        expect(ok(["kitbash", "k"])).toBe(true);
        expect(ok(["owner"])).toBe(false);
        expect(ok(["worldScripts"])).toBe(false);
    });
});
