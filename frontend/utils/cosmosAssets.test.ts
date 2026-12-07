import { base64 } from "@scure/base";

import { cosmosAddressFromBytes } from "./cosmosAddress";

const REST = "https://rest.example";
const COLLECTION = cosmosAddressFromBytes(new Uint8Array(32).fill(3));
const OTHER_COLLECTION = cosmosAddressFromBytes(new Uint8Array(32).fill(4));
const OWNER = cosmosAddressFromBytes(new Uint8Array(20).fill(5));

jest.mock("@env", () => ({
    nodeEnv: {
        COSMOS_REST: "https://rest.example",
        COSMOS_NFT_COLLECTIONS: [] as string[],
    },
}));

/** The @env mock the freshly loaded module reads (modules reset per test). */
const env = () => jest.requireMock("@env").nodeEnv;

type Answer = (contract: string, msg: any) => any;

/** Answers smart queries; anything else fails like a missing contract. */
function chain(answer: Answer) {
    const fetchMock = jest.fn(async (url: string) => {
        const match = url.match(
            /^https:\/\/rest\.example\/cosmwasm\/wasm\/v1\/contract\/([a-z0-9]+)\/smart\/(.+)$/
        );
        if (!match) {
            return { ok: false, status: 404, json: async () => ({}) };
        }
        const msg = JSON.parse(
            new TextDecoder().decode(
                base64.decode(decodeURIComponent(match[2]))
            )
        );
        const data = answer(match[1], msg);
        if (data === undefined) {
            return {
                ok: false,
                status: 500,
                json: async () => ({ message: "query failed" }),
            };
        }
        return { ok: true, status: 200, json: async () => ({ data }) };
    });
    global.fetch = fetchMock as any;
    return fetchMock;
}

/** The messages sent, as `{ contract, msg }`. */
function sent(fetchMock: jest.Mock) {
    return fetchMock.mock.calls.map(([url]) => {
        const [, contract, query] = url.match(
            /contract\/([^/]+)\/smart\/(.+)$/
        );
        return {
            contract,
            msg: JSON.parse(
                new TextDecoder().decode(
                    base64.decode(decodeURIComponent(query))
                )
            ),
        };
    });
}

function collectionAnswers(tokenIds: string[]): Answer {
    return (contract, msg) => {
        if (msg.contract_info) return { name: "Clay Pals", symbol: "CLAY" };
        if (msg.collection_info)
            return {
                creator: OWNER,
                description: "A collection",
                image: "ipfs://QmCollection/logo.png",
            };
        if (msg.num_tokens) return { count: tokenIds.length };
        if (msg.nft_info)
            return {
                token_uri: null,
                extension: {
                    name: `Pal ${msg.nft_info.token_id}`,
                    image: `ipfs://QmImages/${msg.nft_info.token_id}.png`,
                },
            };
        if (msg.owner_of) return { owner: OWNER, approvals: [] };
        if (msg.tokens) {
            const start = msg.tokens.start_after
                ? tokenIds.indexOf(msg.tokens.start_after) + 1
                : 0;
            return {
                tokens: tokenIds.slice(start, start + msg.tokens.limit),
            };
        }
        if (msg.all_tokens) {
            const start = msg.all_tokens.start_after
                ? tokenIds.indexOf(msg.all_tokens.start_after) + 1
                : 0;
            return {
                tokens: tokenIds.slice(start, start + msg.all_tokens.limit),
            };
        }
        return undefined;
    };
}

let api: typeof import("./cosmosAssets");

beforeEach(() => {
    jest.resetModules();
    api = require("./cosmosAssets");
    env().COSMOS_NFT_COLLECTIONS = [];
});

describe("smartQuery", () => {
    it("asks the contract through the Hub's REST endpoint", async () => {
        const fetchMock = chain(() => ({ count: 3 }));
        await expect(
            api.smartQuery(COLLECTION, { num_tokens: {} })
        ).resolves.toEqual({ count: 3 });
        expect(fetchMock.mock.calls[0][0].startsWith(`${REST}/cosmwasm/`)).toBe(
            true
        );
        expect(sent(fetchMock)).toEqual([
            { contract: COLLECTION, msg: { num_tokens: {} } },
        ]);
    });

    it("refuses an address that is not a contract, without a request", async () => {
        const fetchMock = chain(() => ({}));
        await expect(api.smartQuery(OWNER, {})).rejects.toThrow(
            "Not a Cosmos contract"
        );
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("carries the chain's error message", async () => {
        chain(() => undefined);
        await expect(api.smartQuery(COLLECTION, {})).rejects.toThrow(
            "query failed"
        );
    });
});

describe("fetchCosmosAssetById", () => {
    it("formats a Stargaze token", async () => {
        chain(collectionAnswers(["1"]));
        const result = await api.fetchCosmosAssetById(COLLECTION, "1");
        expect(result.success).toBe(true);
        if (result.success !== true) return;
        expect(result.asset).toMatchObject({
            blockchain: "cosmos",
            marketplace: "stargaze",
            name: "Pal 1",
            contract_address: COLLECTION,
            token_id: "1",
            mime_type: "image/png",
            mimeType: "image/png",
            owner: { address: OWNER },
            creator: { address: OWNER },
            collection: { name: "Clay Pals" },
            external_link: `https://www.stargaze.zone/m/${COLLECTION}/1`,
        });
        expect(result.asset.image_url).toBe(
            "https://gw.ipfs-lens.dev/ipfs/QmImages/1.png"
        );
        // The studio's media check reads the IPFS hash from this form.
        expect(result.asset.image_original_url).toBe(
            "https://ipfs.io/ipfs/QmImages/1.png"
        );
    });

    it("reports a missing token as a failure", async () => {
        chain(() => undefined);
        await expect(
            api.fetchCosmosAssetById(COLLECTION, "404")
        ).resolves.toMatchObject({ success: false });
    });
});

describe("owned tokens", () => {
    it("pages through a collection with start_after", async () => {
        const ids = Array.from({ length: 150 }, (_, i) => String(i + 1));
        const fetchMock = chain(collectionAnswers(ids));
        await expect(
            api.fetchOwnedTokenIds(COLLECTION, OWNER)
        ).resolves.toEqual(ids);
        expect(
            sent(fetchMock).map(({ msg }) => msg.tokens.start_after)
        ).toEqual([undefined, "100"]);
    });

    it("lists one configured collection per page", async () => {
        env().COSMOS_NFT_COLLECTIONS = [COLLECTION, OTHER_COLLECTION];
        chain(collectionAnswers(["1", "2"]));
        const first = await api.fetchOwnedCosmosAssets(OWNER, 0);
        expect(first).toMatchObject({ hasMore: true });
        expect((first as any).assets.map((it) => it.token_id)).toEqual([
            "1",
            "2",
        ]);
        await expect(
            api.fetchOwnedCosmosAssets(OWNER, 1)
        ).resolves.toMatchObject({ hasMore: false });
        await expect(api.fetchOwnedCosmosAssets(OWNER, 2)).resolves.toEqual({
            assets: [],
            hasMore: false,
        });
    });

    it("lists nothing when no collections are configured", async () => {
        const fetchMock = chain(() => ({}));
        await expect(api.fetchOwnedCosmosAssets(OWNER, 0)).resolves.toEqual({
            assets: [],
            hasMore: false,
        });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("pages a whole collection by its last token id", async () => {
        const ids = Array.from({ length: 31 }, (_, i) => String(i + 1));
        chain(collectionAnswers(ids));
        const page = await api.fetchCosmosCollectionAssets(COLLECTION);
        expect(page.assets).toHaveLength(30);
        expect(page.next).toBe("30");
        const last = await api.fetchCosmosCollectionAssets(COLLECTION, "30");
        expect(last.assets.map((it) => it.token_id)).toEqual(["31"]);
        expect(last.next).toBeNull();
    });
});

describe("gating", () => {
    it("knows whether a wallet holds a token of the collection", async () => {
        const fetchMock = chain((_, msg) =>
            msg.tokens.owner === OWNER ? { tokens: ["9"] } : { tokens: [] }
        );
        await expect(
            api.isOwnerOfCosmosNft(OWNER, { address: COLLECTION })
        ).resolves.toEqual({ success: true, value: true });
        await expect(
            api.isOwnerOfCosmosNft(
                cosmosAddressFromBytes(new Uint8Array(20).fill(6)),
                { address: COLLECTION }
            )
        ).resolves.toEqual({ success: true, value: false });
        expect(sent(fetchMock)[0].msg).toEqual({
            tokens: { owner: OWNER, limit: 1 },
        });
    });

    it("fails rather than guessing when the chain can't be read", async () => {
        chain(() => undefined);
        await expect(
            api.isOwnerOfCosmosNft(OWNER, { address: COLLECTION })
        ).resolves.toMatchObject({ success: false });
    });

    it("finds a collection by contract, and refuses anything else", async () => {
        chain(collectionAnswers(["1"]));
        await expect(api.fetchCosmosCollection(COLLECTION)).resolves.toEqual({
            success: true,
            value: [
                expect.objectContaining({
                    address: COLLECTION,
                    slug: COLLECTION,
                    name: "Clay Pals",
                    blockchain: "cosmos",
                }),
            ],
        });
        await expect(
            api.fetchCosmosCollection("clay pals")
        ).resolves.toMatchObject({ success: false });
    });
});

describe("public servers that rate-limit", () => {
    const ok = (data: any) => ({
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => ({ data }),
    });
    const tooMany = {
        ok: false,
        status: 429,
        // A short Retry-After keeps the test fast.
        headers: {
            get: (name: string) => (name === "retry-after" ? "0.01" : null),
        },
        json: async () => ({ message: "rate limited" }),
    };

    it("waits and asks again when told to (429)", async () => {
        const fetchMock = jest
            .fn()
            .mockResolvedValueOnce(tooMany)
            .mockResolvedValueOnce(ok({ count: 9995 }));
        global.fetch = fetchMock as any;
        await expect(
            api.smartQuery(COLLECTION, { num_tokens: {} })
        ).resolves.toEqual({ count: 9995 });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("gives up after a few retries", async () => {
        const fetchMock = jest.fn().mockResolvedValue(tooMany);
        global.fetch = fetchMock as any;
        await expect(
            api.smartQuery(COLLECTION, { num_tokens: {} })
        ).rejects.toThrow("rate limited");
        expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it("keeps at most four requests in flight", async () => {
        let now = 0;
        let most = 0;
        global.fetch = jest.fn(async () => {
            most = Math.max(most, ++now);
            await new Promise((resolve) => setTimeout(resolve, 5));
            now--;
            return ok({ count: 1 });
        }) as any;
        await Promise.all(
            Array.from({ length: 12 }, () =>
                api.smartQuery(COLLECTION, { num_tokens: {} })
            )
        );
        expect(most).toBe(4);
    });

    it("browses a collection without asking each token's owner", async () => {
        const fetchMock = chain(collectionAnswers(["1", "2"]));
        const page = await api.fetchCosmosCollectionAssets(COLLECTION);
        expect(page.assets).toHaveLength(2);
        expect(sent(fetchMock).some(({ msg }) => msg.owner_of)).toBe(false);
    });

    it("says why when no token of a page can be read", async () => {
        chain((_, msg) =>
            msg.all_tokens ? { tokens: ["1", "2"] } : undefined
        );
        await expect(
            api.fetchCosmosCollectionAssets(COLLECTION)
        ).rejects.toThrow(
            "Could not read the collection's tokens: query failed"
        );
    });
});

describe("token metadata", () => {
    it("reads an IPFS token_uri through the Stargaze gateways in order", () => {
        expect(api.metadataUrls("ipfs://QmMeta/1")).toEqual([
            "https://gw.ipfs-lens.dev/ipfs/QmMeta/1",
            "https://ipfs.filebase.io/ipfs/QmMeta/1",
            "https://cyber.mypinata.cloud/ipfs/QmMeta/1",
        ]);
        expect(api.metadataUrls("https://example.com/1.json")).toEqual([
            "https://example.com/1.json",
        ]);
    });
});

describe("cancelled requests", () => {
    it("rejects as a cancellation, not as a collection failure", async () => {
        const controller = new AbortController();
        global.fetch = jest.fn(async (url: string) => {
            // The all_tokens query (base64 of {"all_tokens":...}) answers.
            if (url.includes("eyJhbGxfdG9rZW5z"))
                return {
                    ok: true,
                    status: 200,
                    headers: { get: () => null },
                    json: async () => ({ data: { tokens: ["1", "2"] } }),
                };
            controller.abort();
            throw new DOMException(
                "signal is aborted without reason",
                "AbortError"
            );
        }) as any;
        const error = await api
            .fetchCosmosCollectionAssets(
                COLLECTION,
                undefined,
                controller.signal
            )
            .catch((err) => err);
        expect(error.name).toBe("AbortError");
        expect(error.message).not.toMatch(/Could not read the collection/);
    });
});
