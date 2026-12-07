import { bech32 } from "@scure/base";

/**
 * Cosmos Hub addresses, where Stargaze NFTs live since Stargaze moved off its
 * own chain (stargaze-1) in 2026. Accounts are `cosmos1…` (20 bytes) and
 * CosmWasm contracts, such as NFT collections, are `cosmos1…` (32 bytes).
 * An old `stars1…` address is the same key under another prefix, so it is
 * accepted and read as its `cosmos1…` form.
 */
export const COSMOS_PREFIX = "cosmos";

const LEGACY_PREFIXES = new Set(["stars"]);

const ACCOUNT_LENGTH = 20;
const CONTRACT_LENGTH = 32;

function decode(addr: string): { prefix: string; bytes: Uint8Array } | null {
    if (typeof addr !== "string" || addr !== addr.toLowerCase()) return null;
    try {
        const { prefix, words } = bech32.decode(addr as `${string}1${string}`);
        return { prefix, bytes: bech32.fromWords(words) };
    } catch {
        return null;
    }
}

function known(prefix: string) {
    return prefix === COSMOS_PREFIX || LEGACY_PREFIXES.has(prefix);
}

/** A Cosmos Hub (or old Stargaze) account or contract address. */
export function isCosmosAddress(addr: string) {
    const decoded = decode(addr);
    return (
        decoded != null &&
        known(decoded.prefix) &&
        (decoded.bytes.length === ACCOUNT_LENGTH ||
            decoded.bytes.length === CONTRACT_LENGTH)
    );
}

/** A CosmWasm contract address, such as an NFT collection. */
export function isCosmosContract(addr: string) {
    const decoded = decode(addr);
    return (
        decoded != null &&
        decoded.prefix === COSMOS_PREFIX &&
        decoded.bytes.length === CONTRACT_LENGTH
    );
}

/** The `cosmos1…` form of a Cosmos or old Stargaze address, or null. */
export function toCosmosAddress(addr: string): string | null {
    const decoded = decode(addr);
    if (!decoded || !known(decoded.prefix)) return null;
    return bech32.encode(COSMOS_PREFIX, bech32.toWords(decoded.bytes));
}

/** The address of raw account bytes, as Cosmos derives it from a key. */
export function cosmosAddressFromBytes(bytes: Uint8Array) {
    return bech32.encode(COSMOS_PREFIX, bech32.toWords(bytes));
}
