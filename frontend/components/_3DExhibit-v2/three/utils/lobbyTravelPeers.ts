import type { LobbyTravelPeer } from "@features/lobby/lobbyJourneyProtocol";
import type { LobbyAvatar } from "@features/lobby/webgpu/avatarAdapter";
import {
    TRAVEL_ANIMATION_DURATION_MS,
    TRAVEL_ANIMATION_PLAY_MS,
    TRAVEL_ANIMATION_SPEED,
} from "@features/lobby/travelAnimationPack";
import { sampleTravelDeparture } from "@features/lobby/travelAnimationSequence";
import { WORLD_TRAVEL_MAX_TRAVELLERS } from "@features/lobby/worldToWorldTravel";
import { NATIVE_TRAVEL_IDLE_BLEND_MS } from "./nativeTravelAnimation";

/** Avatars parsed at once: a party of forty loads in turns, never in one
 * burst that would stall the frame the visitor is watching. */
export const TRAVEL_PEER_LOADS_AT_ONCE = 4;

type Point = { x: number; y: number; z: number };
type AvatarFactory = (
    url: string,
    options: { signal: AbortSignal; scale?: number; profilePhoto?: string }
) => Promise<LobbyAvatar>;

/** Short-lived renderers only. Never inserts fake players into multiplayer or matches by name. */
export function createLobbyTravelPeers(
    scene: { add(object: any): void; remove(object: any): void },
    createAvatar: AvatarFactory
) {
    const peers = new Map<
        string,
        {
            snapshot: LobbyTravelPeer;
            avatar?: LobbyAvatar;
            controller: AbortController;
            /** The size the avatar was loaded at. */
            sized?: number;
        }
    >();
    let disposed = false;
    let anchor: Point = { x: 0, y: 0, z: 0 };
    let reduced = false;
    let lift = 0;
    let firstTime: number | undefined;
    let standingAt: number | undefined;
    /** Leaving instead of arriving: the trip's own clock (`depart`). */
    let departure: number | undefined;
    let shown = true;
    let loading = 0;
    const queue: (() => void)[] = [];
    const turn = () =>
        new Promise<void>((resolve) => {
            if (loading < TRAVEL_PEER_LOADS_AT_ONCE) {
                loading++;
                resolve();
            } else queue.push(resolve);
        });
    const next = () => {
        const waiting = queue.shift();
        if (waiting) waiting();
        else loading--;
    };
    const update = (now: number, nextLift = lift) => {
        if (disposed) return;
        lift = nextLift;
        firstTime ??= now;
        for (const entry of peers.values()) {
            const { snapshot, avatar } = entry;
            if (!avatar) continue;
            // A new size for someone already loaded: resize, never reload.
            const size = snapshot.scale ?? 1;
            if (entry.sized && size > 0 && size !== entry.sized) {
                const ratio = size / entry.sized;
                avatar.root.scale.multiplyScalar(ratio);
                avatar.height *= ratio;
                entry.sized = size;
            }
            avatar.root.position.set(
                anchor.x + snapshot.offset.x,
                anchor.y + snapshot.offset.y + lift,
                anchor.z + snapshot.offset.z
            );
            avatar.root.rotation.y = snapshot.rotation;
            avatar.root.visible = shown;
            if (departure !== undefined) {
                avatar.sampleTravelPose(
                    sampleTravelDeparture(departure, reduced)
                );
                continue;
            }
            const standUpMs = TRAVEL_ANIMATION_PLAY_MS.TRAVEL_STAND_UP;
            const elapsed = Math.max(0, now - (standingAt ?? firstTime));
            avatar.sampleTravelPose(
                reduced
                    ? { name: "IDLE_CC0", time: (now - firstTime) / 1000 }
                    : standingAt === undefined
                    ? { name: "TRAVEL_CROUCH_IDLE", time: elapsed / 1000 }
                    : elapsed < standUpMs
                    ? {
                          name: "TRAVEL_STAND_UP",
                          time:
                              (elapsed *
                                  TRAVEL_ANIMATION_SPEED.TRAVEL_STAND_UP) /
                              1000,
                          previous: {
                              name: "TRAVEL_CROUCH_IDLE",
                              time: (standingAt - firstTime) / 1000,
                          },
                          blend: Math.min(1, elapsed / 100),
                      }
                    : {
                          name: "IDLE_CC0",
                          time: (elapsed - standUpMs) / 1000,
                          previous: {
                              name: "TRAVEL_STAND_UP",
                              time:
                                  TRAVEL_ANIMATION_DURATION_MS.TRAVEL_STAND_UP /
                                  1000,
                          },
                          blend: Math.min(
                              1,
                              (elapsed - standUpMs) /
                                  NATIVE_TRAVEL_IDLE_BLEND_MS
                          ),
                      }
            );
        }
    };
    const disposePeer = (peer: {
        avatar?: LobbyAvatar;
        controller: AbortController;
    }) => {
        peer.controller.abort();
        if (peer.avatar) {
            scene.remove(peer.avatar.root);
            peer.avatar.dispose();
            peer.avatar = undefined;
        }
    };
    return {
        get hasAvatars() {
            for (const peer of peers.values()) if (peer.avatar) return true;
            return false;
        },
        /** Starts cosmetic loads; main geometry and local-avatar readiness never wait. */
        prepare(
            snapshots: readonly LobbyTravelPeer[],
            origin: Point,
            reducedMotion: boolean
        ) {
            if (disposed) return;
            anchor = { ...origin };
            reduced = reducedMotion;
            const wanted = new Map(
                snapshots
                    .slice(0, WORLD_TRAVEL_MAX_TRAVELLERS - 1)
                    .map((peer) => [peer.id, peer])
            );
            for (const [id, peer] of peers)
                if (!wanted.has(id)) {
                    disposePeer(peer);
                    peers.delete(id);
                }
            for (const source of wanted.values()) {
                const snapshot = { ...source, offset: { ...source.offset } };
                const existing = peers.get(snapshot.id);
                if (
                    existing &&
                    existing.snapshot.vrmUrl === snapshot.vrmUrl &&
                    existing.snapshot.avatar === snapshot.avatar
                ) {
                    existing.snapshot = snapshot;
                    continue;
                }
                if (existing) disposePeer(existing);
                const entry: {
                    snapshot: LobbyTravelPeer;
                    avatar?: LobbyAvatar;
                    controller: AbortController;
                    sized?: number;
                } = { snapshot, controller: new AbortController() };
                peers.set(snapshot.id, entry);
                let held = false;
                void turn()
                    .then(() => {
                        held = true;
                        if (disposed || peers.get(snapshot.id) !== entry)
                            return;
                        return createAvatar(snapshot.vrmUrl || undefined, {
                            signal: entry.controller.signal,
                            scale: snapshot.scale,
                            profilePhoto: snapshot.avatar,
                        });
                    })
                    .then(async (avatar) => {
                        if (!avatar) return;
                        try {
                            await avatar.prepareTravel();
                        } catch (error) {
                            avatar.dispose();
                            throw error;
                        }
                        if (disposed || peers.get(snapshot.id) !== entry) {
                            avatar.dispose();
                            return;
                        }
                        entry.avatar = avatar;
                        entry.sized = snapshot.scale ?? 1;
                        avatar.root.name = "lobby-travel-peer";
                        // Pose the model before attachment, even when it arrives midway.
                        update(performance.now());
                        scene.add(avatar.root);
                    })
                    .catch(() => {
                        // A missing cosmetic never blocks successful entry or its peers.
                        if (peers.get(snapshot.id) === entry) {
                            disposePeer(entry);
                            peers.delete(snapshot.id);
                        }
                    })
                    .finally(() => {
                        if (held) next();
                    });
            }
            update(performance.now());
        },
        update,
        /**
         * Leaving for another world with the visitor: everyone plays the
         * lobby's departure on the visitor's clock, where `origin` (the
         * visitor's feet) now is. One clock, so one clap.
         */
        depart(elapsedMs: number, origin: Point, now = performance.now()) {
            if (disposed) return;
            departure = Math.max(0, elapsedMs);
            anchor = { ...origin };
            update(now);
        },
        /** Prepared out of sight (a countdown), shown when the trip starts. */
        show(visible: boolean) {
            shown = visible;
            for (const { avatar } of peers.values())
                if (avatar) avatar.root.visible = visible;
        },
        standUp(now: number) {
            standingAt ??= now;
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            for (const peer of peers.values()) disposePeer(peer);
            peers.clear();
        },
    };
}
