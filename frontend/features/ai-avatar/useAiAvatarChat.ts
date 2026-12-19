/**
 * The visitor's side of talking to AI avatars: finds the AI avatar within
 * reach, holds the conversation, and walks the avatar to the artworks it
 * presents. Browser only; mounted by the in-space panel while visiting.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Players from "@components/_3DExhibit-v2/three/factory/player";
import Camera from "@components/_3DExhibit-v2/three/camera";
import AIApi from "@api/ai/_api";
import { defaultGuideFor } from "@components/_3DExhibit-v2/three/factory/artwork/guideGhost";
import {
    AVATAR_YAW_OFFSET,
    guideWorldPose,
    normalizeGuide,
} from "@components/_3DExhibit-v2/three/factory/artwork/guideSpot";
import { artworkTitle } from "@components/_3DExhibit-v2/three/factory/border/galleryFrame";
import { aiAvatarName, isAiAvatar } from "./aiAvatarSettings";
import type { ChatMessage } from "./avatarChatPrompt";
import { AvatarWalker } from "./AvatarWalker";

/** Close enough to start talking, and far enough to lose the prompt (m). */
export const TALK_DISTANCE = 3;
export const LEAVE_DISTANCE = 4.5;
/** An avatar left alone walks back to its place after this long. */
export const RETURN_HOME_MS = 20_000;
const SCAN_MS = 300;

export type ChatStatus =
    | { type: "idle" }
    | { type: "thinking" }
    | { type: "walking"; title: string }
    | {
          type: "error";
          reason:
              | "busy"
              | "sign-in"
              | "restricted"
              | "unavailable"
              | "off"
              | "network";
      };

export interface NearbyAvatar {
    id: string;
    name: string;
}

function xzDistance(a: any, b: any) {
    return Math.hypot(a.x - b.x, a.z - b.z);
}

export function useAiAvatarChat({
    world,
    exhibitId,
    active,
}: {
    world: { current: any };
    exhibitId: string | undefined;
    /** Visiting and playing (not editing, not in a menu). */
    active: boolean;
}) {
    const [nearby, setNearby] = useState<NearbyAvatar | null>(null);
    const [open, setOpen] = useState(false);
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [status, setStatus] = useState<ChatStatus>({ type: "idle" });

    const walkers = useRef(new Map<string, AvatarWalker>());
    const homeTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
    const openRef = useRef(open);
    openRef.current = open;
    const nearbyRef = useRef(nearby);
    nearbyRef.current = nearby;

    const artworks = useCallback(
        (): any[] => world.current?.getArtworks?.() ?? [],
        [world]
    );

    const walkerFor = useCallback((artwork: any) => {
        const id = artwork.userData?.id;
        let walker = walkers.current.get(id);
        if (!walker || walker.artwork !== artwork) {
            walker?.dispose();
            walker = new AvatarWalker(artwork);
            walkers.current.set(id, walker);
        }
        return walker;
    }, []);

    const avatarArtwork = useCallback(
        (id: string) => artworks().find((a) => a.userData?.id === id),
        [artworks]
    );

    // Find the AI avatar within reach. An open conversation keeps its avatar,
    // even while it walks off to an artwork.
    useEffect(() => {
        if (!active) {
            setNearby(null);
            return;
        }
        const scan = () => {
            if (openRef.current && nearbyRef.current) return;
            const player = Players?.main?.position;
            // Editing (the mobile panel can't tell): no AI.
            if (!player || (Camera as any).isEditing) {
                if (nearbyRef.current) setNearby(null);
                return;
            }
            let best: any = null;
            let bestDistance = Infinity;
            for (const artwork of artworks()) {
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
            if (next?.id !== nearbyRef.current?.id) {
                setNearby(next);
                setMessages([]);
                setStatus({ type: "idle" });
            }
        };
        scan();
        const timer = setInterval(scan, SCAN_MS);
        return () => clearInterval(timer);
    }, [active, artworks]);

    // Everything goes back where it was placed when the panel goes away.
    useEffect(
        () => () => {
            homeTimers.current.forEach((t) => clearTimeout(t));
            walkers.current.forEach((w) => w.dispose());
            walkers.current.clear();
        },
        []
    );

    const faceVisitor = useCallback(
        (id: string) => {
            const artwork = avatarArtwork(id);
            const player = Players?.main?.position;
            if (!artwork || !player) return;
            const walker = walkerFor(artwork);
            if (!walker.isMoving) walker.faceToward(player);
        },
        [avatarArtwork, walkerFor]
    );

    const openChat = useCallback(() => {
        const current = nearbyRef.current;
        if (!current) return;
        clearTimeout(homeTimers.current.get(current.id));
        if (typeof document !== "undefined" && document.pointerLockElement) {
            document.exitPointerLock?.();
        }
        setOpen(true);
        faceVisitor(current.id);
    }, [faceVisitor]);

    const closeChat = useCallback(() => {
        setOpen(false);
        const current = nearbyRef.current;
        if (!current) return;
        clearTimeout(homeTimers.current.get(current.id));
        homeTimers.current.set(
            current.id,
            setTimeout(() => {
                const artwork = avatarArtwork(current.id);
                if (artwork && !openRef.current) walkerFor(artwork).goHome();
            }, RETURN_HOME_MS)
        );
    }, [avatarArtwork, walkerFor]);

    /** Walks the avatar to an artwork's guide spot and turns to present it. */
    const guideTo = useCallback(
        async (avatarId: string, artworkId: string) => {
            const avatar = avatarArtwork(avatarId);
            const target = artworks().find((a) => a.userData?.id === artworkId);
            if (!avatar || !target) return;
            const guide =
                normalizeGuide(target.userData?.guide) ??
                defaultGuideFor(target);
            const pose = guideWorldPose(target, guide);
            const title = artworkTitle(target.userData) || "the artwork";
            setStatus({ type: "walking", title });
            await walkerFor(avatar).walkTo(
                pose.position,
                pose.rotationY - AVATAR_YAW_OFFSET
            );
            setStatus((s) => (s.type === "walking" ? { type: "idle" } : s));
        },
        [artworks, avatarArtwork, walkerFor]
    );

    const send = useCallback(
        async (text: string) => {
            const current = nearbyRef.current;
            const said = text.trim();
            if (!current || !exhibitId || !said) return;
            const history = [
                ...messages,
                { role: "visitor", text: said } as ChatMessage,
            ];
            setMessages(history);
            setStatus({ type: "thinking" });
            let result: any;
            try {
                result = await AIApi.opts({ timeout: 20000 }).avatarChat({
                    exhibitId,
                    avatarId: current.id,
                    messages: history,
                });
            } catch {
                setStatus({ type: "error", reason: "network" });
                return;
            }
            if (nearbyRef.current?.id !== current.id) return;
            if (result?.type !== "reply") {
                setStatus({
                    type: "error",
                    reason: result?.reason ?? "unavailable",
                });
                return;
            }
            setMessages((m) => [...m, { role: "avatar", text: result.reply }]);
            setStatus({ type: "idle" });
            if (result.goTo) guideTo(current.id, result.goTo);
            else faceVisitor(current.id);
        },
        [exhibitId, messages, guideTo, faceVisitor]
    );

    return { nearby, open, messages, status, openChat, closeChat, send };
}
