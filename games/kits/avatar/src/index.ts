/**
 * The Oncyber avatar kit: an optional library for three.js games. It shows
 * the visitor and the other players as their Oncyber avatars, plays the
 * lobby's animations and emotes, puts a name tag and a talking indicator
 * over each head, and stages the arrival pose. A game bundles it; the
 * lifecycle runtime never imports it. Rule and check: docs/games/avatar-kit.md.
 */
import * as THREE from "three";
import { createArrival, faces, type Arrival } from "./arrival.ts";
import type { AvatarFacts } from "./facts.js";
import { poseCode, readPoseCode, EMOTE_ORDER } from "./motion.ts";
import {
    PEER_DELAY,
    pushSample,
    readPeer,
    samplePose,
    type PeerSample,
} from "./peers.ts";
import {
    createAvatar,
    easeToward,
    type Avatar,
    type ClipData,
    type VrmLike,
} from "./rig.ts";
import { createNameTag, type CanvasFactory, type NameTag } from "./tag.ts";
import { loadVRM } from "./vrm.ts";
import type { AvatarStyle } from "./style.ts";
import {
    emptyIntent,
    encodeIntent,
    readIntent,
    sameIntent,
    type AvatarIntent,
    type P3,
} from "./intent.ts";

export * from "./arrival.ts";
export * from "./facts.js";
export * from "./motion.ts";
export * from "./peers.ts";
export { drawProbe } from "./probe.js";
export {
    createAvatar,
    easeToward,
    retargetClip,
    type Avatar,
    type VrmLike,
    type ClipData,
} from "./rig.ts";
export { createNameTag, type NameTag } from "./tag.ts";
export {
    decodeLobbyMotion,
    isLobbyMotion,
    lobbyMotionSource,
    walkerMotion,
    type LobbyMotion,
} from "./lobby.ts";
export { loadVRM } from "./vrm.ts";
export {
    createUpperBody,
    solveTwoBone,
    type Aim,
    type HoldOptions,
    type LookOptions,
    type ReachOptions,
    type Side,
    type UpperBody,
    type UpperBodyState,
} from "./ik.ts";
export {
    createTraversal,
    findLedge,
    walkTraversal,
    type Ledge,
    type Traversal,
    type TraversalInput,
    type TraversalMode,
    type TraversalOptions,
    type TraversalOutput,
    type WalkerLike,
} from "./traversal.ts";
export { applyTraversal, type TraversalMoves } from "./traverse.ts";
export {
    checkKimodo,
    kimodoClip,
    kimodoMoments,
    fitMove,
    smoothKimodo,
    type FittedMove,
    readNpz,
    type KimodoBeat,
    type KimodoClip,
    type KimodoMoment,
    type KimodoMomentSpec,
    type KimodoSwing,
    type KimodoPin,
    type KimodoReport,
    type KimodoContacts,
    type KimodoOptions,
    somaNames,
} from "./kimodo.ts";
export {
    compareMoves,
    trackFromKimodo,
    TRACK_JOINTS,
    type MotionTrack,
    type MoveComparison,
    type MoveTraits,
    type TrackJoint,
} from "./compare.ts";
export {
    momentWithin,
    planStrike,
    SETTLE as STRIKE_SETTLE,
    type BodyPoint,
    type StrikeFrame,
    type StrikeInput,
    type StrikePlan,
} from "./strike.ts";
export {
    bodyCapsules,
    clearance,
    heldSegment,
    segmentDistance,
    type Capsule,
    type Clearance,
} from "./clearance.ts";
export {
    createMoves,
    matchMoves,
    moveWords,
    paceMove,
    type LoadedMove,
    type MoveCatalogue,
    type MoveEntry,
    type MoveMatch,
    type MovePace,
    type PacedMove,
    type MoveRequest,
    type Moves,
    type MovesOptions,
} from "./moves.ts";
export { applyStyle, type AvatarStyle } from "./style.ts";
export {
    INTENT_KIND,
    emptyIntent,
    encodeIntent,
    readIntent,
    sameIntent,
    type AvatarIntent,
} from "./intent.ts";
export {
    groundFromHeight,
    groundFromPhysics,
    type GroundProbe,
    type RayWorld,
} from "./ground.ts";

type Clips = Record<string, ClipData>;

export interface AvatarKitOptions {
    /** The game context's `services`: the visitor's avatar ref and `avatar()` bytes. */
    services: {
        identity: { avatar?: string };
        avatar?(ref: string, signal: AbortSignal): Promise<ArrayBuffer>;
    };
    /** The lobby's locomotion clips (the kit's motion/locomotion.json), fetched however the game loads files. */
    motion: () => Promise<Clips | null>;
    /** The lobby's emotes (motion/emotes.json or the game's own pick), fetched the first time one plays. */
    emotes?: () => Promise<Clips | null>;
    /** Bytes to an avatar. Defaults to `loadVRM`; a game with its own glTF reader passes that. */
    load?: (bytes: ArrayBuffer) => Promise<VrmLike>;
    /** Avatar height in the game's metres. */
    height?: number;
    /** Added to a peer pose's `h` so that 0 faces +z, for games whose forward is another way. */
    heading?: number;
    /** Give the visitor a stand-in body until their avatar loads. Off when the game has its own. */
    standIn?: boolean;
    /** Avatars loading at once. */
    maxLoads?: number;
    signal?: AbortSignal;
    canvas?: CanvasFactory;
    now?: () => number;
    onError?: (error: unknown, who: string) => void;
}

export interface OtherPlayer {
    id: string;
    name: string;
    vrm: string;
    talking: boolean;
    avatar: Avatar;
    tag: NameTag;
    samples: PeerSample[];
    drawn: boolean;
}

export interface AvatarKit {
    /** The visitor. Add `self.root` to the scene, place it, and set `self.motion`. */
    readonly self: Avatar;
    /** Everyone else, placed from their room poses. Add it to the scene once. */
    readonly group: THREE.Group;
    readonly others: ReadonlyMap<string, OtherPlayer>;
    readonly arrival: Arrival;
    /** Loads the visitor's avatar and the locomotion clips. Resolves false when the stand-in stays. */
    loadSelf(): Promise<boolean>;
    /**
     * Wears another avatar in place: the one the visitor just chose in the
     * page's picker (`connectAvatar` in @oncyber/game-runtime/avatar). The
     * body keeps its place, its motion and its clips, and the avatar worn
     * until now stays on until the new one has loaded. Resolves false when
     * it could not be loaded (the old one stays) or a later call replaced it.
     */
    wear(ref: string): Promise<boolean>;
    /** The page's `peers` list: `[{ id, name, vrm, x, y, z, h, a, talking }]`. */
    setPeers(list: unknown): void;
    /** Play a lobby emote on the visitor until `emote("")` or the game sets another motion. */
    emote(name: string): void;
    /** The visitor's pose for the page's `pose` message, with the motion encoded in `a`. */
    pose(
        position: { x: number; y: number; z: number },
        heading: number
    ): { x: number; y: number; z: number; h: number; a: number };
    /** Once a frame, before rendering. */
    update(seconds: number, camera: THREE.Camera): void;
    /**
     * The game's look on every avatar, the visitor's and everyone else's,
     * now and as they arrive: toon bands, an outline, a tint, a glow, a
     * scale. `null` puts the avatars back as they are.
     */
    style(style: AvatarStyle | null): void;
    /**
     * The visitor's look, reach, hold, foot and crouch as a small packet for
     * the game's `net` messages, or null when nothing changed since the
     * last one (and a second hasn't passed). `idOf` names a held object.
     */
    intent(idOf?: (object: THREE.Object3D) => string): object | null;
    /**
     * Another player's packet from `intent()`: their avatar looks, reaches
     * and holds the same, its IK run here. `objectFor` finds the object a
     * held id names, for that player (their racket, their torch).
     */
    applyIntent(
        playerId: string,
        packet: unknown,
        objectFor?: (id: string, playerId: string) => THREE.Object3D | null
    ): boolean;
    /** Spread into the game's `inspect()`. */
    inspect(): AvatarFacts;
    dispose(): void;
}

const point = new THREE.Vector3();
const TAG_COLORS = [0xff5f7e, 0x2f7bff, 0xffc23d, 0x3fbf5a, 0xa07bff, 0xff8a4a];
const colorFor = (id: string) => {
    let h = 0;
    for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return TAG_COLORS[h % TAG_COLORS.length];
};

export function createAvatarKit(options: AvatarKitOptions): AvatarKit {
    const height = options.height ?? 1.75;
    const now = options.now ?? (() => performance.now() / 1000);
    const load = options.load ?? ((bytes: ArrayBuffer) => loadVRM(bytes));
    const lifetime = new AbortController();
    options.signal?.addEventListener("abort", () => lifetime.abort(), {
        once: true,
    });
    const report =
        options.onError ??
        ((error, who) => console.warn(`[avatar kit] ${who}`, error));
    const self = createAvatar({ height, standIn: options.standIn });
    const group = new THREE.Group();
    group.name = "other-players";
    const others = new Map<string, OtherPlayer>();
    const arrival = createArrival();
    let camera: THREE.Camera | null = null,
        selfDrawn = false,
        disposed = false;
    // The avatar each body is wearing, by its ref; and the visitor's swaps.
    const worn = new Map<Avatar, string>();
    let wearing = 0,
        changes = 0;
    let look: AvatarStyle | null = null;
    let sent: AvatarIntent | null = null,
        sentAt = 0;
    const now_ = now;
    const remote = new WeakMap<Avatar, Record<string, THREE.Vector3 | null>>();

    let motion: Promise<Clips | null> | null = null,
        emotes: Promise<Clips | null> | null = null;
    const once = (
        source: (() => Promise<Clips | null>) | undefined,
        what: string
    ) =>
        source
            ? source().catch((error) => {
                  report(error, what);
                  return null;
              })
            : Promise.resolve(null);
    const locomotion = () => (motion ??= once(options.motion, "motion"));
    const emoteClips = () => (emotes ??= once(options.emotes, "emotes"));
    const giveEmotes = (avatar: Avatar, name: string) => {
        if (
            !options.emotes ||
            avatar.hasClip(name) ||
            !EMOTE_ORDER.includes(name as any)
        )
            return;
        void emoteClips().then((clips) => {
            if (!disposed) avatar.addClips(clips);
        });
    };

    const fetchAvatar = async (avatar: Avatar, ref: string) => {
        if (!options.services.avatar) throw new Error("AVATAR_SERVICE_MISSING");
        const [bytes, clips] = await Promise.all([
            options.services.avatar(ref, lifetime.signal),
            locomotion(),
        ]);
        const vrm = await load(bytes);
        if (disposed) {
            vrm.dispose?.();
            throw new Error("KIT_DISPOSED");
        }
        avatar.attach(vrm);
        avatar.addClips(clips);
        worn.set(avatar, ref);
    };

    // The visitor's own avatar: the first one, and any chosen later, which
    // takes the place of the one worn. The last one asked for wins.
    const putOn = async (ref: string) => {
        const turn = ++wearing;
        try {
            if (!options.services.avatar)
                throw new Error("AVATAR_SERVICE_MISSING");
            const [bytes, clips] = await Promise.all([
                options.services.avatar(ref, lifetime.signal),
                locomotion(),
            ]);
            const vrm = await load(bytes);
            if (disposed || turn !== wearing) {
                vrm.dispose?.();
                return false;
            }
            self.attach(vrm);
            self.addClips(clips);
            worn.set(self, ref);
            return true;
        } catch (error) {
            if (!disposed) report(error, "visitor");
            return false;
        }
    };

    // Other players' avatars load a few at a time.
    let loading = 0;
    const queue: Array<() => void> = [];
    const loadOther = (player: OtherPlayer, ref: string) => {
        const run = () => {
            if (
                disposed ||
                others.get(player.id) !== player ||
                player.vrm !== ref ||
                // Already wearing it. Another ref is a player who changed
                // avatar during the visit: it replaces the one they wore.
                worn.get(player.avatar) === ref
            )
                return next();
            loading++;
            fetchAvatar(player.avatar, ref)
                .catch((error) => report(error, `player ${player.id}`))
                .finally(() => {
                    loading--;
                    next();
                });
        };
        const next = () => {
            if (loading < (options.maxLoads ?? 2)) queue.shift()?.();
        };
        queue.push(run);
        next();
    };

    const addOther = (id: string): OtherPlayer => {
        const avatar = createAvatar({ height, color: colorFor(id) });
        avatar.setStyle(look);
        const tag = createNameTag("…", { canvas: options.canvas });
        tag.object.position.y = height + 0.22;
        avatar.root.add(tag.object);
        avatar.root.visible = false; // until its first pose is placed
        group.add(avatar.root);
        const player: OtherPlayer = {
            id,
            name: "",
            vrm: "",
            talking: false,
            avatar,
            tag,
            samples: [],
            drawn: false,
        };
        others.set(id, player);
        return player;
    };

    return {
        self,
        group,
        others,
        arrival,
        async loadSelf() {
            const ref = options.services.identity.avatar;
            if (!ref) {
                self.addClips(await locomotion());
                return false;
            }
            return putOn(ref);
        },
        async wear(ref) {
            if (typeof ref !== "string" || !ref) return false;
            if (worn.get(self) === ref) return true;
            const done = await putOn(ref);
            if (done) changes++;
            return done;
        },
        setPeers(list) {
            if (disposed) return;
            const t = now();
            const alive = new Set<string>();
            for (const raw of Array.isArray(list) ? list.slice(0, 32) : []) {
                const peer = readPeer(raw);
                if (!peer || alive.has(peer.id)) continue;
                alive.add(peer.id);
                const player = others.get(peer.id) ?? addOther(peer.id);
                if (peer.name !== player.name) {
                    player.name = peer.name;
                    player.tag.setName(peer.name);
                }
                if (peer.talking !== player.talking) {
                    player.talking = peer.talking;
                    player.tag.setTalking(peer.talking);
                }
                if (peer.vrm && peer.vrm !== player.vrm) {
                    player.vrm = peer.vrm;
                    loadOther(player, peer.vrm);
                }
                pushSample(player.samples, peer.pose, t, peer.fresh);
            }
            for (const player of [...others.values()]) {
                if (alive.has(player.id)) continue;
                player.tag.dispose();
                player.avatar.dispose();
                others.delete(player.id);
            }
        },
        intent(idOf) {
            const state = self.upper?.state();
            const p = (v: THREE.Vector3 | null): P3 | null =>
                v ? [v.x, v.y, v.z] : null;
            const name = (o: THREE.Object3D | null) =>
                o ? (idOf ? idOf(o) : o.userData?.netId ?? o.name ?? "") : "";
            const now: AvatarIntent = state
                ? {
                      look: p(state.look),
                      reach: {
                          left: p(state.reach.left),
                          right: p(state.reach.right),
                      },
                      foot: {
                          left: p(state.foot.left),
                          right: p(state.foot.right),
                      },
                      hold: {
                          left: name(state.hold.left),
                          right: name(state.hold.right),
                      },
                      grip: { ...state.grip },
                      crouch: self.crouch || 0,
                  }
                : emptyIntent();
            const t = now_();
            if (sent && sameIntent(sent, now) && t - sentAt < 1) return null;
            sent = now;
            sentAt = t;
            return encodeIntent(now);
        },
        applyIntent(playerId, packet, objectFor) {
            const intent = readIntent(packet);
            const player = others.get(playerId);
            if (!intent || !player) return false;
            const avatar = player.avatar;
            let goals = remote.get(avatar);
            if (!goals) remote.set(avatar, (goals = {}));
            const aim = (
                key: string,
                at: P3 | null,
                set: (v: THREE.Vector3 | null) => void
            ) => {
                if (!at) {
                    if (goals![key]) set(null);
                    goals![key] = null;
                    return;
                }
                if (!goals![key]) {
                    goals![key] = new THREE.Vector3();
                    set(goals![key]);
                }
                goals![key]!.set(at[0], at[1], at[2]);
            };
            aim("look", intent.look, (v) => avatar.lookAt(v));
            for (const side of ["left", "right"] as const) {
                aim(`reach-${side}`, intent.reach[side], (v) =>
                    avatar.reach(side, v)
                );
                aim(`foot-${side}`, intent.foot[side], (v) =>
                    avatar.reachFoot(side, v)
                );
                const id = intent.hold[side];
                const object = id && objectFor ? objectFor(id, playerId) : null;
                if (avatar.held(side) !== object) avatar.hold(side, object);
                if (!object) avatar.grip(side, intent.grip[side]);
            }
            avatar.crouch = intent.crouch;
            return true;
        },
        style(next) {
            look = next ?? null;
            self.setStyle(look);
            for (const player of others.values()) player.avatar.setStyle(look);
        },
        emote(name) {
            self.motion = name ? { emote: name } : {};
            if (name) giveEmotes(self, name);
        },
        pose(position, heading) {
            return {
                x: position.x,
                y: position.y,
                z: position.z,
                h: heading,
                a: poseCode(self.motion),
            };
        },
        update(seconds, view) {
            if (disposed) return;
            camera = view;
            arrival.update(seconds);
            selfDrawn = self.takeDrawn();
            self.drive(seconds, arrival.crouch);
            const t = now() - PEER_DELAY;
            for (const player of others.values()) {
                player.drawn = player.avatar.takeDrawn();
                const pose = samplePose(player.samples, t);
                if (!pose) continue;
                const root = player.avatar.root;
                root.visible = true;
                root.position.set(pose.x, pose.y, pose.z);
                root.rotation.y = pose.h + (options.heading ?? 0);
                player.avatar.motion = readPoseCode(pose.a, pose.speed);
                if (player.avatar.motion.emote)
                    giveEmotes(player.avatar, player.avatar.motion.emote);
                player.avatar.drive(seconds);
                player.tag.update(seconds);
            }
        },
        inspect() {
            let inFrame = false,
                facing = false;
            if (camera) {
                self.root.updateWorldMatrix(true, false);
                camera.updateMatrixWorld();
                const feet = self.root.getWorldPosition(new THREE.Vector3());
                // Drawn by the renderer last frame, with the body's middle inside the view.
                point
                    .copy(feet)
                    .setY(feet.y + height * 0.5 * (1 - arrival.crouch * 0.4))
                    .project(camera);
                inFrame =
                    selfDrawn &&
                    Math.abs(point.x) <= 1 &&
                    Math.abs(point.y) <= 1 &&
                    point.z > -1 &&
                    point.z < 1;
                const eye = camera.getWorldPosition(new THREE.Vector3());
                const forward = self.root.getWorldDirection(
                    new THREE.Vector3()
                );
                facing = faces(feet, Math.atan2(forward.x, forward.z), eye);
            }
            const shown = [...others.values()].filter((p) => p.drawn);
            return {
                avatarSelf: self.kind,
                avatarSelfInFrame: inFrame,
                avatarOthers: others.size,
                avatarOthersDrawn: shown.length,
                avatarOthersVrm: shown.filter((p) => p.avatar.kind === "vrm")
                    .length,
                avatarArrival: arrival.phase,
                avatarFacingCamera: facing,
                avatarHandsEmpty: arrival.handsEmpty,
                avatarTalking: [...others.values()].filter((p) => p.talking)
                    .length,
                avatarEmote: self.motion.emote ?? "",
                avatarSelfChanges: changes,
            };
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            lifetime.abort();
            queue.length = 0;
            for (const player of others.values()) {
                player.tag.dispose();
                player.avatar.dispose();
            }
            others.clear();
            group.parent?.remove(group);
            self.dispose();
        },
    };
}
