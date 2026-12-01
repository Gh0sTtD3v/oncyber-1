import { setLeanUi, shouldLeanUi } from "./leanUi";

describe("leanUi", () => {
    it("leans below high quality or once the resolution drops", () => {
        expect(shouldLeanUi("high", 1)).toBe(false);
        expect(shouldLeanUi("medium", 1)).toBe(true);
        expect(shouldLeanUi("high", 0.9)).toBe(true);
    });

    it("sets and clears the root attribute", () => {
        const attrs = new Set<string>();
        const el = {
            setAttribute: (name: string) => attrs.add(name),
            removeAttribute: (name: string) => attrs.delete(name),
            hasAttribute: (name: string) => attrs.has(name),
        } as unknown as HTMLElement;
        setLeanUi(true, el);
        expect(el.hasAttribute("data-lean-ui")).toBe(true);
        setLeanUi(false, el);
        expect(el.hasAttribute("data-lean-ui")).toBe(false);
    });
});
