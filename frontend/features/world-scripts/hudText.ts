/**
 * A HUD line's text, split into words and keys. A script writes a key as
 * [E], [Space] or [Esc] inside any HUD line, toast or banner, and the HUD
 * draws it as a key glyph: "[E] Throw   [R] Rebuild".
 */
export type HudPiece =
    | { kind: "text"; text: string }
    | { kind: "key"; key: string };

// One to eight characters between brackets, no spaces at the edges.
const KEY = /\[([^\[\]\s](?:[^\[\]\n]{0,6}[^\[\]\s])?)\]/g;

export function hudPieces(text: string): HudPiece[] {
    const pieces: HudPiece[] = [];
    let last = 0;
    for (const match of text.matchAll(KEY)) {
        const at = match.index ?? 0;
        if (at > last)
            pieces.push({ kind: "text", text: text.slice(last, at) });
        pieces.push({ kind: "key", key: match[1] });
        last = at + match[0].length;
    }
    if (last < text.length)
        pieces.push({ kind: "text", text: text.slice(last) });
    return pieces;
}
