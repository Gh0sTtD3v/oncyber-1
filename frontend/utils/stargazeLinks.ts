/**
 * Stargaze pages for a collection and a token. This is the stargaze.zone path
 * used before the move to the Cosmos Hub; Stargaze says old links redirect to
 * the Hub version.
 */
const STARGAZE = "https://www.stargaze.zone";

export function stargazeTokenUrl(contract: string, tokenId: string) {
    return `${STARGAZE}/m/${contract}/${encodeURIComponent(tokenId)}`;
}

export function stargazeCollectionUrl(contract: string) {
    return `${STARGAZE}/m/${contract}/tokens`;
}
