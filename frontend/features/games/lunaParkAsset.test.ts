import inventory from "../../luna-park.files.json";

const build = {
    deployment: "dpl_abcdefghij",
    release: inventory.release.slice(0, 16),
    root: `/api/luna-park/dpl_abcdefghij/${inventory.release.slice(0, 16)}/`,
    origin: "https://park.example",
};
let mockServed: typeof build | null = build;
jest.mock("./lunaParkServer", () => ({
    parkDeployment: () => mockServed,
}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const parkAsset = require("../../pages/api/luna-park/[...asset].js").default;

// The smallest file that is not the frame document.
const [name, item] = Object.entries(
    inventory.files as Record<string, { bytes: number; mime: string }>
)
    .filter(([key]) => key !== "index.html")
    .sort((a, b) => a[1].bytes - b[1].bytes)[0];

async function ask(key: string, headers: Record<string, string> = {}) {
    const sent = new Map<string, string>();
    const res: any = {
        statusCode: 0,
        setHeader: (k: string, v: unknown) => sent.set(k.toLowerCase(), `${v}`),
        removeHeader: (k: string) => sent.delete(k.toLowerCase()),
        end: jest.fn(),
    };
    await parkAsset(
        {
            method: "HEAD",
            url: build.root + key,
            query: {
                asset: [build.deployment, build.release, ...key.split("/")],
            },
            headers,
        },
        res
    );
    return { status: res.statusCode, header: (k: string) => sent.get(k) };
}

beforeEach(() => {
    mockServed = build;
});

it("lets browsers and the CDN keep a park file, whose address never changes", async () => {
    const got = await ask(name, { origin: "null" });
    expect(got.status).toBe(200);
    expect(got.header("content-length")).toBe(`${item.bytes}`);
    expect(got.header("cache-control")).toBe(
        "public, max-age=31536000, immutable"
    );
    expect(got.header("vercel-cdn-cache-control")).toBe("max-age=31536000");
    // One stored copy for the game's opaque frame, one for anyone else.
    expect(got.header("vary")).toBe("Origin");
    expect(got.header("access-control-allow-origin")).toBe("null");
    expect(
        (await ask(name)).header("access-control-allow-origin")
    ).toBeUndefined();
});

it("keeps a part of a file out of the CDN", async () => {
    const got = await ask(name, { range: "bytes=0-0" });
    expect(got.status).toBe(206);
    expect(got.header("cache-control")).toBe(
        "public, max-age=31536000, immutable"
    );
    expect(got.header("vercel-cdn-cache-control")).toBe("no-store");
});

it("never stores the frame document, and serves it only to a frame", async () => {
    const framed = await ask("index.html", { "sec-fetch-dest": "iframe" });
    expect(framed.status).toBe(200);
    expect(framed.header("cache-control")).toBe("private, no-store, max-age=0");
    expect(framed.header("vercel-cdn-cache-control")).toBe("no-store");
    expect(framed.header("content-security-policy")).toContain("sandbox");
    expect(framed.header("access-control-allow-origin")).toBeUndefined();
    const fetched = await ask("index.html", { origin: "null" });
    expect(fetched.status).toBe(404);
});

it("never stores a refusal, and lets the game read it", async () => {
    for (const refused of [
        await ask("no-such-file.webp", { origin: "null" }),
        await ((mockServed = null), ask(name, { origin: "null" })),
    ]) {
        expect(refused.status).toBe(404);
        expect(refused.header("cache-control")).toBe(
            "private, no-store, max-age=0"
        );
        expect(refused.header("vercel-cdn-cache-control")).toBe("no-store");
        expect(refused.header("access-control-allow-origin")).toBe("null");
    }
});
