/** Longest name the artwork bubble shows before it ends in an ellipsis. */
export const BUBBLE_NAME_MAX = 14;

/**
 * A maker or collector, short enough for the artwork bubble: a wallet
 * address as its start (0x76db...), a long name cut with an
 * ellipsis. Empty stays empty.
 */
export function shortName(value: string | null | undefined): string {
    if (!value) return "";
    const text = String(value).trim();
    const isAddress =
        /^0x[0-9a-f]{12,}$/i.test(text) ||
        /^(tz|KT)[1-3][1-9A-HJ-NP-Za-km-z]{20,}$/.test(text) ||
        /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(text);
    if (isAddress) return `${text.slice(0, 6)}...`;
    if (text.length <= BUBBLE_NAME_MAX) return text;
    return `${text.slice(0, BUBBLE_NAME_MAX - 1)}…`;
}
