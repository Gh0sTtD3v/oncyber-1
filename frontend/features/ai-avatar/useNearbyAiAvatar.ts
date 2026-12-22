/**
 * The AI avatar within talking distance of the visitor, if any. Browser
 * only; mounted by the in-space AI layer while visiting.
 */
import { useEffect, useRef, useState } from "react";
import Players from "@components/_3DExhibit-v2/three/factory/player";
import Camera from "@components/_3DExhibit-v2/three/camera";
import { aiAvatarName, isAiAvatar } from "./aiAvatarSettings";
import { worldArtworks } from "./worldArtworks";

/** Close enough to talk, and far enough to lose the prompt (m). */
export const TALK_DISTANCE = 3;
export const LEAVE_DISTANCE = 4.5;
const SCAN_MS = 300;

export interface NearbyAvatar {
    id: string;
    name: string;
}

function xzDistance(a: any, b: any) {
    return Math.hypot(a.x - b.x, a.z - b.z);
}

export function useNearbyAiAvatar({
    world,
    active,
}: {
    world: { current: any };
    /** Visiting and playing (not editing, not in a menu). */
    active: boolean;
}): NearbyAvatar | null {
    const [nearby, setNearby] = useState<NearbyAvatar | null>(null);
    const nearbyRef = useRef(nearby);
    nearbyRef.current = nearby;

    useEffect(() => {
        if (!active) {
            setNearby(null);
            return;
        }
        const scan = () => {
            const player = Players?.main?.position;
            // Editing (the mobile panel can't tell): no AI.
            if (!player || (Camera as any).isEditing) {
                if (nearbyRef.current) setNearby(null);
                return;
            }
            let best: any = null;
            let bestDistance = Infinity;
            for (const artwork of worldArtworks(world)) {
                if (!artwork?.isAvatarModel || !isAiAvatar(artwork.userData))
                    continue;
                const here = artwork.getWorldPosition
                    ? artwork.getWorldPosition(artwork.position.clone())
                    : artwork.position;
                const distance = xzDistance(here, player);
                const reach =
                    nearbyRef.current?.id === artwork.userData.id
                        ? LEAVE_DISTANCE
                        : TALK_DISTANCE;
                if (distance <= reach && distance < bestDistance) {
                    best = artwork;
                    bestDistance = distance;
                }
            }
            const next = best
                ? { id: best.userData.id, name: aiAvatarName(best.userData) }
                : null;
            if (next?.id !== nearbyRef.current?.id) setNearby(next);
        };
        scan();
        const timer = setInterval(scan, SCAN_MS);
        return () => clearInterval(timer);
    }, [active, world]);

    return nearby;
}
