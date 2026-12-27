import type { AiAvatarSettings } from "./aiAvatarSettings";

/**
 * Who may talk to an AI avatar:
 * - "off": the avatar's AI is switched off;
 * - "restricted": the space has a password, allow list, ownership or date
 *   rule. Its editors may still talk (to try it); visitors may not, so a
 *   locked space's artworks are never described through its avatar;
 * - "sign-in": signed-out visitors, unless the avatar allows guests (and
 *   the space doesn't require signing in);
 * - "ok".
 */
export type AvatarChatAccess = "ok" | "off" | "restricted" | "sign-in";

/** The space's owner or one of its editors. */
export function isEditor(exhibit: any, userId: string | null | undefined) {
    if (!userId) return false;
    const id = userId.toLowerCase();
    return (
        exhibit?.owner?.toLowerCase?.() === id ||
        (exhibit?.editors || []).some((e: any) => e?.toLowerCase?.() === id)
    );
}

export function isLocked(gating: any) {
    if (!gating) return false;
    return !!(
        gating.password ||
        gating.whitelist?.length ||
        gating.nftOwnership?.length ||
        gating.date
    );
}

export function avatarChatAccess({
    exhibit,
    settings,
    userId,
}: {
    exhibit: any;
    settings: AiAvatarSettings;
    userId?: string | null;
}): AvatarChatAccess {
    if (!settings.enabled) return "off";
    if (isEditor(exhibit, userId)) return "ok";
    if (isLocked(exhibit?.gating)) return "restricted";
    if (!userId && (!settings.allowGuests || exhibit?.gating?.noAnonymous))
        return "sign-in";
    return "ok";
}
