import fs from "fs";
import path from "path";
import { readKtx2Header } from "./ktx2Stream";
import {
    createStreamingKtx2Loader,
    ktx2Entry,
    releaseKtx2Entries,
    streamStats,
} from "./ktx2StreamLoader";

const file = new Uint8Array(
    fs.readFileSync(path.join(__dirname, "__fixtures__", "small-uastc.ktx2"))
);

/** A server that answers Range requests over the fixture. */
function rangeServer(bytes, { ranges = true } = {}) {
    const asked = [];
    const fetch = jest.fn(async (url, { headers }) => {
        const match = /bytes=(\d+)-(\d+)/.exec(headers.Range);
        const start = Number(match[1]);
        const end = Math.min(Number(match[2]) + 1, bytes.length);
        asked.push([start, end]);
        if (!ranges)
            return {
                ok: true,
                status: 200,
                headers: new Map(),
                arrayBuffer: async () => bytes.slice().buffer,
            };
        return {
            ok: true,
            status: 206,
            headers: new Map([
                ["Content-Range", `bytes ${start}-${end - 1}/${bytes.length}`],
            ]),
            arrayBuffer: async () => bytes.slice(start, end).buffer,
        };
    });
    return { fetch, asked };
}

const fakeKtx2Loader = () => ({
    parse: jest.fn((buffer, onLoad) => {
        const header = readKtx2Header(new Uint8Array(buffer));
        onLoad({
            width: header.width,
            height: header.height,
            levels: header.levelCount,
            userData: {},
        });
    }),
});

let n = 0;
const url = () => `https://files.test/${++n}.ktx2`;

afterEach(() => {
    delete global.fetch;
});

it("reads the header and small levels in one request, then one per level", async () => {
    const server = rangeServer(file);
    global.fetch = server.fetch;
    const entry = ktx2Entry(url());
    const header = await entry.open();
    expect(server.asked).toEqual([[0, file.length]]);
    // A 5 KB file fits in the first range; nothing more is asked.
    await entry.load(0);
    expect(server.fetch).toHaveBeenCalledTimes(1);
    expect(entry.level).toBe(0);
    expect(header.levelCount).toBe(8);
});

it("asks for exactly the missing bytes, never twice", async () => {
    const server = rangeServer(file);
    global.fetch = server.fetch;
    const entry = ktx2Entry(url());
    // Pretend the first range was small: hold only through level 3.
    entry.header = readKtx2Header(file);
    entry.bytes = new Uint8Array(file.length);
    const level3 = entry.header.levels[3];
    entry.bytes.set(file.subarray(0, level3.offset + level3.length));
    entry.length = level3.offset + level3.length;
    entry.total = file.length;
    await Promise.all([entry.load(1), entry.load(1)]);
    const level1 = entry.header.levels[1];
    expect(server.asked).toEqual([
        [entry.header.levels[2].offset, level1.offset + level1.length],
    ]);
    expect(entry.level).toBe(1);
    expect(Buffer.compare(Buffer.from(entry.bytes.subarray(0, entry.length)), Buffer.from(file.subarray(0, entry.length)))).toBe(0);
});

it("copes with a server that ignores ranges", async () => {
    const server = rangeServer(file, { ranges: false });
    global.fetch = server.fetch;
    const entry = ktx2Entry(url());
    await entry.load(0);
    expect(server.fetch).toHaveBeenCalledTimes(1);
    expect(entry.level).toBe(0);
});

it("gives the glTF loader a small first texture, tagged for growing", async () => {
    const server = rangeServer(file);
    global.fetch = server.fetch;
    const ktx2Loader = fakeKtx2Loader();
    const loader = createStreamingKtx2Loader(ktx2Loader);
    const address = url();
    const texture = await new Promise((resolve, reject) =>
        loader.load(address, resolve, undefined, reject)
    );
    // 128x64 is under the first size, so the whole chain comes at once.
    expect(texture.width).toBe(128);
    expect(texture.userData.texstream).toEqual({
        url: address,
        level: 0,
        width: 128,
        height: 64,
    });
    expect(loader.urls.has(address)).toBe(true);
});

it("serves a file it already holds from memory", async () => {
    const server = rangeServer(file);
    global.fetch = server.fetch;
    const address = url();
    await ktx2Entry(address).load(0);
    const hits = streamStats.poolHits;
    const requests = server.fetch.mock.calls.length;
    const loader = createStreamingKtx2Loader(fakeKtx2Loader());
    await new Promise((resolve, reject) =>
        loader.load(address, resolve, undefined, reject)
    );
    expect(server.fetch.mock.calls.length).toBe(requests);
    expect(streamStats.poolHits).toBeGreaterThan(hits);
    releaseKtx2Entries(loader.urls);
});
