import { selectMarketplace } from "./Marketplace";
import { fetchArtworkHistory } from "@utils/artworks/history/client";

jest.mock("@utils/artworks/history/client", () => ({
    fetchArtworkHistory: jest.fn(async () => ({ success: true, value: [] })),
}));
jest.mock("./ObjktMarketplace", () => ({
    ObjktMarketplace: class {
        name = "objkt";
    },
}));

const asset: any = { contract_address: "0xabc", token_id: "7" };

it("serves Ethereum and Polygon artworks read-only, with no order lookups", async () => {
    global.fetch = jest.fn() as any;
    for (const [picked, chain] of [
        [{ blockchain: "ethereum" }, "ethereum"],
        [{ blockchain: "ethereum", marketplace: "matic" }, "polygon"],
    ] as const) {
        const marketplace = selectMarketplace(picked as any);
        expect(marketplace.readOnly).toBe(true);
        expect(await marketplace.getSellOrders(asset)).toBeNull();
        expect(await marketplace.getBuyOrders(asset)).toBeNull();
        expect(await marketplace.makeOffer(asset, null, 1, null)).toEqual({
            type: "Error",
            message: "Collect this artwork on OpenSea.",
        });
        await marketplace.getAssetHistory(asset);
        expect(fetchArtworkHistory).toHaveBeenLastCalledWith(
            asset,
            chain,
            undefined
        );
    }
    expect(global.fetch).not.toHaveBeenCalled();
});

it("keeps Tezos artworks on objkt", () => {
    expect(selectMarketplace({ blockchain: "tezos" } as any).name).toBe(
        "objkt"
    );
});
