// createBuyOrder,
// fulfillOrder,
// fetchOrders,
// getSellOrders,

import { Asset } from "@uitypes/Asset";
import { WalletConnection } from "./connect";
import { ObjktMarketplace } from "./ObjktMarketplace";
import { OpenSeaMarketplace } from "./OpenSeaMarketplace";
import { Marketplace } from "./types/Marketplace";

export type { AssetEvent } from "./types/AssetEvent";
export type { PriceData, PriceDataItem } from "./types/PriceData";
export type { SellOrder, BuyOrder } from "./types/SellOrder";
export type {
    FullfillError,
    FullfillResult,
    MakeOfferResult,
    Marketplace,
} from "./types/Marketplace";

const ethereumMarketplace = new OpenSeaMarketplace("ethereum");
const polygonMarketplace = new OpenSeaMarketplace("polygon");
const objktMarketplace = new ObjktMarketplace();

const marketplaces = {
    objkt: objktMarketplace,
    // defaults
    ethereum: ethereumMarketplace,
    tezos: objktMarketplace,
};

export function selectMarketplace(
    asset: Pick<Asset, "blockchain" | "marketplace">
) {
    if (asset.marketplace === "matic" || asset.marketplace === "polygon") {
        return polygonMarketplace;
    }

    if (asset.blockchain === "ethereum") {
        return ethereumMarketplace;
    }
    return marketplaces[asset.marketplace || asset.blockchain];
}

export function isValidConnection<W extends WalletConnection, O>(
    marketplace: Marketplace<O, W>,
    connection?: WalletConnection
): connection is W {
    if (connection.type === "ethereum") {
        return marketplace instanceof OpenSeaMarketplace;
    }
    if (connection.type === "tezos") {
        return marketplace instanceof ObjktMarketplace;
    }
    return false;
}
