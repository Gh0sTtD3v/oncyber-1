import { ROOM_FILE as kongtopia_final } from "./worlds/kongtopia_final/roomFile";

/**
 * A world's room rebuilt by tasks/world-optimize: the same world in a
 * smaller file with fewer draws. `replaces` is the content id of the file it
 * was built from; the rebuilt file is used only while the world still lists
 * that file, so a world whose author uploads a new version shows the new
 * version, not a stale rebuild.
 */
export type WorldRoomFile = {
    url: string;
    bytes: number;
    replaces: string;
};

/**
 * Rebuilt rooms by slug (lower case). This list is read while the room file
 * is being chosen, before any world code loads, so it holds only these few
 * values; the world's code stays in its own chunk (index.ts).
 */
const ROOM_FILES: Record<string, WorldRoomFile> = {
    kongtopia_final,
};

/** `?worldmod=0` opens a world as its author made it, to compare. */
export function worldModsEnabled(
    search = typeof location !== "undefined" ? location.search : ""
) {
    try {
        return new URLSearchParams(search).get("worldmod") !== "0";
    } catch {
        return true;
    }
}

export function worldRoomFile(
    slug: string | null | undefined,
    files: Record<string, WorldRoomFile> = ROOM_FILES
): WorldRoomFile | null {
    if (typeof slug !== "string") return null;
    return files[slug.toLowerCase()] ?? null;
}
