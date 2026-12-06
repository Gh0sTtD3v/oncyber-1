import { worldModsEnabled } from "./roomFiles";
import type { WorldMod, WorldModContext, WorldRoomContext } from "./types";

export type { WorldMod, WorldModContext, WorldRoomContext } from "./types";
export { worldModsEnabled } from "./roomFiles";

/**
 * Worlds with custom code, by slug (lower case). Each one is its own chunk,
 * loaded only when that world opens, so the rest of the site never ships it.
 * To add one: a folder under worlds/<slug>/ whose index.ts default-exports a
 * WorldMod, and a line here.
 */
const WORLD_MODS: Record<string, () => Promise<{ default: WorldMod }>> = {
    kongtopia_final: () => import("./worlds/kongtopia_final"),
    thestarrynight_skydome: () => import("./worlds/thestarrynight_skydome"),
};

export function hasWorldMod(slug: string | null | undefined) {
    return typeof slug === "string" && slug.toLowerCase() in WORLD_MODS;
}

/** The world's mod, or null when it has none or mods are switched off. */
async function loadWorldMod(
    slug: string | null | undefined,
    mods: typeof WORLD_MODS
): Promise<{ key: string; mod: WorldMod } | null> {
    if (typeof slug !== "string" || !worldModsEnabled()) return null;
    const key = slug.toLowerCase();
    const load = mods[key];
    if (!load) return null;
    return { key, mod: (await load()).default };
}

/**
 * Runs the world's mod on its sky, if it has one. Never rejects: a failing
 * mod logs and leaves the world as the engine made it.
 */
export async function applyWorldMod(
    slug: string | null | undefined,
    context: Omit<WorldModContext, "slug">,
    mods: typeof WORLD_MODS = WORLD_MODS
): Promise<void> {
    try {
        const world = await loadWorldMod(slug, mods);
        await world?.mod.onBackground?.({ ...context, slug: world.key });
    } catch (error) {
        console.warn(`World mod for ${slug} failed`, error);
    }
}

/**
 * Runs the world's mod on its finished room, if it has one. Resolves to the
 * function that undoes it (null when there is nothing to undo). Never
 * rejects: a failing mod logs and leaves the room as the engine made it.
 */
export async function applyWorldRoom(
    slug: string | null | undefined,
    context: Omit<WorldRoomContext, "slug">,
    mods: typeof WORLD_MODS = WORLD_MODS
): Promise<(() => void) | null> {
    try {
        const world = await loadWorldMod(slug, mods);
        const undo = await world?.mod.onRoom?.({ ...context, slug: world.key });
        if (typeof undo !== "function") return null;
        return () => {
            try {
                undo();
            } catch (error) {
                console.warn(`World mod for ${slug} failed to clean up`, error);
            }
        };
    } catch (error) {
        console.warn(`World mod for ${slug} failed`, error);
        return null;
    }
}
