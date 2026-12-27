import { useEffect } from "react";
import { useWorld } from "@components/_3DExhibit-v2/hooks/useWorld";
import { useMultiplayer } from "@components/_3DExhibit-v2/context/MultiplayerProvider";
import { AiAvatarPrompt } from "./AiAvatarPrompt";
import { useAiNameTags } from "./useAiNameTags";
import { useNearbyAiAvatar } from "./useNearbyAiAvatar";
import { useAiVoice } from "./voice/useAiVoice";
import { setNavmeshSettings } from "./navmesh/worldNavmesh";
import { showWalkableArea } from "./navmesh/navmeshOverlay";

/**
 * AI avatars for visitors: mounted by the in-space panels, loaded only on
 * the client. Visitors talk to them out loud as the bot chosen in Studio;
 * the server starts each session. `active` is false while
 * editing, in menus or not yet playing; voices keep running then (another
 * visitor may be talking to them).
 */
export default function AiAvatarLayer({
    exhibitId,
    active,
    navmesh,
}: {
    exhibitId: string | undefined;
    active: boolean;
    /** The space's saved walking settings (`params.navmesh`). */
    navmesh?: unknown;
}) {
    useEffect(() => setNavmeshSettings(navmesh), [navmesh]);
    // The walkable area is drawn only while editing.
    useEffect(() => {
        if (active) showWalkableArea(false);
    }, [active]);
    const world = useWorld();
    const multiplayer = useMultiplayer();
    const nearby = useNearbyAiAvatar({ world, active });
    const voice = useAiVoice({ world, exhibitId, multiplayer });
    useAiNameTags({ world, names: voice.names, exhibitId });
    if (!active || !nearby) return null;
    const id = nearby.id;
    return (
        <AiAvatarPrompt
            nearby={
                voice.names[id] ? { ...nearby, name: voice.names[id] } : nearby
            }
            voice={{
                live: !!voice.live[id],
                gated: !!voice.live[id]?.gated,
                micOn: voice.micOn,
                // AI on, but no bot chosen yet.
                problem: voice.voiced.includes(id)
                    ? voice.problems[id] ?? ""
                    : "no-bot",
            }}
        />
    );
}
