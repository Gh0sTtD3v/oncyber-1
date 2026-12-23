/** @jest-environment jsdom */
import { readFileSync } from "fs";
import { join } from "path";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { loadDefaultMotion } from "../../lobby/optionalMotionPack";
import { KIT_LOCOMOTION, LOBBY_MOTION_FILES, MOTION_SETS } from "./lobbyClips";
import { loadLobbyMotion, MOTION_KIND, useGameMotion } from "./useGameMotion";

// jsdom has no TextDecoder; the pack decoder reads its header with one.
(globalThis as any).TextDecoder ??= require("util").TextDecoder;

// The site's files, read from public/ as the browser would fetch them.
const fetchFile = jest.fn(async (url: string) => {
    const bytes = readFileSync(join(process.cwd(), "public", url));
    return {
        ok: true,
        status: 200,
        json: async () => JSON.parse(bytes.toString("utf8")),
        arrayBuffer: async () =>
            bytes.buffer.slice(
                bytes.byteOffset,
                bytes.byteOffset + bytes.byteLength
            ),
    } as unknown as Response;
});
const kitFile = (name: string) =>
    JSON.parse(
        readFileSync(
            join(process.cwd(), "../games/kits/avatar/motion", name),
            "utf8"
        )
    );

beforeEach(() => fetchFile.mockClear());

test("locomotion is the lobby's own files, under the names the kit plays", async () => {
    const clips = await loadLobbyMotion("locomotion", fetchFile);
    expect(Object.keys(clips).sort()).toEqual(
        [...Object.keys(KIT_LOCOMOTION), "WAVING"].sort()
    );
    // The very addresses the lobby loads, so one cached copy serves both.
    expect(fetchFile.mock.calls.map(([url]) => url).sort()).toEqual(
        [...LOBBY_MOTION_FILES.packs, LOBBY_MOTION_FILES.native].sort()
    );
    // The kit's copy for the check's page is these clips, rounded.
    const kit = kitFile("locomotion.json");
    expect(Object.keys(kit).sort()).toEqual(Object.keys(clips).sort());
    for (const name of Object.keys(KIT_LOCOMOTION)) {
        expect(clips[name].name).toBe(name);
        expect(clips[name].tracks.length).toBe(kit[name].tracks.length);
        const track = clips[name].tracks[3];
        track.values.forEach((value, index) =>
            expect(value).toBeCloseTo(kit[name].tracks[3].values[index], 4)
        );
    }
});

test("games receive the entire default lobby motion library, including ready and relaxed idles", async () => {
    // Compare to the lobby loader independently of the kit's mapping. A pack
    // update must not leave games running yesterday's subset.
    const originals = await loadDefaultMotion(async (url) =>
        (await fetchFile(url)).arrayBuffer()
    );
    expect(Object.values(KIT_LOCOMOTION).sort()).toEqual(
        Object.keys(originals).sort()
    );
    const clips = await loadLobbyMotion("locomotion", fetchFile);
    for (const [name, source] of Object.entries(KIT_LOCOMOTION)) {
        expect(clips[name].tracks).toEqual(originals[source].tracks);
    }
});

test("emotes are every emote the lobby has", async () => {
    const clips = await loadLobbyMotion("emotes", fetchFile);
    expect(fetchFile.mock.calls).toEqual([[LOBBY_MOTION_FILES.emotes]]);
    for (const name of Object.keys(kitFile("emotes.json")))
        expect(clips[name]?.tracks.length).toBeGreaterThan(0);
    // The whole set (15 today), not the four the check's page has.
    expect(Object.keys(clips).length).toBeGreaterThanOrEqual(15);
});

test("a file the site cannot serve fails the load", async () => {
    await expect(
        loadLobbyMotion(
            "emotes",
            async () => ({ ok: false, status: 404 } as Response)
        )
    ).rejects.toThrow("MOTION_HTTP_404");
});

describe("the page's answer to a game", () => {
    let host: HTMLDivElement;
    let root: ReturnType<typeof createRoot>;
    const frame = {} as Window;
    const post = jest.fn();
    function Page({ fetcher = fetchFile }: { fetcher?: typeof fetchFile }) {
        useGameMotion({
            game: "ace",
            fromGame: (event) => event.source === frame,
            post,
            fetchFile: fetcher,
        });
        return null;
    }
    const ask = (data: object, source: Window = frame) =>
        act(async () => {
            window.dispatchEvent(
                new MessageEvent("message", {
                    data: { type: `oncyber:game:${MOTION_KIND}`, ...data },
                    source: source as any,
                })
            );
            await new Promise((done) => setTimeout(done, 20));
        });
    const mount = async (node = <Page />) => {
        host = document.createElement("div");
        root = createRoot(host);
        await act(async () => root.render(node));
    };
    beforeEach(() => {
        (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
        post.mockClear();
    });
    afterEach(async () => act(async () => root.unmount()));

    test("each set is loaded once and answered by nonce", async () => {
        await mount();
        await ask({ set: "locomotion", nonce: 1 });
        await ask({ set: "locomotion", nonce: 2 });
        expect(post).toHaveBeenCalledTimes(2);
        const [kind, first] = post.mock.calls[0];
        expect(kind).toBe(MOTION_KIND);
        expect(first).toMatchObject({ set: "locomotion", nonce: 1 });
        expect(Object.keys(first.clips)).toContain("DOUBLE_JUMP");
        expect(post.mock.calls[1][1].nonce).toBe(2);
        // Three files, fetched once for both answers.
        expect(fetchFile).toHaveBeenCalledTimes(3);
    });

    test("an unknown set, a failed load and a stranger", async () => {
        const failing = jest.fn(async () => ({ ok: false, status: 503 }));
        await mount(<Page fetcher={failing as any} />);
        await ask({ set: "everything", nonce: 1 });
        expect(post).toHaveBeenLastCalledWith(MOTION_KIND, {
            set: "everything",
            nonce: 1,
            clips: null,
        });
        expect(failing).not.toHaveBeenCalled();
        await ask({ set: "emotes", nonce: 2 });
        expect(post).toHaveBeenLastCalledWith(MOTION_KIND, {
            set: "emotes",
            nonce: 2,
            clips: null,
        });
        // A failed load is tried again the next time a game asks.
        await ask({ set: "emotes", nonce: 3 });
        expect(failing).toHaveBeenCalledTimes(2);
        // Not the game's frame, or no nonce to answer by: no answer.
        post.mockClear();
        await ask({ set: "emotes", nonce: 4 }, {} as Window);
        await ask({ set: "emotes" });
        expect(post).not.toHaveBeenCalled();
    });

    test("the sets are the ones the game's side names", () => {
        expect([...MOTION_SETS]).toEqual(["locomotion", "emotes"]);
    });
});
