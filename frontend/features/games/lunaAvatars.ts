import catalogue from "@components/_3DExhibit-v2/three/factory/player/vrms.json";
import { cc0 } from "./lunaCc0Avatars.json";

/**
 * Who you can be in Luna Luna (Rayan, 2026-12-19). Only the park: the
 * lobby and galleries keep the whole list.
 *
 * - The park's workers (Pip and the three Luna uniforms) are the park's,
 *   never offered in its avatar picker.
 * - The CC0 set (Cool Pan, Cool Steak and the rest) is not offered there.
 * - A visitor who arrives as anything but one of the Regulars turns into
 *   one at random, and stays that one in this browser: after a reload, and
 *   after they make an account.
 */
type Entry = { id: string; name: string; url: string; image?: string };
const all = Object.values(catalogue) as Entry[];

export const LUNA_STAFF_AVATARS: readonly string[] = [
    "regulars-luna-entrance",
    "regulars-luna-lemonade",
    "regulars-luna-boats",
    "regulars-pip",
];

/** The Regulars a visitor can turn into: Summer and her nine friends. */
export const LUNA_REGULARS: readonly Entry[] = all.filter(
    (avatar) =>
        avatar.id.startsWith("regulars-") &&
        !LUNA_STAFF_AVATARS.includes(avatar.id)
);

const hidden = new Set([...LUNA_STAFF_AVATARS, ...cc0]);

/** Whether the park's picker leaves this catalogue avatar out. */
export function lunaPickerHides(id: string): boolean {
    return hidden.has(id);
}

/** The path of an avatar's address, so /models/x.vrm matches its full URL. */
function pathOf(url: string): string {
    try {
        return new URL(url, "https://oncyber.invalid").pathname;
    } catch {
        return url;
    }
}

/** Whether the avatar at this address is one of the Regulars. */
export function isLunaRegular(url: string | null | undefined): boolean {
    if (!url) return false;
    const path = pathOf(url);
    return LUNA_REGULARS.some((avatar) => pathOf(avatar.url) === path);
}

/** How long a visitor is seen as they came before they turn. */
export const LUNA_TURN_DELAY_MS = 900;

/** The switch for turning arrivals into a Regular. */
export const LUNA_TURN_ON = true;

const KEPT = "oncyber:luna-regular";
type Store = Pick<Storage, "getItem" | "setItem">;

function localStore(): Store | null {
    try {
        return typeof window === "undefined" ? null : window.localStorage;
    } catch {
        return null;
    }
}

/**
 * The Regular a visitor arriving with `wearing` turns into, or null when
 * they already are one. Picked at random once, then kept in this browser.
 */
export function lunaArrivalAvatar(
    wearing: string | null | undefined,
    storage: Store | null = localStore(),
    random: () => number = Math.random
): Entry | null {
    if (isLunaRegular(wearing) || !LUNA_REGULARS.length) return null;
    let id = "";
    try {
        id = storage?.getItem(KEPT) || "";
    } catch {}
    let chosen = LUNA_REGULARS.find((avatar) => avatar.id === id);
    if (!chosen) {
        chosen =
            LUNA_REGULARS[
                Math.min(
                    LUNA_REGULARS.length - 1,
                    Math.floor(random() * LUNA_REGULARS.length)
                )
            ];
        try {
            storage?.setItem(KEPT, chosen.id);
        } catch {}
    }
    return chosen;
}
