/** @jest-environment jsdom */
import React, { act, useRef } from "react";
import { createRoot } from "react-dom/client";
import { NOTICE_ATTENTION_MS, NOTICE_OPEN_MS } from "./liveNotice";
import { useGameLive } from "./useGameLive";

const mockPull = jest.fn();
const mockReport = jest.fn(async (_input: unknown) => true);
jest.mock("@api/gameLive/_api", () => ({
    __esModule: true,
    default: {
        pull: (input: unknown) => mockPull(input),
        report: (input: unknown) => mockReport(input),
    },
}));
const pull = mockPull;
const report = mockReport;
jest.mock("./gameLive", () => ({
    ...jest.requireActual("./gameLive"),
    liveEditingAllowed: () => true,
}));

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const sent: any[] = [];

function Harness({ signedIn = true }: { signedIn?: boolean }) {
    const frame = useRef<HTMLIFrameElement>(null);
    const notice = useGameLive({
        game: "sky-hop",
        frame,
        fromGame: () => true,
        signedIn,
    });
    return (
        <>
            <iframe ref={frame} title="game" />
            {notice}
        </>
    );
}

const chip = () =>
    container.querySelector<HTMLButtonElement>("button[data-live-tone]");
const card = () => container.querySelector<HTMLElement>("[data-live-card]");
/** Let the pull that is under way answer, and React draw it. */
const settle = () =>
    act(async () => {
        for (let tick = 0; tick < 8; tick++) await Promise.resolve();
    });
/** Time goes by: the card's timer, and the page asking for drafts again. */
const pass = (ms: number) =>
    act(async () => {
        jest.advanceTimersByTime(ms);
        for (let tick = 0; tick < 8; tick++) await Promise.resolve();
    });
/** The game's frame says how a swap went. */
const fromFrame = (data: Record<string, unknown>) =>
    act(async () => {
        window.dispatchEvent(
            new MessageEvent("message", {
                data: { type: "oncyber:game:live-status", ...data },
            })
        );
        for (let tick = 0; tick < 8; tick++) await Promise.resolve();
    });

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.useFakeTimers();
    window.history.replaceState(null, "", "/games/sky-hop?live");
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    sent.length = 0;
    pull.mockReset();
    report.mockClear();
    pull.mockResolvedValue(null);
});
afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
});

test("signed in, without ?live: the page follows drafts but shows nothing until one lands", async () => {
    window.history.replaceState(null, "", "/games/sky-hop");
    act(() => root.render(<Harness />));
    await settle();
    expect(pull).toHaveBeenCalled();
    expect(chip()).toBeNull();
    pull.mockResolvedValue({ version: 1, at: 1, url: "/draft/1" });
    await pass(1000);
    expect(chip()).not.toBeNull();
});

test("without ?live, a game that isn't the visitor's stays quiet", async () => {
    window.history.replaceState(null, "", "/games/sky-hop");
    pull.mockRejectedValue(new Error("Unknown game"));
    act(() => root.render(<Harness />));
    await settle();
    await pass(3000);
    expect(pull).toHaveBeenCalledTimes(1);
    expect(chip()).toBeNull();
});

test("signed out, without ?live: nothing runs", async () => {
    window.history.replaceState(null, "", "/games/sky-hop");
    act(() => root.render(<Harness signedIn={false} />));
    await settle();
    expect(chip()).toBeNull();
    expect(pull).not.toHaveBeenCalled();
});

test("waiting for a draft: a chip, and what to run when it is pressed", async () => {
    act(() => root.render(<Harness />));
    await settle();
    expect(chip().textContent).toBe("Live: waiting for a draft");
    expect(chip().dataset.liveTone).toBe("waiting");
    expect(chip().getAttribute("aria-expanded")).toBe("false");
    // Nothing opens by itself with no news of a draft.
    expect(card()).toBeNull();
    act(() => chip().click());
    expect(card().textContent).toMatch(
        /Run `npx oncyber live` in the game's folder/
    );
    expect(chip().getAttribute("aria-expanded")).toBe("true");
    // It is the chip's region, by id.
    expect(
        document
            .getElementById(chip().getAttribute("aria-controls"))
            .contains(card())
    ).toBe(true);
    act(() => chip().click());
    expect(card()).toBeNull();
});

test("a draft lands: the card says what changed, then folds; the chip opens it again", async () => {
    pull.mockResolvedValueOnce({
        version: 5,
        at: 1,
        note: "Warmer moonlight over the courtyard",
        files: ["src/world.js", "src/round.js"],
        url: "/api/games/live/sky-hop/token.js",
    });
    act(() => root.render(<Harness />));
    await settle();
    expect(chip().textContent).toBe("Draft 5 arriving");
    expect(card().querySelector("[data-live-note]").textContent).toBe(
        "Warmer moonlight over the courtyard"
    );
    expect(card().querySelector("[data-live-files]").textContent).toBe(
        "Changed: src/world.js, src/round.js"
    );

    await fromFrame({ version: "5", state: "applied", ms: 1182 });
    expect(chip().textContent).toBe("Draft 5 is live (1182 ms)");
    expect(chip().dataset.liveTone).toBe("good");
    expect(card()).not.toBeNull();
    // The site hears it, for the command that pushed the draft.
    expect(report).toHaveBeenCalledWith({
        game: "sky-hop",
        version: 5,
        state: "applied",
        ms: 1182,
    });

    // It folds by itself; the chip still says which draft runs.
    await pass(NOTICE_OPEN_MS + 1);
    expect(card()).toBeNull();
    expect(chip().textContent).toBe("Draft 5 is live (1182 ms)");
    // Pressed, it opens and stays until pressed again.
    act(() => chip().click());
    expect(card().textContent).toContain("Warmer moonlight");
    await pass(NOTICE_ATTENTION_MS * 2);
    expect(card()).not.toBeNull();
    act(() => chip().click());
    expect(card()).toBeNull();
});

test("a draft that failed: the error stays longer, the place goes to the site, and it still folds", async () => {
    pull.mockResolvedValueOnce({
        version: 7,
        at: 1,
        note: "Moon casts shadows",
        url: "/api/games/live/sky-hop/token.js",
    });
    act(() => root.render(<Harness />));
    await settle();
    await fromFrame({
        version: "7",
        state: "rolled-back",
        ms: 9,
        error: "TypeError: Cannot read properties of undefined",
        where: [83, 27, 647, 17],
    });
    expect(chip().textContent).toBe(
        "Draft 7 was rolled back: the last good one runs"
    );
    expect(chip().dataset.liveTone).toBe("bad");
    expect(card().querySelector("[data-live-error]").textContent).toBe(
        "TypeError: Cannot read properties of undefined"
    );
    expect(report).toHaveBeenCalledWith({
        game: "sky-hop",
        version: 7,
        state: "rolled-back",
        ms: 9,
        error: "TypeError: Cannot read properties of undefined",
        where: [83, 27, 647, 17],
    });
    // Still open when a draft that ran would have folded.
    await pass(NOTICE_OPEN_MS + 1);
    expect(card()).not.toBeNull();
    // Nothing stays over the game for good.
    await pass(NOTICE_ATTENTION_MS);
    expect(card()).toBeNull();
    expect(chip().dataset.liveTone).toBe("bad");
});

test("neither the chip nor the card reserves a band of the game", async () => {
    pull.mockResolvedValueOnce({
        version: 2,
        at: 1,
        note: "A note",
        url: "/api/games/live/sky-hop/token.js",
    });
    act(() => root.render(<Harness />));
    await settle();
    expect(card()).not.toBeNull();
    // A draft landing must not move the HUD it may be about.
    expect(container.querySelector("[data-game-overlay]")).toBeNull();
});

test("signed out: the chip says so, and the card says whose drafts show", async () => {
    act(() => root.render(<Harness signedIn={false} />));
    await settle();
    expect(chip().textContent).toBe("Sign in to see your live drafts");
    expect(chip().dataset.liveTone).toBe("bad");
    expect(card()).toBeNull();
    expect(pull).not.toHaveBeenCalled();
    act(() => chip().click());
    expect(card().textContent).toMatch(/Drafts are per account/);
});
