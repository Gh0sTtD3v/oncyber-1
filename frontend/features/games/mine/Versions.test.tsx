/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import Versions from "./Versions";
import api from "@api/gamePublish/_api";
jest.mock("@api/gamePublish/_api", () => ({
    __esModule: true,
    default: { versions: jest.fn(), setVersion: jest.fn() },
}));
const game = {
    id: "garden",
    title: "The Garden",
    release: "0123456789abcdef",
    status: "unlisted" as const,
    publishedAt: "2026-12-16",
    url: "/games/garden",
    slug: null,
};
const row = {
    branch: "main",
    created: "2026-12-16",
    bytes: 1600,
    url: "/games/garden?version=2",
    number: 2,
    ancestors: [1],
    missingFeatures: [],
    source: true,
    message: "More flowers",
};
const history = {
    active: true,
    heads: { main: 2 },
    generation: 3,
    rows: [
        row,
        {
            ...row,
            message: "Original",
            source: false,
            number: 1,
            ancestors: [],
            wasLive: true,
            url: "/games/garden?version=1",
        },
    ],
    live: 1,
};
test("history links to a fixed preview and requires confirmation, then refreshes on a racing write", async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const parent = document.createElement("div");
    const root = createRoot(parent);
    const select = (text: string) =>
        Array.from(parent.querySelectorAll("button")).find(
            (b) => b.textContent === text
        )!;
    (api.versions as jest.Mock).mockResolvedValue(history);
    (api.setVersion as jest.Mock)
        .mockResolvedValueOnce({ ...history, generation: 4, live: 2 })
        .mockRejectedValueOnce(new Error("stale"));
    try {
        await act(async () =>
            root.render(<Versions games={[game]} close={() => {}} />)
        );
        expect(parent.querySelector("a")?.getAttribute("href")).toEqual(
            row.url
        );
        expect(parent.textContent).toContain(
            "oncyber pull garden --revision v2"
        );
        await act(async () => select("Make live").click());
        expect(api.setVersion).not.toHaveBeenCalled();
        await act(async () => select("Cancel").click());
        expect(api.setVersion).not.toHaveBeenCalled();
        await act(async () => select("Make live").click());
        await act(async () => select("Confirm v2").click());
        expect(api.setVersion).toHaveBeenCalledWith({
            action: "promote",
            id: "garden",
            generation: 3,
            revision: 2,
        });
        expect(parent.textContent).toContain("Live version updated to v2");
        await act(async () => select("Roll back").click());
        await act(async () => select("Confirm v1").click());
        expect(select("Refresh history")).toBeTruthy();
        await act(async () => select("Refresh history").click());
        expect(api.versions).toHaveBeenCalledTimes(2);
    } finally {
        await act(async () => root.unmount());
        delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
    }
});
