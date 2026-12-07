import { base64 } from "@scure/base";

import { nodeEnv } from "@env";
import type { FetchedAsset } from "@uitypes/Asset";
import type { CollectionData } from "@uitypes/experience";

import { isCosmosContract, toCosmosAddress } from "./cosmosAddress";
import { Failure, Result, Success } from "./js";
import { getMimeType } from "./mimeUtils";
import { stargazeCollectionUrl, stargazeTokenUrl } from "./stargazeLinks";
import { IPFS, ipfsCID, ipfsToHttp, STARGAZE_IPFS_GATEWAYS } from "./urlUtils";

/**
 * Stargaze NFTs, read from the chain. Since Stargaze moved to the Cosmos Hub
 * its collections are CW721 contracts there, and its indexer is not public,
 * so everything here is a CosmWasm smart query against a collection contract
 * through the Hub's REST endpoint (`NEXT_PUBLIC_COSMOS_REST`).
 *
 * A wallet's NFTs can only be listed per collection: the chain has no index
 * of every token an address holds.
 */

/** cw721-base caps `tokens` and `all_tokens` pages at 100. */
const MAX_PAGE = 100;
/** Tokens shown per page when browsing a whole collection. */
const COLLECTION_PAGE = 30;
/** Most tokens read for one owner in one collection. */
const MAX_OWNED_PER_COLLECTION = 500;

/** Where an owner or creator address opens: a Cosmos Hub explorer. */
const ACCOUNT_BASE_URL = "https://www.mintscan.io/cosmos/address";

export class CosmosQueryError extends Error {}

/**
 * Public REST servers rate-limit hard (HTTP 429 after a handful of requests
 * at once), and a page of tokens is dozens of queries: at most this many are
 * in flight, the rest wait their turn.
 */
const MAX_IN_FLIGHT = 4;
/** Times a query asked to wait (429) is sent again. */
const MAX_RETRIES = 2;
/** Longest wait honoured from a Retry-After header. */
const MAX_RETRY_WAIT_MS = 5000;

/** Runs tasks with at most `max` of them in flight; the rest wait. */
function limiter(max: number) {
    let inFlight = 0;
    const waiting: Array<() => void> = [];
    return async function limited<T>(task: () => Promise<T>): Promise<T> {
        if (inFlight >= max)
            await new Promise<void>((resolve) => waiting.push(resolve));
        inFlight++;
        try {
            return await task();
        } finally {
            inFlight--;
            waiting.shift()?.();
        }
    };
}

const limited = limiter(MAX_IN_FLIGHT);

/**
 * Token metadata reads, kept apart from chain queries. Public IPFS gateways
 * refuse bursts too (Filebase answers 429 past one or two at a time).
 */
const MAX_METADATA_IN_FLIGHT = 6;
const metadataLimited = limiter(MAX_METADATA_IN_FLIGHT);

function retryDelay(res: Response, attempt: number) {
    const seconds = Number(res.headers?.get?.("retry-after"));
    const ms = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0;
    return Math.min(ms || 1000 * 2 ** attempt, MAX_RETRY_WAIT_MS);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A CosmWasm smart query; resolves to the contract's `data`. */
export async function smartQuery<T>(
    contract: string,
    msg: object,
    signal?: AbortSignal
): Promise<T> {
    if (!isCosmosContract(contract))
        throw new CosmosQueryError("Not a Cosmos contract: " + contract);
    const query = base64.encode(new TextEncoder().encode(JSON.stringify(msg)));
    const url = `${
        nodeEnv.COSMOS_REST
    }/cosmwasm/wasm/v1/contract/${contract}/smart/${encodeURIComponent(query)}`;

    for (let attempt = 0; ; attempt++) {
        const res = await limited(() => fetch(url, { signal }));
        if (res.status === 429 && attempt < MAX_RETRIES) {
            await sleep(retryDelay(res, attempt));
            continue;
        }
        const body = await res.json().catch(() => null);
        if (!res.ok || body == null || !("data" in body))
            throw new CosmosQueryError(
                body?.message || `Query failed (${res.status})`
            );
        return body.data as T;
    }
}

interface NftInfo {
    token_uri?: string | null;
    extension?: Record<string, any> | null;
}

interface TokenMetadata {
    name?: string;
    description?: string;
    image?: string;
    animation_url?: string;
    external_url?: string;
}

interface CollectionInfo {
    name?: string;
    image?: string;
    creator?: string;
    description?: string;
}

const collectionCache = new Map<string, Promise<CollectionInfo>>();

/** Name and image of a collection; whatever the contract answers to. */
export function fetchCollectionInfo(
    contract: string,
    signal?: AbortSignal
): Promise<CollectionInfo> {
    let cached = collectionCache.get(contract);
    if (!cached) {
        cached = (async () => {
            const [contractInfo, stargazeInfo] = await Promise.all([
                smartQuery<{ name?: string }>(
                    contract,
                    { contract_info: {} },
                    signal
                ).catch(() => null),
                // sg721 collections answer `collection_info`; newer cw721
                // releases moved it to `get_collection_info_and_extension`.
                smartQuery<any>(contract, { collection_info: {} }, signal)
                    .catch(() =>
                        smartQuery<any>(
                            contract,
                            { get_collection_info_and_extension: {} },
                            signal
                        )
                    )
                    .catch(() => null),
            ]);
            const extension = stargazeInfo?.extension || stargazeInfo || {};
            return {
                name: contractInfo?.name || stargazeInfo?.name,
                image: extension.image || undefined,
                creator: stargazeInfo?.creator || undefined,
                description: extension.description || undefined,
            };
        })();
        // A failed read is retried next time instead of being kept.
        cached.catch(() => collectionCache.delete(contract));
        collectionCache.set(contract, cached);
    }
    return cached;
}

/**
 * The token's metadata: the contract's own extension when it carries one,
 * else the JSON its `token_uri` names. Only read in the browser, which loads
 * the same media anyway; a server never fetches a URL a contract chose.
 */
async function readMetadata(
    info: NftInfo,
    signal?: AbortSignal
): Promise<TokenMetadata> {
    const extension = info.extension || {};
    if (extension.image || extension.animation_url) return extension;
    if (!info.token_uri || typeof window === "undefined") return extension;
    let failure = "";
    for (const url of metadataUrls(info.token_uri)) {
        // A gateway still searching IPFS can hang for half a minute: give
        // each one a limit and move on to the next.
        const attempt = new AbortController();
        const onAbort = () => attempt.abort();
        signal?.addEventListener("abort", onAbort);
        const timer = setTimeout(onAbort, METADATA_TIMEOUT_MS);
        try {
            const res = await metadataLimited(() =>
                fetch(url, { signal: attempt.signal })
            );
            if (res.ok) return { ...extension, ...(await res.json()) };
            failure = `${url} answered ${res.status}`;
        } catch (err) {
            if (signal?.aborted) throw err;
            failure = `${url}: ${err?.message || err}`;
        } finally {
            clearTimeout(timer);
            signal?.removeEventListener("abort", onAbort);
        }
    }
    // Without its metadata a token has no image, and the studio can only
    // say "Failed to fetch media info": name the real cause here.
    console.warn("[Stargaze] could not read token metadata", failure);
    return extension;
}

const METADATA_TIMEOUT_MS = 10_000;

/**
 * Where a token_uri can be read, in the order of STARGAZE_IPFS_GATEWAYS
 * (utils/urlUtils), which says why.
 */
export function metadataUrls(tokenUri: string): string[] {
    const cid = ipfsCID(tokenUri);
    if (!cid) return [tokenUri];
    return IPFS.gateway(cid, ...STARGAZE_IPFS_GATEWAYS);
}

/** An IPFS link as the browser loads it: the first Stargaze gateway. */
function viewUrl(uri?: string) {
    if (!uri) return undefined;
    const cid = ipfsCID(uri);
    return cid ? IPFS.gateway(cid, STARGAZE_IPFS_GATEWAYS[0])[0] : uri;
}

/** An Oncyber asset from a token's on-chain data. */
export function formatCosmosAsset({
    contract,
    tokenId,
    metadata,
    collection,
    owner,
}: {
    contract: string;
    tokenId: string;
    metadata: TokenMetadata;
    collection: CollectionInfo;
    owner?: string;
}): FetchedAsset & { mimeType?: string } {
    // Shown through Oncyber's gateway; the "original" fields keep the plain
    // IPFS form, from which the studio's media check tries its own gateways.
    const image = viewUrl(metadata.image);
    const animation = viewUrl(metadata.animation_url);
    const imageOriginal = metadata.image
        ? ipfsToHttp(metadata.image)
        : undefined;
    const animationOriginal = metadata.animation_url
        ? ipfsToHttp(metadata.animation_url)
        : undefined;
    const mime =
        getMimeType(animation || image || "") ||
        (animation ? undefined : image ? "image/png" : undefined);
    const link = stargazeTokenUrl(contract, tokenId);

    return {
        blockchain: "cosmos",
        marketplace: "stargaze",
        provider: "Stargaze",
        name: metadata.name || `${collection.name || "Token"} #${tokenId}`,
        description: metadata.description || "",
        image_url: image,
        image_preview_url: image,
        image_original_url: imageOriginal,
        image_original_preview_url: image,
        animation_url: animation,
        animation_original_url: animationOriginal,
        mime_type: mime,
        // formatAsset (utils/formatAssets) reads this spelling.
        mimeType: mime,
        original_mime_type: mime,
        account_base_url: ACCOUNT_BASE_URL,
        contract_address: contract,
        token_address: contract,
        token_id: tokenId,
        external_link: link,
        collection: {
            name: collection.name,
            image_url: viewUrl(collection.image),
            external_url: stargazeCollectionUrl(contract),
        },
        owner: owner ? { address: owner, user: {} } : undefined,
        creator: collection.creator
            ? { address: collection.creator, user: {} }
            : undefined,
        isOwned: !!owner,
    };
}

/**
 * One token. `owner` is its holder when known; `null` skips asking the chain
 * (browsing a collection, where a query per token would double the load).
 */
async function loadToken(
    contract: string,
    tokenId: string,
    owner: string | null | undefined,
    signal?: AbortSignal
) {
    const [info, collection, ownerOf] = await Promise.all([
        smartQuery<NftInfo>(
            contract,
            { nft_info: { token_id: tokenId } },
            signal
        ),
        fetchCollectionInfo(contract, signal),
        owner !== undefined
            ? Promise.resolve(owner ? { owner } : null)
            : smartQuery<{ owner: string }>(
                  contract,
                  { owner_of: { token_id: tokenId } },
                  signal
              ).catch(() => null),
    ]);
    const metadata = await readMetadata(info, signal);
    return formatCosmosAsset({
        contract,
        tokenId,
        metadata,
        collection,
        owner: ownerOf?.owner,
    });
}

export async function fetchCosmosAssetById(
    contract: string,
    tokenId: string,
    signal?: AbortSignal
): Promise<
    { success: true; asset: FetchedAsset } | { success: false; error: string }
> {
    try {
        return {
            success: true,
            asset: await loadToken(contract, tokenId, undefined, signal),
        };
    } catch (err) {
        return { success: false, error: err?.message || "Token not found" };
    }
}

/** Token ids `owner` holds in one collection. */
export async function fetchOwnedTokenIds(
    contract: string,
    owner: string,
    signal?: AbortSignal
): Promise<string[]> {
    const ids: string[] = [];
    let start_after: string | undefined;
    while (ids.length < MAX_OWNED_PER_COLLECTION) {
        const { tokens } = await smartQuery<{ tokens: string[] }>(
            contract,
            { tokens: { owner, start_after, limit: MAX_PAGE } },
            signal
        );
        ids.push(...tokens);
        if (tokens.length < MAX_PAGE) break;
        start_after = tokens[tokens.length - 1];
    }
    return ids;
}

/** `owner`'s NFTs in one collection. */
export async function fetchOwnedCosmosCollectionAssets(
    contract: string,
    owner: string,
    signal?: AbortSignal
): Promise<FetchedAsset[]> {
    const holder = toCosmosAddress(owner);
    if (!holder) return [];
    const ids = await fetchOwnedTokenIds(contract, holder, signal);
    const assets = await Promise.all(
        ids.map((id) =>
            loadToken(contract, id, holder, signal).catch(() => null)
        )
    );
    return assets.filter(Boolean);
}

/**
 * A wallet's NFTs, one configured collection per page
 * (`NEXT_PUBLIC_COSMOS_NFT_COLLECTIONS`).
 */
export async function fetchOwnedCosmosAssets(owner: string, page: any = 0) {
    const collections = nodeEnv.COSMOS_NFT_COLLECTIONS;
    const index = typeof page === "number" && page > 0 ? page : 0;
    if (index >= collections.length) return { assets: [], hasMore: false };
    try {
        return {
            assets: await fetchOwnedCosmosCollectionAssets(
                collections[index],
                owner
            ),
            hasMore: index + 1 < collections.length,
        };
    } catch (error) {
        console.warn("[Stargaze] could not read Cosmos NFTs", error);
        return { hasError: true, error };
    }
}

/** One page of a whole collection, continuing after token id `after`. */
export async function fetchCosmosCollectionAssets(
    contract: string,
    after?: string,
    signal?: AbortSignal
) {
    const { tokens } = await smartQuery<{ tokens: string[] }>(
        contract,
        {
            all_tokens: {
                start_after: after || undefined,
                limit: COLLECTION_PAGE,
            },
        },
        signal
    );
    let firstError: Error | null = null;
    const assets = await Promise.all(
        tokens.map((id) =>
            loadToken(contract, id, null, signal).catch((err) => {
                firstError ??= err;
                return null;
            })
        )
    );
    // A cancelled page (the panel moved on) is not a failure: pass it on
    // as the cancellation it is.
    signal?.throwIfAborted();
    // Every token failing is the server, not the tokens: say so.
    if (tokens.length > 0 && !assets.some(Boolean))
        throw new CosmosQueryError(
            `Could not read the collection's tokens: ${firstError?.message}`
        );
    return {
        assets: assets.filter(Boolean),
        hasMore: tokens.length === COLLECTION_PAGE,
        next:
            tokens.length === COLLECTION_PAGE
                ? tokens[tokens.length - 1]
                : null,
    };
}

/** Whether `owner` holds at least one token of the collection. */
export async function isOwnerOfCosmosNft(
    owner: string,
    filter: { address?: string }
): Promise<Result<boolean>> {
    const holder = toCosmosAddress(owner);
    if (!holder || !filter.address || !isCosmosContract(filter.address))
        return Failure("A Cosmos wallet and collection address are needed");
    try {
        const { tokens } = await smartQuery<{ tokens: string[] }>(
            filter.address,
            { tokens: { owner: holder, limit: 1 } }
        );
        return Success(tokens.length > 0);
    } catch (err) {
        return Failure(err?.message || "Could not read the collection");
    }
}

function toCollectionData(
    contract: string,
    info: CollectionInfo
): CollectionData {
    return {
        slug: contract,
        address: contract,
        name: info.name || contract,
        image: info.image ? ipfsToHttp(info.image) : undefined,
        blockchain: "cosmos",
    };
}

/** A collection by its contract address, for gating. */
export async function fetchCosmosCollection(
    query: string
): Promise<Result<CollectionData[]>> {
    const contract = query?.trim();
    if (!isCosmosContract(contract))
        return Failure("Paste the collection's cosmos1… contract address");
    try {
        // `num_tokens` proves the address is a CW721 collection.
        await smartQuery(contract, { num_tokens: {} });
        const info = await fetchCollectionInfo(contract);
        return Success([toCollectionData(contract, info)]);
    } catch (err) {
        return Failure(err?.message || "Not an NFT collection");
    }
}

/** The configured collections in which `owner` holds a token. */
export async function fetchCosmosUserCollections(
    owner: string
): Promise<Result<CollectionData[]>> {
    const holder = toCosmosAddress(owner);
    if (!holder) return Failure("Not a Cosmos address");
    const held = await Promise.all(
        nodeEnv.COSMOS_NFT_COLLECTIONS.map(async (contract) => {
            const owns = await isOwnerOfCosmosNft(holder, {
                address: contract,
            });
            if (!owns.success || !owns.value) return null;
            return toCollectionData(
                contract,
                await fetchCollectionInfo(contract).catch(() => ({}))
            );
        })
    );
    return Success(held.filter(Boolean));
}
