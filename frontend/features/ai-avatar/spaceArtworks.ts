/**
 * What an AI character knows about the artworks in its space: each one's
 * title, artist, year, medium, description and curator notes, as Studio's
 * Artwork details and the gallery label show them. Read from the saved
 * space on the server, so voice and direct messages get the same list.
 *
 * Pure, safe on the server and in the browser.
 */
import {
    artworkTitle,
    galleryLabelText,
} from "@components/_3DExhibit-v2/three/factory/border/galleryFrame";

/** Artworks listed to a character, at most (also the `move` tool's titles). */
export const MAX_ARTWORK_TITLES = 40;
/** Longest artworks section in its instructions. */
export const MAX_ARTWORKS_CHARS = 6000;
const MAX_NOTES_CHARS = 600;

export interface SpaceArtwork {
    title: string;
    artist?: string;
    year?: string;
    medium?: string;
    description?: string;
    notes?: string;
}

/** A placed avatar (an AI character or a plain one), not an artwork. */
export function isAvatarData(data: any) {
    return (
        !!data?.ai ||
        String(data?.token_id || "").startsWith("oncyber-avatar-") ||
        /\.vrm(\?|#|$)/i.test(String(data?.url || data?.name || ""))
    );
}

const clean = (value: unknown, max: number) =>
    typeof value === "string"
        ? value.replace(/\s+/g, " ").trim().slice(0, max).trim()
        : "";

/**
 * The titled artworks of a space, from its saved components' data, one per
 * title, in order (avatars and untitled ones left out).
 */
export function spaceArtworks(datas: any[]): SpaceArtwork[] {
    const seen = new Set<string>();
    const list: SpaceArtwork[] = [];
    for (const data of datas) {
        if (!data || isAvatarData(data)) continue;
        const title = artworkTitle(data)?.trim();
        const key = title?.toLowerCase();
        if (!title || seen.has(key)) continue;
        seen.add(key);
        const label = galleryLabelText(data, data.credit);
        const item: SpaceArtwork = { title };
        if (label?.artist) item.artist = label.artist;
        if (label?.year) item.year = String(label.year);
        if (label?.medium) item.medium = label.medium;
        const description = clean(
            label?.description || data.description,
            MAX_NOTES_CHARS
        );
        if (description) item.description = description;
        const notes = clean(data.curatorNotes, MAX_NOTES_CHARS);
        if (notes) item.notes = notes;
        list.push(item);
        if (list.length >= MAX_ARTWORK_TITLES) break;
    }
    return list;
}

/** One artwork as a line of the instructions. */
export function artworkLine(artwork: SpaceArtwork) {
    const credit = [
        artwork.artist && `by ${artwork.artist}`,
        artwork.year,
        artwork.medium,
    ]
        .filter(Boolean)
        .join(", ");
    let line = `- "${artwork.title}"${credit ? ` (${credit})` : ""}`;
    if (artwork.description) line += `: ${artwork.description}`;
    if (artwork.notes) line += ` Curator's notes: ${artwork.notes}`;
    return line;
}

/**
 * The artworks section of a character's instructions, or "" when the
 * space has none. Cut at whole artworks to MAX_ARTWORKS_CHARS.
 */
export function artworksForPrompt(artworks: SpaceArtwork[]): string {
    if (!artworks.length) return "";
    const head =
        "The artworks in this space (use these details when visitors ask " +
        "about them):";
    const lines: string[] = [];
    let length = head.length;
    for (const artwork of artworks) {
        const line = artworkLine(artwork);
        if (length + line.length + 1 > MAX_ARTWORKS_CHARS) break;
        lines.push(line);
        length += line.length + 1;
    }
    return lines.length ? [head, ...lines].join("\n") : "";
}

/** The artworks section straight from a saved space's `artworks` record. */
export function artworksPromptOf(record: Record<string, any> | undefined) {
    return artworksForPrompt(
        spaceArtworks(Object.values(record ?? {}).map((it) => it?.data))
    );
}

/** The titles a character may walk to (the `move` tool's choices). */
export function artworkTitlesOf(record: Record<string, any> | undefined) {
    return spaceArtworks(Object.values(record ?? {}).map((it) => it?.data)).map(
        (it) => it.title
    );
}
