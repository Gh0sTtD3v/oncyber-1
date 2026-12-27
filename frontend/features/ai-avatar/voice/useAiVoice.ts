/**
 * Voiced AI avatars in a room. One visitor runs them for everyone:
 *
 * 1. Every visitor whose mic is on says so to the room every few seconds
 *    (VOICE_HOST_COMMAND). All agree on the same one (pickVoiceHost).
 * 2. That visitor asks the server for each avatar's voice session, connects
 *    it to the model, and lets it hear the room (BotAudio, as in the
 *    original voice script: the room's own mic, the peers, the other
 *    avatars; its voice plays from an <audio> element in the page).
 * 3. The avatars' voices go out mixed into that visitor's mic
 *    (setExtraMicAudio), so everyone in voice range hears them; their mute
 *    still mutes only them.
 * 4. Animations, and what they hear and say, reach every visitor as room
 *    commands; each visitor writes the spoken lines into their own chat.
 *
 * Private avatars (single player) skip all of that: every visitor with a
 * mic runs their own conversation while within its hearing range. It hears
 * only them, plays only in their tab, and its lines, what it heard and its
 * animations stay with them.
 *
 * Walking: the bot's `move` tool. Whoever runs its voice works out the
 * spot and, for the room's avatars, sends it as a room command; every
 * visitor then walks their own copy there over the space's navmesh.
 *
 * Browser only; mounted with the in-space AI layer.
 */
import { useEffect, useRef, useState } from "react";
import Camera from "@components/_3DExhibit-v2/three/camera";
import Players from "@components/_3DExhibit-v2/three/factory/player";
import Multiplayer from "@components/_3DExhibit-v2/three/factory/multiplayer";
import AIApi from "@api/ai/_api";
import {
    aiAvatarName,
    hasAiVoice,
    normalizeAiAvatar,
} from "../aiAvatarSettings";
import { worldArtworks } from "../worldArtworks";
import { setPathPlanner } from "../avatarMover";
import {
    applyMove,
    disposeWalkers,
    planMove,
    readMovePlan,
    walkableArtworks,
    type MoveRequest,
} from "../avatarMoves";
import { navmeshPlanner, resetWorldNavmesh } from "../navmesh/worldNavmesh";
import { RealtimeVoice, type VoiceSessionInfo } from "./RealtimeVoice";
import { AiBus, BotAudio } from "./BotAudio";
import { avatarChatId, voiceChatMessages } from "./voiceTranscript";
import { emitAiSpeech } from "../aiSpeech";
import { setAiDirectActions } from "../aiDirectMessages";
import { readActions, type AvatarAction } from "../avatarTools";
import {
    captionText,
    HOST_EXPIRY_MS,
    HOST_HEARTBEAT_MS,
    pickVoiceHost,
    VOICE_ANIMATION_COMMAND,
    VOICE_CAPTION_COMMAND,
    VOICE_HEARD_COMMAND,
    VOICE_HOST_COMMAND,
    VOICE_MOVE_COMMAND,
    VOICE_DIRECT_ACTIONS_COMMAND,
    voiceAnimation,
    beatNames,
    type HostBeat,
} from "./voiceRules";

/** Also how quickly hearing follows visitors walking in and out of range. */
const TICK_MS = 500;
/** The room mix is checked again this often (a mic published anew). */
const MIX_CHECK_MS = 5000;
/**
 * A private conversation outlives the visitor stepping out of range this
 * long, so walking around it doesn't reconnect it every time.
 */
const PRIVATE_LINGER_MS = 20_000;

/** How long to wait before trying an avatar again, by why it failed. */
const RETRY_MS: Record<string, number> = {
    busy: 60_000,
    network: 30_000,
    connect: 30_000,
    unavailable: 30_000,
    limit: 10 * 60_000,
};
const RETRY_OTHERWISE_MS = 5 * 60_000;

export interface AiVoiceState {
    /** Avatars someone in the room has a live voice for. */
    live: Record<string, { gated: boolean }>;
    /** Their names, from the dashboard. */
    names: Record<string, string>;
    /** This visitor's mic is on: the avatars can hear them. */
    micOn: boolean;
    /** Avatars in the space that have a voice. */
    voiced: string[];
    /** Why a voice couldn't start here (this visitor runs the voices). */
    problems: Record<string, string>;
}

interface Session {
    voice: RealtimeVoice | null;
    audio: BotAudio | null;
    live: boolean;
    gated: boolean;
    name: string;
}

interface Multiplayer {
    MultiplayerService?: { current: any };
    /** The space's chat: spoken lines are added to it. */
    chat?: { setMessages?: (update: (messages: any[]) => any[]) => void };
}

function strings(value: unknown): string[] {
    return Array.isArray(value)
        ? value.filter((v) => typeof v === "string").slice(0, 50)
        : [];
}

const EMPTY: AiVoiceState = {
    live: {},
    names: {},
    micOn: false,
    voiced: [],
    problems: {},
};

export function useAiVoice({
    world,
    exhibitId,
    multiplayer,
}: {
    world: { current: any };
    exhibitId: string | undefined;
    multiplayer: Multiplayer;
}): AiVoiceState {
    const [state, setState] = useState<AiVoiceState>(EMPTY);
    const service = multiplayer?.MultiplayerService;

    const beats = useRef(new Map<string, HostBeat>());
    const host = useRef<string | null>(null);
    const chat = useRef(multiplayer?.chat);
    chat.current = multiplayer?.chat;

    useEffect(() => {
        const svc = service?.current;
        if (!exhibitId || !svc?.onCommand) return;

        // The room's avatars, run here while this visitor is the host.
        const sessions = new Map<string, Session>();
        // Private avatars: this visitor's own conversations.
        const mine = new Map<string, Session>();
        const lastNear = new Map<string, number>();
        let ownMic: MediaStream | null = null;
        const retryAt = new Map<string, number>();
        const problems: Record<string, string> = {};
        let voiced: string[] = [];
        let bus: AiBus | null = null;
        // A clone of the room's mic track: it outlives the published track
        // being swapped for the mix with the avatars' voices.
        let mic: MediaStream | null = null;
        let lastBeat = 0;
        let lastMix = 0;
        let mixedKey = "";
        let disposed = false;
        let wasEditing = false;

        const artworks = (): any[] => worldArtworks(world);
        const byId = (id: string) =>
            artworks().find((a) => a?.userData?.id === id);
        const voiceChat = () => svc.roomService?.voiceChat;
        const placeOf = (artwork: any) =>
            artwork?.getWorldPosition
                ? artwork.getWorldPosition(artwork.position.clone())
                : artwork?.position;

        /** This visitor is within a (private) avatar's hearing range. */
        const nearMe = (id: string): boolean => {
            const artwork = byId(id);
            if (!artwork?.position) return false;
            const ai = normalizeAiAvatar(artwork.userData?.ai);
            if (ai.global) return true;
            const here = placeOf(artwork);
            const p = (Players as any)?.main?.position;
            return (
                !!p && Math.hypot(p.x - here.x, p.z - here.z) <= ai.hearingRange
            );
        };

        /**
         * Who is within an avatar's hearing range, along the floor: this
         * visitor, the others by voice id (their session id), and the other
         * voiced avatars.
         */
        const hearing = (id: string) => {
            const artwork = byId(id);
            const peers: Record<string, boolean> = {};
            const bots: Record<string, boolean> = {};
            if (!artwork?.position)
                return { mic: false, peers, bots, any: false };
            const ai = normalizeAiAvatar(artwork.userData?.ai);
            const range = ai.global ? Infinity : ai.hearingRange;
            const here = placeOf(artwork);
            const near = (p: any) =>
                ai.global ||
                (!!p && Math.hypot(p.x - here.x, p.z - here.z) <= range);
            const mic = near((Players as any)?.main?.position);
            const players = (Multiplayer as any)?.players ?? {};
            Object.keys(voiceChat()?.micStreams ?? {}).forEach((peer) => {
                peers[peer] = near(players[peer]?.position);
            });
            sessions.forEach((_, other) => {
                if (other === id) return;
                bots[other] = near(placeOf(byId(other)));
            });
            // Another avatar talking counts: they may talk to each other.
            const any =
                mic ||
                Object.values(peers).some(Boolean) ||
                Object.values(bots).some(Boolean);
            return { mic, peers, bots, any };
        };
        const me = (): string | undefined => svc.roomService?.room?.sessionId;

        // --- what the room says ------------------------------------------

        const onHost = (data: any, from: string) => {
            if (typeof from !== "string") return;
            beats.current.set(from, {
                sessionId: from,
                live: strings(data?.live),
                gated: strings(data?.gated),
                names: beatNames(data?.names),
                at: Date.now(),
            });
        };

        const playAnimation = async (avatarId: unknown, animation: unknown) => {
            const clip = voiceAnimation(animation);
            const artwork = typeof avatarId === "string" && byId(avatarId);
            if (!clip || !artwork?.isAvatarModel) return;
            await artwork.prepareAnimations?.({ [clip]: true });
            Object.keys(artwork.activeAnimations || {}).forEach((name) =>
                artwork.stopAnimation?.(name)
            );
            artwork.playAnimation?.(clip);
        };

        // From the room's host; with none, from whoever a message moved it.
        const fromHost = (from: string) =>
            !host.current || from === host.current;

        const onAnimation = (data: any, from: string) => {
            if (!fromHost(from)) return;
            return playAnimation(data?.avatarId, data?.animation);
        };

        // Where the room's avatar walks: every visitor walks their own copy.
        const onMoveCommand = (data: any, from: string) => {
            if (!fromHost(from) || typeof data?.avatarId !== "string") return;
            const plan = readMovePlan(data.plan);
            const artwork = byId(data.avatarId);
            if (!plan || !artwork?.isAvatarModel || (Camera as any).isEditing)
                return;
            applyMove(artwork, plan);
        };

        /**
         * The visitor it walks to: this one for a private avatar; else the
         * nearest visitor within its range.
         */
        const visitorFor = (id: string, own: boolean) => {
            const artwork = byId(id);
            if (!artwork) return null;
            const feet = (p: any) => (p ? { x: p.x, y: p.y, z: p.z } : null);
            const mine = feet((Players as any)?.main?.position);
            if (own) return mine;
            const near = hearing(id);
            const here = placeOf(artwork);
            const players = (Multiplayer as any)?.players ?? {};
            const candidates = [
                ...(near.mic && mine ? [mine] : []),
                ...Object.keys(near.peers)
                    .filter((peer) => near.peers[peer])
                    .map((peer) => feet(players[peer]?.position))
                    .filter(Boolean),
            ];
            let best = null;
            let bestDistance = Infinity;
            candidates.forEach((p) => {
                const d = Math.hypot(p.x - here.x, p.z - here.z);
                if (d < bestDistance) {
                    best = p;
                    bestDistance = d;
                }
            });
            return best;
        };

        /** `visitor`: who it walks to (a message's sender), else as voice picks. */
        const move = async (
            id: string,
            own: boolean,
            request: MoveRequest,
            visitor?: { x: number; y: number; z: number } | null
        ) => {
            const artwork = byId(id);
            if (!artwork?.isAvatarModel || (Camera as any).isEditing)
                return { success: false, error: "You can't walk right now" };
            const result = await planMove(artwork, request, {
                visitor: visitor !== undefined ? visitor : visitorFor(id, own),
                artworks: artworks(),
            });
            if ("error" in result)
                return { success: false, error: result.error };
            console.info("[ai-voice]", id, "walks:", request.to);
            if (own) applyMove(artwork, result.plan);
            else
                svc.sendCommand?.(VOICE_MOVE_COMMAND, {
                    avatarId: id,
                    plan: result.plan,
                });
            return { success: true };
        };

        // --- what message replies ask for ---------------------------------

        const positionOf = (p: any) => (p ? { x: p.x, y: p.y, z: p.z } : null);

        /** Does `actions` for avatar `id`, walking to `visitor` if asked. */
        const doActions = (
            id: string,
            actions: AvatarAction[],
            visitor: { x: number; y: number; z: number } | null
        ) => {
            const artwork = byId(id);
            if (!artwork?.isAvatarModel) return;
            const own = normalizeAiAvatar(artwork.userData?.ai).private;
            actions.forEach((action) => {
                if (action.type === "animation") {
                    if (own) playAnimation(id, action.animation);
                    else
                        svc.sendCommand?.(VOICE_ANIMATION_COMMAND, {
                            avatarId: id,
                            animation: action.animation,
                        });
                    return;
                }
                move(
                    id,
                    own,
                    { to: action.to, artwork: action.artwork },
                    visitor
                ).then((result) => {
                    if (!result.success)
                        console.info(
                            "[ai-text]",
                            id,
                            "can't walk:",
                            result.error
                        );
                });
            });
        };

        // A reply in this visitor's conversation: a private avatar, or the
        // host (or nobody hosting), does it here; else the host is asked.
        const onDirectActions = (id: string, actions: AvatarAction[]) => {
            const artwork = byId(id);
            if (!artwork?.isAvatarModel) return;
            const own = normalizeAiAvatar(artwork.userData?.ai).private;
            if (own || !host.current || host.current === me())
                doActions(
                    id,
                    actions,
                    positionOf((Players as any)?.main?.position)
                );
            else
                svc.sendCommand?.(VOICE_DIRECT_ACTIONS_COMMAND, {
                    avatarId: id,
                    actions,
                });
        };

        // The host does what another visitor's reply asked, walking to them.
        const onDirectActionsCommand = (data: any, from: string) => {
            if (!host.current || host.current !== me()) return;
            if (typeof data?.avatarId !== "string" || from === me()) return;
            const players = (Multiplayer as any)?.players ?? {};
            doActions(
                data.avatarId,
                readActions(data.actions),
                positionOf(players[from]?.position)
            );
        };

        // The chat keeps the newest first.
        const toChat = (messages: ReturnType<typeof voiceChatMessages>) => {
            if (messages.length)
                chat.current?.setMessages?.((list) => [
                    ...messages.slice().reverse(),
                    ...list,
                ]);
        };

        /** The dashboard's name once known, else the avatar's own. */
        const knownNames: Record<string, string> = {};
        const nameOf = (avatarId: string, sent?: unknown) => {
            const given = beatNames({ [avatarId]: sent })[avatarId];
            if (given) knownNames[avatarId] = given;
            if (knownNames[avatarId]) return knownNames[avatarId];
            for (const beat of Array.from(beats.current.values()))
                if (beat.names[avatarId]) return beat.names[avatarId];
            return aiAvatarName(byId(avatarId)?.userData);
        };

        // What an avatar said.
        const onCaption = (data: any, from: string) => {
            if (from !== host.current || typeof data?.avatarId !== "string")
                return;
            if (typeof data.text === "string")
                emitAiSpeech(data.avatarId, data.text);
            toChat(
                voiceChatMessages({
                    sessionId: avatarChatId(data.avatarId),
                    username: nameOf(data.avatarId, data.name),
                    text: data.text,
                })
            );
        };

        // What it heard: under the speaker's name when only one was near.
        const onHeard = (data: any, from: string) => {
            if (from !== host.current || typeof data?.avatarId !== "string")
                return;
            const speaker =
                typeof data.speaker === "string" && data.speaker
                    ? data.speaker
                    : "";
            toChat(
                voiceChatMessages({
                    sessionId: speaker || `${avatarChatId(data.avatarId)}:near`,
                    username: speaker
                        ? "Visitor"
                        : `Someone near ${nameOf(data.avatarId)}`,
                    text: data.text,
                })
            );
        };

        svc.onCommand(VOICE_HOST_COMMAND, onHost);
        svc.onCommand(VOICE_ANIMATION_COMMAND, onAnimation);
        svc.onCommand(VOICE_CAPTION_COMMAND, onCaption);
        svc.onCommand(VOICE_HEARD_COMMAND, onHeard);
        svc.onCommand(VOICE_MOVE_COMMAND, onMoveCommand);
        svc.onCommand(VOICE_DIRECT_ACTIONS_COMMAND, onDirectActionsCommand);
        const stopDirectActions = setAiDirectActions(onDirectActions);
        // Routes go around walls, over the space's navmesh.
        setPathPlanner(navmeshPlanner);

        // --- running the voices ------------------------------------------

        const stopSession = (id: string, own = false) => {
            const list = own ? mine : sessions;
            const session = list.get(id);
            if (!session) return;
            list.delete(id);
            session.voice?.close();
            session.audio?.dispose();
        };

        const fail = (id: string, reason: string, own = false) => {
            stopSession(id, own);
            problems[id] = reason || "unavailable";
            retryAt.set(
                id,
                Date.now() + (RETRY_MS[reason] ?? RETRY_OTHERWISE_MS)
            );
            console.warn("[ai-voice]", id, reason);
        };

        /** `own`: a private avatar's conversation with this visitor. */
        const startSession = async (id: string, own = false) => {
            const list = own ? mine : sessions;
            const session: Session = {
                voice: null,
                audio: null,
                live: false,
                gated: false,
                name: "",
            };
            list.set(id, session);
            let res: any;
            try {
                res = await AIApi.opts({ timeout: 20_000 }).avatarVoiceSession({
                    exhibitId,
                    avatarId: id,
                });
            } catch {
                res = { type: "refused", reason: "network" };
            }
            if (disposed || list.get(id) !== session) return;
            const input = own ? ownMic : mic;
            // Its own bus: it hears no other avatar, and none hears it.
            const sessionBus = own ? new AiBus() : bus;
            if (!input || !sessionBus) return void list.delete(id);
            if (res?.type !== "session") return fail(id, res?.reason, own);

            session.gated = !!res.nameGated;
            session.name = typeof res.name === "string" ? res.name : "";
            const audio = new BotAudio(
                id,
                session.name || id,
                input,
                sessionBus
            );
            session.audio = audio;
            const voice = new RealtimeVoice({
                session: res as VoiceSessionInfo,
                input: audio.input,
                onOutput: (stream) => audio.playOutput(stream),
                onStatus: (status) => {
                    if (list.get(id) !== session) return;
                    if (status === "live") {
                        session.live = true;
                        delete problems[id];
                        console.info("[ai-voice]", id, "is listening");
                        // Tell the room now, not at the next beat.
                        if (!own) lastBeat = 0;
                    }
                    if (status === "failed") fail(id, "connect", own);
                },
                onCaption: (text) =>
                    own
                        ? (emitAiSpeech(id, text),
                          toChat(
                              voiceChatMessages({
                                  sessionId: avatarChatId(id),
                                  username: nameOf(id, session.name),
                                  text,
                              })
                          ))
                        : svc.sendCommand?.(VOICE_CAPTION_COMMAND, {
                              avatarId: id,
                              name: session.name,
                              text,
                          }),
                onHeard: (text) => {
                    if (own) {
                        const self = me();
                        return toChat(
                            voiceChatMessages({
                                sessionId: self || `${avatarChatId(id)}:near`,
                                username: "You",
                                text: captionText(text),
                            })
                        );
                    }
                    const near = hearing(id);
                    const self = me();
                    const speakers = [
                        ...(near.mic && self ? [self] : []),
                        ...Object.keys(near.peers).filter((p) => near.peers[p]),
                    ];
                    svc.sendCommand?.(VOICE_HEARD_COMMAND, {
                        avatarId: id,
                        text: captionText(text),
                        speaker: speakers.length === 1 ? speakers[0] : "",
                    });
                },
                canAnswer: () => (own ? nearMe(id) : hearing(id).any),
                onMove: (request) => move(id, own, request),
                artworkTitles: walkableArtworks(artworks()).map((a) => a.title),
                onAnimation: (animation) =>
                    own
                        ? playAnimation(id, animation)
                        : svc.sendCommand?.(VOICE_ANIMATION_COMMAND, {
                              avatarId: id,
                              animation,
                          }),
            });
            session.voice = voice;
            voice.start();
        };

        /** Ready to run voices: the room's mic, cloned. */
        const startHosting = (): boolean => {
            if (!bus) bus = new AiBus();
            const live = mic?.getAudioTracks()[0]?.readyState === "live";
            if (!live) {
                const track = voiceChat()?.rawMicTrack;
                if (!track || track.readyState !== "live") return false;
                mic = new MediaStream([track.clone()]);
            }
            return true;
        };

        const stopHosting = () => {
            if (!bus && sessions.size === 0) return;
            const wasLive = Array.from(sessions.values()).some((s) => s.live);
            Array.from(sessions.keys()).forEach((id) => stopSession(id));
            // Say at once that these voices are gone from here.
            if (wasLive) lastBeat = 0;
            bus = null;
            mic?.getTracks().forEach((t) => t.stop());
            mic = null;
            if (mixedKey) voiceChat()?.setExtraMicAudio?.([]);
            mixedKey = "";
        };

        const runVoices = (voiced: string[], now: number) => {
            if (!startHosting()) return;
            const voiceSvc = voiceChat();
            voiced.forEach((id) => {
                if (!sessions.has(id) && (retryAt.get(id) ?? 0) <= now)
                    startSession(id);
            });
            sessions.forEach((_, id) => {
                if (!voiced.includes(id)) stopSession(id);
            });
            const muted = !!voiceSvc?.isMuted?.();
            sessions.forEach(({ audio }, id) => {
                if (!audio) return;
                audio.connectRemoteAudio(voiceSvc?.micStreams ?? {});
                audio.setMicMuted(muted);
                // Only who is within its hearing range reaches the model.
                const { mic, peers, bots } = hearing(id);
                audio.setHearing(mic, peers, bots);
            });

            // The room hears them through this visitor's mic.
            const outputs = Array.from(sessions.values())
                .map((s) => s.audio?.output)
                .filter(Boolean) as MediaStream[];
            const key = outputs.map((s) => s.id).join();
            if (key !== mixedKey || now - lastMix > MIX_CHECK_MS) {
                lastMix = now;
                mixedKey = key;
                voiceSvc?.setExtraMicAudio?.(outputs);
            }
        };

        const dropOwnMic = () => {
            ownMic?.getTracks().forEach((t) => t.stop());
            ownMic = null;
        };

        /**
         * Private avatars: a conversation of this visitor's own with each one
         * they are near, ended a while after they walk away. Nothing goes to
         * the room.
         */
        const runPrivate = (ids: string[], now: number, canTalk: boolean) => {
            mine.forEach((_, id) => {
                if (!canTalk || !ids.includes(id)) stopSession(id, true);
            });
            const near: Record<string, boolean> = {};
            ids.forEach((id) => {
                near[id] = canTalk && nearMe(id);
                if (near[id]) lastNear.set(id, now);
                else if (
                    mine.has(id) &&
                    now - (lastNear.get(id) ?? 0) > PRIVATE_LINGER_MS
                )
                    stopSession(id, true);
            });
            const wanted = ids.filter((id) => near[id] || mine.has(id));
            if (wanted.length === 0) return dropOwnMic();

            if (ownMic?.getAudioTracks()[0]?.readyState !== "live") {
                const track = voiceChat()?.rawMicTrack;
                if (!track || track.readyState !== "live") return;
                ownMic = new MediaStream([track.clone()]);
            }
            const muted = !!voiceChat()?.isMuted?.();
            wanted.forEach((id) => {
                const session = mine.get(id);
                if (!session) {
                    if ((retryAt.get(id) ?? 0) <= now) startSession(id, true);
                    return;
                }
                session.audio?.setMicMuted(muted);
                // It hears only this visitor, and only within range.
                session.audio?.setHearing(near[id], {}, {});
            });
        };

        // --- every second ------------------------------------------------

        const publish = () => {
            const now = Date.now();
            const live: AiVoiceState["live"] = {};
            const names: AiVoiceState["names"] = {};
            beats.current.forEach((beat) => {
                if (now - beat.at > HOST_EXPIRY_MS) return;
                beat.live.forEach((id) => {
                    live[id] = { gated: beat.gated.includes(id) };
                    if (beat.names[id]) names[id] = beat.names[id];
                });
            });
            // This visitor's own conversations with private avatars.
            mine.forEach((session, id) => {
                if (!session.live) return;
                live[id] = { gated: session.gated };
                if (session.name) names[id] = session.name;
            });
            const voiceSvc = voiceChat();
            const next: AiVoiceState = {
                live,
                names,
                micOn: !!voiceSvc?.localMicStream && !voiceSvc.isMuted?.(),
                voiced,
                problems: { ...problems },
            };
            setState((prev) =>
                JSON.stringify(prev) === JSON.stringify(next) ? prev : next
            );
        };

        const tick = () => {
            const now = Date.now();
            const self = me();
            const voiceSvc = voiceChat();
            const avatars = artworks().filter(
                (a) => a?.isAvatarModel && hasAiVoice(a.userData)
            );
            voiced = avatars.map((a) => a.userData.id as string);
            const own = avatars
                .filter((a) => normalizeAiAvatar(a.userData.ai).private)
                .map((a) => a.userData.id as string);
            const shared = voiced.filter((id) => !own.includes(id));
            // Editing: everyone back to their spot; the space may change.
            const editing = !!(Camera as any).isEditing;
            if (editing && !wasEditing) {
                disposeWalkers();
                resetWorldNavmesh();
            }
            wasEditing = editing;
            const canTalk =
                !!self &&
                !editing &&
                !!voiceSvc?.isVoiceEnabled?.() &&
                !!voiceSvc?.localMicStream;
            const canHost = canTalk && shared.length > 0;

            beats.current.forEach((beat, id) => {
                if (now - beat.at > HOST_EXPIRY_MS) beats.current.delete(id);
            });
            if (canHost && now - lastBeat >= HOST_HEARTBEAT_MS) {
                lastBeat = now;
                const live = Array.from(sessions.entries())
                    .filter(([, s]) => s.live)
                    .map(([id]) => id);
                const names: Record<string, string> = {};
                live.forEach((id) => {
                    const name = sessions.get(id)?.name;
                    if (name) names[id] = name;
                });
                const beat = {
                    live,
                    gated: live.filter((id) => sessions.get(id)?.gated),
                    names,
                };
                // Counted at once; the room's echo refreshes it.
                onHost(beat, self);
                svc.sendCommand?.(VOICE_HOST_COMMAND, beat);
            }
            if (!canHost && self) beats.current.delete(self);

            host.current = pickVoiceHost(beats.current.values(), now);
            if (canHost && host.current === self) runVoices(shared, now);
            else stopHosting();
            runPrivate(own, now, canTalk);

            publish();
        };

        tick();
        const timer = setInterval(tick, TICK_MS);
        return () => {
            disposed = true;
            clearInterval(timer);
            svc.offCommand?.(VOICE_HOST_COMMAND, onHost);
            svc.offCommand?.(VOICE_ANIMATION_COMMAND, onAnimation);
            svc.offCommand?.(VOICE_CAPTION_COMMAND, onCaption);
            svc.offCommand?.(VOICE_HEARD_COMMAND, onHeard);
            svc.offCommand?.(VOICE_MOVE_COMMAND, onMoveCommand);
            svc.offCommand?.(
                VOICE_DIRECT_ACTIONS_COMMAND,
                onDirectActionsCommand
            );
            stopDirectActions();
            disposeWalkers();
            setPathPlanner();
            resetWorldNavmesh();
            stopHosting();
            Array.from(mine.keys()).forEach((id) => stopSession(id, true));
            dropOwnMic();
        };
    }, [service, exhibitId, world]);

    return state;
}
