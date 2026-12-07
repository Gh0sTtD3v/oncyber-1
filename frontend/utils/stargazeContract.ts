import AssetService from "@api/asset/_api";
import { isCosmosContract } from "@utils/cosmosAddress";

const resolved = new Map<string, Promise<string>>();

/**
 * The collection contract for a stargaze.zone link's collection part: either
 * the contract itself, or a name the server looks up on stargaze.zone.
 * Rejects with the server's reason when the name can't be resolved.
 */
export function stargazeContract(collection: string): Promise<string> {
    if (isCosmosContract(collection)) return Promise.resolve(collection);
    const key = collection.toLowerCase();
    let lookup = resolved.get(key);
    if (!lookup) {
        lookup = AssetService.resolveStargazeCollection({ name: key }).then(
            (result: any) => {
                if (result?.success) return result.contract as string;
                throw new Error(
                    result?.message || "Stargaze collection not found"
                );
            }
        );
        // A failed lookup is asked again next time.
        lookup.catch(() => resolved.delete(key));
        resolved.set(key, lookup);
    }
    return lookup;
}
