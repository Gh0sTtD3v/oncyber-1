/** @jest-environment jsdom */
import { followSafeArea, readInsets, widest } from "./safeArea";

describe("where a script's HUD may go", () => {
    test("insets from a message, whole and never negative", () => {
        expect(
            readInsets({ top: 88.2, right: 0, bottom: -3, left: 0 })
        ).toEqual({ top: 89, right: 0, bottom: 0, left: 0 });
        expect(readInsets({ top: "88" })).toBeNull();
        expect(readInsets(null)).toBeNull();
    });

    test("clear of both the page's interface and the world's own", () => {
        expect(
            widest(
                { top: 88, right: 0, bottom: 80, left: 0 },
                { top: 0, right: 0, bottom: 64, left: 12 }
            )
        ).toEqual({ top: 88, right: 0, bottom: 80, left: 12 });
    });

    test("a framed world follows what its page says, and lets go", () => {
        let heard: (kind: string, data: any) => void = () => {};
        const page = {
            listen(handler: typeof heard) {
                heard = handler;
                return () => (heard = () => {});
            },
        };
        const stop = followSafeArea(page);
        const root = document.documentElement;
        heard("safe-area", {
            insets: { top: 88, right: 0, bottom: 84, left: 0 },
        });
        expect(root.style.getPropertyValue("--oncyber-safe-top")).toBe("88px");
        expect(root.style.getPropertyValue("--oncyber-safe-bottom")).toBe(
            "84px"
        );
        // The header stepped aside while looking around.
        heard("safe-area", {
            insets: { top: 0, right: 0, bottom: 84, left: 0 },
        });
        expect(root.style.getPropertyValue("--oncyber-safe-top")).toBe("0px");
        heard("dock-press", { id: "x" });
        stop();
        expect(root.style.getPropertyValue("--oncyber-safe-top")).toBe("");
    });
});
