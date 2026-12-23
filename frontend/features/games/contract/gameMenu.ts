export interface GameMenuItem {
    id: string;
    label: string;
}

// Reject the whole update on a malformed row. The acknowledgement should
// never cause a game to retire buttons the page did not actually accept.
export function readGameMenu(items: unknown): GameMenuItem[] | null {
    if (!Array.isArray(items) || items.length > 5) return null;
    const rows: GameMenuItem[] = [];
    for (const item of items) {
        if (!item || typeof item !== "object" || Array.isArray(item))
            return null;
        const { id, label } = item;
        if (
            typeof id !== "string" ||
            !/^[a-z][a-z0-9-]{0,31}$/.test(id) ||
            rows.some((row) => row.id === id) ||
            typeof label !== "string" ||
            /[<>\x00-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/.test(
                label
            )
        )
            return null;
        const text = label.trim();
        if (!text || text.length > 64 || Array.from(text).length > 32)
            return null;
        // Only text crosses into the page. It chooses the icons and handles clicks.
        rows.push({ id, label: text });
    }
    return rows;
}
