import { readTravelAvatar } from "@utils/travelAvatar";
import catalogue from "@components/_3DExhibit-v2/three/factory/player/vrms.json";
import { defaultAvatarId, pfpAvatarId } from "@utils/defaultAvatar";
import {
    PROCEDURAL_AVATARS,
    figureAvatarUrl,
    figureLookFor,
    madeAvatarOf,
} from "@features/procedural-avatar/catalogue";

/** What the picker and the lobby call an avatar made with the sliders. */
export const MADE_AVATAR_NAME = "Yours";

export interface LobbyAvatarIdentity {
    settings?: { vrm?: string; default_vrm_scale?: number };
    avatarContractAddress?: string;
    walletId?: string;
    id?: string;
    vrmUrl?: string;
    VRM?: string;
}

const DEVICE_KEY = "oncyber:figure-visitor";
let unkept = "";
/**
 * What a visitor with no account is known by, for which person of a
 * figure avatar's character they are: a name made up once and kept on
 * this device, or for this page where nothing can be kept.
 */
function deviceVisitor() {
    const made = () =>
        `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    try {
        let kept = window.localStorage.getItem(DEVICE_KEY);
        if (!kept) {
            kept = made();
            window.localStorage.setItem(DEVICE_KEY, kept);
        }
        return kept;
    } catch {
        return (unkept ||= made());
    }
}

/**
 * A catalogue avatar's address for this visitor. A figure avatar is a
 * character many visitors wear, each as a person of their own (its look,
 * body and height: figure/vary.ts): which one is worked out from who
 * the visitor is, so it is theirs on every visit and everyone sees the
 * same. Any other avatar's address is its own.
 */
export function lobbyAvatarUrl(
    entry: { id: string; url: string },
    identity?: LobbyAvatarIdentity
) {
    const figure = PROCEDURAL_AVATARS.find(
        (avatar) => avatar.id === entry.id && avatar.figure
    );
    if (!figure) return entry.url;
    const who = String(
        identity?.walletId || identity?.id || deviceVisitor()
    ).toLowerCase();
    return figureAvatarUrl(figure.id, figureLookFor(who)) ?? entry.url;
}

export interface LobbyAvatarSource {
    id: string;
    name: string;
    url: string;
    scale?: number;
}

export const DEFAULT_LOBBY_AVATAR_URL = catalogue.square.url;
const fallback: LobbyAvatarSource = {
    id: "square",
    name: "Square",
    url: DEFAULT_LOBBY_AVATAR_URL,
};

export function validScale(scale?: number) {
    return Number.isFinite(scale) && scale > 0
        ? Math.min(4, Math.max(0.2, scale))
        : 1;
}

/** Read the same saved avatar selection used by the full Oncyber player. */
export async function resolveLobbyAvatar(
    identity?: LobbyAvatarIdentity
): Promise<LobbyAvatarSource> {
    const current = readTravelAvatar(identity);
    if (current) return { ...current, name: current.name || "Avatar" };
    const scale = validScale(identity?.settings?.default_vrm_scale);
    const directUrl = identity?.vrmUrl || identity?.VRM;
    if (directUrl)
        return { id: directUrl, name: "Avatar", url: directUrl, scale };

    let id = identity?.settings?.vrm;
    if (!id) id = defaultAvatarId(identity);
    else if (id === "square" || id === "check") id = pfpAvatarId(identity);
    if (id === "square") return { ...fallback, scale };
    // An avatar made with the sliders is saved as its address.
    if (madeAvatarOf(id)) return { id, name: MADE_AVATAR_NAME, url: id, scale };
    const builtin = Object.values(catalogue).find((avatar) => avatar.id === id);
    if (builtin)
        return { id: builtin.id, name: builtin.name, url: builtin.url, scale };
    const procedural = PROCEDURAL_AVATARS.find((avatar) => avatar.id === id);
    if (procedural)
        return {
            id: procedural.id,
            name: procedural.name,
            url: lobbyAvatarUrl(procedural, identity),
            scale,
        };

    // Only a custom selection needs the authenticated metadata API.
    if (identity?.walletId) {
        try {
            const { default: vrms } = await import("@api/vrm/_api");
            const uploaded = await vrms.getVrm({ id });
            const selected =
                uploaded || (await vrms.getVrm({ id, type: "owned" }));
            const custom = selected as { url?: string; name?: string } | false;
            if (custom && custom.url) {
                return {
                    id,
                    name: custom.name || "Avatar",
                    url: custom.url,
                    scale,
                };
            }
        } catch {
            // A missing or unavailable saved avatar uses the native default.
        }
    }
    return { ...fallback, scale };
}
