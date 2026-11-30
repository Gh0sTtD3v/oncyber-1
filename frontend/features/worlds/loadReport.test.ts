import { loadReport } from "./loadReport";

const file = (name: string, transferSize: number, startTime = 0) => ({
    name,
    transferSize,
    encodedBodySize: 1000,
    duration: 10,
    startTime,
});

test("names a file fetched twice over the network, and what it cost", () => {
    const lines = loadReport(
        [
            file("https://x.test/room.glb?v=1", 2048 * 1024),
            file("https://x.test/room.glb?v=2", 2048 * 1024, 500),
            file("https://x.test/a.js", 1024),
        ],
        []
    );
    expect(lines[0]).toMatch(/fetched 3 files, 4097 KB over the network/);
    expect(lines).toContain(
        "fetched twice: https://x.test/room.glb ×2, 2048 KB again over the network"
    );
});

test("says when nothing was fetched twice and the thread was never held", () => {
    const lines = loadReport([file("https://x.test/a.js", 0)], []);
    expect(lines).toContain("fetched twice: nothing");
    expect(lines).toContain("thread held: nothing over 100 ms");
    expect(lines[0]).toMatch(/1 from the cache/);
});

test("lists the longest holds first", () => {
    const lines = loadReport(
        [],
        [
            { startTime: 100, duration: 150 },
            { startTime: 900, duration: 600, what: "main.js parse 590 ms" },
        ]
    );
    expect(lines.filter((line) => line.startsWith("thread held"))).toEqual([
        "thread held 600 ms at 900 ms: main.js parse 590 ms",
        "thread held 150 ms at 100 ms",
    ]);
});
