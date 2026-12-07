import { z } from "zod";

import { proc, NoApi } from "@utils/rpc/server";
import { smartQuery } from "@utils/cosmosAssets";
import { publicFetch } from "@utils/net/publicFetch";
import { contractFromStargazePage, isStargazeName } from "@utils/stargazeNames";

/** Collection pages run to about 150 KB; leave room for growth. */
const MAX_PAGE_BYTES = 2 * 1024 * 1024;

/** A name keeps its contract; misses are retried after a while. */
const known = new Map<string, string>();
const missedAt = new Map<string, number>();
const MISS_TTL_MS = 5 * 60_000;

export type ResolveStargazeNameResult =
    | { success: true; contract: string }
    | { success: false; message: string };

/**
 * The collection contract of a stargaze.zone name (`badkids` in
 * stargaze.zone/m/badkids). The browser can't read stargaze.zone itself
 * (no CORS), so the server reads the page and checks the answer on chain.
 */
export async function resolveStargazeName(
    name: string,
    now = Date.now()
): Promise<ResolveStargazeNameResult> {
    const key = name.toLowerCase();
    if (!isStargazeName(key))
        return { success: false, message: "Not a Stargaze collection name" };

    const cached = known.get(key);
    if (cached) return { success: true, contract: cached };
    if (now - (missedAt.get(key) ?? -Infinity) < MISS_TTL_MS)
        return { success: false, message: "Stargaze collection not found" };

    const miss = (message: string): ResolveStargazeNameResult => {
        missedAt.set(key, now);
        return { success: false, message };
    };

    const page = await publicFetch(
        `https://stargaze.zone/m/${encodeURIComponent(key)}`,
        { accept: "text/html", maxBytes: MAX_PAGE_BYTES, timeoutMs: 10_000 }
    );
    if (page.status === 404) return miss("Stargaze collection not found");
    if (page.status !== 200)
        // Not cached: Stargaze may be down for a moment.
        return {
            success: false,
            message: `stargaze.zone answered ${page.status}`,
        };

    const contract = contractFromStargazePage(page.body.toString("utf8"));
    if (!contract)
        return miss(
            "Could not find the collection's contract on stargaze.zone"
        );

    // The page is only a hint: the chain must agree it is an NFT collection.
    try {
        await smartQuery(contract, { num_tokens: {} });
    } catch {
        return {
            success: false,
            message: "That collection could not be read on the Cosmos Hub",
        };
    }

    known.set(key, contract);
    missedAt.delete(key);
    return { success: true, contract };
}

export const resolveStargazeCollection = proc({
    cors: true,
    auth: false,

    schema: z.object({
        name: z.string().min(1).max(80),
    }),

    async handler({ name }) {
        try {
            return await resolveStargazeName(name);
        } catch (err) {
            console.warn("[Stargaze] name lookup failed", name, err?.message);
            return {
                success: false as const,
                message: "Could not reach stargaze.zone",
            };
        }
    },
});

/**
 * Not found, All apis are accessible from index file
 */
export default NoApi;
