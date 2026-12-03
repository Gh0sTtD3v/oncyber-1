interface TitledAsset {
    name?: string;
    collection?: { name?: string } | string;
    token_id?: string | number;
    contract_address?: string;
}

/**
 * An artwork's title wherever it is shown: its own name, else its
 * collection and number, else its contract. Never "undefined #undefined".
 */
export function artworkTitle(asset: TitledAsset | null | undefined): string {
    const name = typeof asset?.name === "string" ? asset.name.trim() : "";
    if (name) return name;
    const collection =
        typeof asset?.collection === "string"
            ? asset.collection
            : asset?.collection?.name;
    if (collection) {
        return asset.token_id != null && asset.token_id !== ""
            ? `${collection} #${asset.token_id}`
            : collection;
    }
    return asset?.contract_address || "Untitled artwork";
}
