/** @jest-environment node */
import { cosmosAddressFromBytes } from "@utils/cosmosAddress";

const mockPublicFetch = jest.fn();
const mockSmartQuery = jest.fn();
jest.mock("@utils/net/publicFetch", () => ({
    publicFetch: (...args) => mockPublicFetch(...args),
}));
jest.mock("@utils/cosmosAssets", () => ({
    smartQuery: (...args) => mockSmartQuery(...args),
}));
jest.mock("@utils/rpc/server", () => ({
    proc: (opts) => opts,
    NoApi: () => null,
}));

const CONTRACT = cosmosAddressFromBytes(new Uint8Array(32).fill(7));

const page = (status: number, html = "") => ({
    status,
    url: "",
    headers: {},
    body: Buffer.from(html),
});

let resolveStargazeName: typeof import("./resolveStargazeName").resolveStargazeName;

beforeEach(() => {
    jest.resetModules();
    mockPublicFetch.mockReset();
    mockSmartQuery.mockReset().mockResolvedValue({ count: 9995 });
    ({ resolveStargazeName } = require("./resolveStargazeName"));
});

test("reads the contract from the collection page and checks it on chain", async () => {
    mockPublicFetch.mockResolvedValue(
        page(200, `\\"contractAddr\\",\\"${CONTRACT}\\"`)
    );
    await expect(resolveStargazeName("BadKids")).resolves.toEqual({
        success: true,
        contract: CONTRACT,
    });
    expect(mockPublicFetch).toHaveBeenCalledWith(
        "https://stargaze.zone/m/badkids",
        expect.objectContaining({ accept: "text/html" })
    );
    expect(mockSmartQuery).toHaveBeenCalledWith(CONTRACT, { num_tokens: {} });

    // Remembered: no second page read.
    await resolveStargazeName("badkids");
    expect(mockPublicFetch).toHaveBeenCalledTimes(1);
});

test("an unknown name is remembered for a while, then asked again", async () => {
    mockPublicFetch.mockResolvedValue(page(404));
    const at = 1_000_000;
    await expect(resolveStargazeName("nope", at)).resolves.toMatchObject({
        success: false,
        message: "Stargaze collection not found",
    });
    await resolveStargazeName("nope", at + 60_000);
    expect(mockPublicFetch).toHaveBeenCalledTimes(1);
    await resolveStargazeName("nope", at + 6 * 60_000);
    expect(mockPublicFetch).toHaveBeenCalledTimes(2);
});

test("a server error from stargaze.zone isn't remembered", async () => {
    mockPublicFetch.mockResolvedValue(page(503));
    await expect(resolveStargazeName("badkids")).resolves.toMatchObject({
        success: false,
        message: "stargaze.zone answered 503",
    });
    await resolveStargazeName("badkids");
    expect(mockPublicFetch).toHaveBeenCalledTimes(2);
});

test("a contract the chain can't read as a collection is refused", async () => {
    mockPublicFetch.mockResolvedValue(
        page(200, `"contractAddr","${CONTRACT}"`)
    );
    mockSmartQuery.mockRejectedValue(new Error("no such contract"));
    await expect(resolveStargazeName("badkids")).resolves.toMatchObject({
        success: false,
    });
});

test("names that aren't Stargaze names never reach the network", async () => {
    await expect(resolveStargazeName("../../admin")).resolves.toMatchObject({
        success: false,
    });
    expect(mockPublicFetch).not.toHaveBeenCalled();
});
