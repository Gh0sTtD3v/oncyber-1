import { isCosmosContract } from "./cosmosAddress";

/**
 * stargaze.zone links name a collection (`/m/badkids`, `/m/badkids/449`), not
 * its contract, and Stargaze has no public API to look the name up. Its page
 * carries the contract in the route data as `"contractAddr","cosmos1…"`, so
 * the server reads it from there (see pages/api/_v2/asset/resolveStargazeName).
 * If Stargaze changes that markup, update CONTRACT_MARKER.
 */

/** `"contractAddr","cosmos1…"`, with or without escaped quotes. */
const CONTRACT_MARKER =
    /contractAddr\\*"\s*,\s*\\*"(cosmos1[02-9ac-hj-np-z]{58})/;

const ANY_CONTRACT = /cosmos1[02-9ac-hj-np-z]{58}/g;

/** A collection name as stargaze.zone uses it in links. */
export function isStargazeName(name: string) {
    return /^[a-z0-9][a-z0-9_-]{0,79}$/i.test(name) && !isCosmosContract(name);
}

/**
 * The collection contract in a stargaze.zone collection or token page, or
 * null. Without the route-data marker, a page naming exactly one contract
 * is still read; one naming several is not guessed at.
 */
export function contractFromStargazePage(html: string): string | null {
    const marked = html.match(CONTRACT_MARKER)?.[1];
    if (marked && isCosmosContract(marked)) return marked;
    const found = new Set(html.match(ANY_CONTRACT) || []);
    if (found.size !== 1) return null;
    const [only] = found;
    return isCosmosContract(only) ? only : null;
}
