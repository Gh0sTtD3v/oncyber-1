import type { AssetAccount, FetchedAsset } from "../../@types/Asset";

function accountId(account?: AssetAccount) {
    const address = account?.address?.trim();
    return address?.startsWith("0x") ? address.toLowerCase() : address;
}

function presentFields<T extends object>(value?: T): Partial<T> {
    return Object.fromEntries(
        Object.entries(value || {}).filter(
            ([, field]) => field != null && field !== ""
        )
    ) as Partial<T>;
}

function mergeAccount(saved?: AssetAccount, refreshed?: AssetAccount) {
    if (!accountId(refreshed)) return saved;
    // Never attach the previous owner's name/avatar to a different address.
    if (accountId(saved) !== accountId(refreshed)) return refreshed;
    return {
        ...saved,
        ...presentFields(refreshed),
        user: { ...saved?.user, ...presentFields(refreshed?.user) },
    };
}

/** A marketplace's URL handle for a collection ("boredapeyachtclub"). */
const SLUG = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;

/**
 * Some refreshes name the collection only by its handle. A handle, or no
 * name at all, never replaces the readable name saved with the space.
 */
function mergeCollection(
    saved?: FetchedAsset["collection"],
    refreshed?: FetchedAsset["collection"]
) {
    if (!refreshed) return saved;
    const savedName = saved?.name?.trim();
    const name = refreshed.name?.trim();
    const keepSaved = !!savedName && (!name || SLUG.test(name));
    return {
        ...saved,
        ...presentFields(refreshed),
        name: keepSaved ? savedName : name || savedName,
    };
}

/** Metadata-only responses omit attribution; omission is not an ownership change. */
export function mergeArtworkMetadata<T extends FetchedAsset>(
    saved: T,
    refreshed: FetchedAsset
): T {
    const ownerChanged =
        !!accountId(refreshed.owner) &&
        accountId(refreshed.owner) !== accountId(saved.owner);
    return {
        ...saved,
        ...refreshed,
        // An empty refreshed title keeps the saved one.
        name: refreshed.name?.trim() ? refreshed.name : saved.name,
        collection: mergeCollection(saved.collection, refreshed.collection),
        owner: mergeAccount(saved.owner, refreshed.owner),
        creator: mergeAccount(saved.creator, refreshed.creator),
        ownerships:
            refreshed.ownerships ??
            (ownerChanged ? undefined : saved.ownerships),
        supply: refreshed.supply ?? saved.supply,
    };
}
