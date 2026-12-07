jest.mock("@utils/solanaAssets", () => ({}));
jest.mock("@utils/ethereumAssets", () => ({}));
jest.mock("@utils/fetchOSChain", () => ({}));
jest.mock("@utils/tezosAssets", () => ({}));
jest.mock("@utils/counterpartyAssets", () => ({}));

import { cosmosAddressFromBytes } from "@utils/cosmosAddress";

import { parseQuery } from "./useInfiniteRemoteAssetsQuery";

const COLLECTION = cosmosAddressFromBytes(new Uint8Array(32).fill(3));
const ACCOUNT = cosmosAddressFromBytes(new Uint8Array(20).fill(5));

describe("parseQuery for Stargaze", () => {
    it.each([
        [COLLECTION, null],
        [`${COLLECTION}/42`, "42"],
        [`https://www.stargaze.zone/m/${COLLECTION}/tokens`, null],
        [`https://stargaze.zone/m/${COLLECTION}`, null],
        [`https://www.stargaze.zone/m/${COLLECTION}/42?ref=x`, "42"],
    ])("reads %s", (query, tokenId) => {
        expect(parseQuery(query)).toEqual({
            blockchain: "cosmos",
            collection: COLLECTION,
            tokenId,
            provider: "stargaze",
            type: tokenId ? "asset" : "collection",
        });
    });

    it("leaves accounts and other text alone", () => {
        expect(parseQuery(ACCOUNT)).toBeNull();
        expect(parseQuery("https://www.stargaze.zone/m/nope")).toBeNull();
        expect(parseQuery("clay pals")).toBeNull();
    });
});
