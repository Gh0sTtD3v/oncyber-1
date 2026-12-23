/** @jest-environment node */
import { releaseAssetResponder } from "./releaseAssets";
import type { GameFrame } from "../publish/gameRelease";

const base = "/api/games/releases/garden/0123456789abcdef/";
const frame: GameFrame = {
    src: base + "index.html",
    release: "0123456789abcdef",
    source: "hosted",
};
const file = "assets/grass-Dgd9LjUz.ktx2";
const reply = (cache = "public, max-age=31536000, immutable", size = 8) =>
    ({
        status: 200,
        headers: {
            get: (key: string) => (key === "cache-control" ? cache : null),
        },
        body: {
            cancel: async () => {},
            getReader() {
                let sent = false;
                return {
                    cancel: async () => {},
                    async read() {
                        if (sent) return { done: true };
                        sent = true;
                        return {
                            done: false,
                            value: new Uint8Array(size).fill(42),
                        };
                    },
                };
            },
        },
    } as unknown as Response);
const port = () =>
    ({ postMessage: jest.fn(), close: jest.fn() } as unknown as MessagePort);

it("only transfers public bytes of the exact framed release, without credentials or redirects", async () => {
    const request = jest.fn(async () => reply());
    const c = new AbortController();
    const send = releaseAssetResponder("garden", frame, c.signal, request);
    const p = port();
    await send(file, p);
    expect(request).toHaveBeenCalledWith(base + file, {
        cache: "force-cache",
        credentials: "omit",
        redirect: "error",
        mode: "same-origin",
        referrerPolicy: "no-referrer",
        signal: c.signal,
    });
    expect(p.postMessage).toHaveBeenNthCalledWith(1, true);
    const buf = (p.postMessage as jest.Mock).mock.calls[1][0];
    expect(Array.from(new Uint8Array(buf))).toEqual(Array(8).fill(42));
    expect(p.postMessage).toHaveBeenNthCalledWith(2, buf, [buf]);
    expect(p.close).toHaveBeenCalledTimes(1);
    c.abort();
    await send(file, port());
    expect(request).toHaveBeenCalledTimes(1);
});
it("never fetches across releases, from a draft, or through a path chosen outside the asset folders", async () => {
    const request = jest.fn();
    const signal = new AbortController().signal;
    for (const f of [
        undefined,
        { ...frame, source: "draft" as const },
        { ...frame, release: "0123456789abcdee" },
        { ...frame, src: "https://example.com/" + base + "index.html" },
    ])
        await releaseAssetResponder("garden", f, signal, request)(file, port());
    const send = releaseAssetResponder("garden", frame, signal, request);
    for (const bad of [
        null,
        [],
        {},
        1,
        "../x.vrm",
        "assets/../a.vrm",
        "helpers/%2e%2e/x.mp3",
        "helpers/a.webp?user=1",
        "assets/b.js",
        "https://example.com/assets/a.glb",
        "/api/account",
        "helpers/a.vrm#id",
    ]) {
        const p = port();
        await send(bad, p);
        expect(p.postMessage).toHaveBeenCalledWith(null);
    }
    expect(request).not.toHaveBeenCalled();
});
it("falls back for private, mutable, oversize, failed and interrupted reads", async () => {
    const c = new AbortController();
    const request = jest
        .fn()
        .mockResolvedValueOnce(reply("private, immutable"))
        .mockResolvedValueOnce(reply("public"))
        .mockResolvedValueOnce(reply("public, immutable, no-store"))
        .mockResolvedValueOnce(reply(undefined, 8 * 1024 * 1024 + 1))
        .mockRejectedValueOnce(new Error("offline"))
        .mockImplementationOnce(() => {
            c.abort();
            return reply();
        });
    const send = releaseAssetResponder("garden", frame, c.signal, request);
    for (let i = 0; i < 6; i++) {
        const p = port();
        await send("helpers/summer.vrm", p);
        expect(p.postMessage).toHaveBeenLastCalledWith(null);
        expect(p.close).toHaveBeenCalledTimes(1);
    }
});
it("bounds concurrent and repeated misses", async () => {
    const request = jest.fn(async () => reply());
    const send = releaseAssetResponder(
        "garden",
        frame,
        new AbortController().signal,
        request
    );
    await Promise.all(Array.from({ length: 10 }, () => send(file, port())));
    expect(request).toHaveBeenCalledTimes(8);
    for (let i = 0; i < 55; i++) await send(file, port());
    expect(request).toHaveBeenCalledTimes(48);
});
