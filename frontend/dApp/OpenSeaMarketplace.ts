import { Asset } from "@uitypes/Asset";
import { fetchArtworkHistory } from "@utils/artworks/history/client";
import { Result } from "@utils/js";
import { EthereumConnection } from "./connect";
import {
    AssetEvent,
    BuyOrder,
    FullfillResult,
    MakeOfferResult,
    Marketplace,
    SellOrder,
} from "./Marketplace";

export type EvmChain = "ethereum" | "polygon";

const READ_ONLY_MESSAGE = "Collect this artwork on OpenSea.";

/**
 * Ethereum and Polygon artworks. Orders used to come from a hosted
 * order-book API that has shut down, so artworks on these chains are
 * read-only here: the history comes from our own `/api/artwork-history`
 * route (OpenSea events), and buying or offering happens on OpenSea through
 * the marketplace link the artwork window shows.
 */
export class OpenSeaMarketplace
    implements Marketplace<never, EthereumConnection>
{
    name = "opensea";
    readOnly = true;
    chain: EvmChain;

    constructor(chain: EvmChain = "ethereum") {
        this.chain = chain;
    }

    async getSellOrder(_asset: Asset): Promise<SellOrder<never>> {
        return null;
    }

    async getSellOrders(_asset: Asset): Promise<SellOrder<never>[]> {
        return null;
    }

    async getBuyOrders(_asset: Asset): Promise<BuyOrder[]> {
        return null;
    }

    async fullfillOrder(): Promise<FullfillResult> {
        return {
            type: "Error",
            errorCode: "OTHER",
            message: READ_ONLY_MESSAGE,
        };
    }

    async makeOffer(): Promise<MakeOfferResult> {
        return { type: "Error", message: READ_ONLY_MESSAGE };
    }

    getAssetHistory = (
        asset: Asset,
        abort?: AbortSignal
    ): Promise<Result<AssetEvent[]>> =>
        fetchArtworkHistory(asset, this.chain, abort);
}
