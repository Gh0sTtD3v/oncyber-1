/**
 * Voiced AI avatars in a room. One visitor runs them for everyone:
 *
 * 1. Every visitor whose mic is on says so to the room every few seconds
 *    (VOICE_HOST_COMMAND). All agree on the same one (pickVoiceHost).
 * 2. That visitor asks the server for each avatar's voice session, connects
 *    it to the model, and lets it hear the room (VoiceInputs).
 * 3. The avatars' voices go out mixed into that visitor's mic
 *    (setExtraMicAudio), so everyone in voice range hears them; their mute
 *    still mutes only them.
 * 4. Animations and captions reach every visitor as room commands.
 *
 * Browser only; mounted with the in-space AI layer.
 */
import { useEffect, useRef, useState } from "react";
import Camera from "@components/_3DExhibit-v2/three/camera";
import AIApi from "@api/ai/_api";
import { hasAiVoice } from "../aiAvatarSettings";
import { RealtimeVoice, type VoiceSessionInfo } from "./RealtimeVoice";
import { VoiceInputs } from "./VoiceInputs";
import {
    captionText,
    HOST_EXPIRY_MS,
    HOST_HEARTBEAT_MS,
    pickVoiceHost,
    VOICE_ANIMATION_COMMAND,
    VOICE_CAPTION_COMMAND,
    VOICE_HOST_COMMAND,
    voiceAnimation,
    type HostBeat,
} from "./voiceRules";

const TICK_MS = 1000;
/** The room mix is checked again this often (a mic published anew). */
const MIX_CHECK_MS = 5000;
/** A caption stays this long. */
export const CAPTION_MS = 12_000;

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
    /** This visitor's mic is on: the avatars can hear them. */
    micOn: boolean;
    /** The last thing each avatar said. */
    captions: Record<string, { text: string; at: number }>;
}

interface Session {
    voice: RealtimeVoice | null;
    audio: HTMLAudioElement | null;
    output: MediaStream | null;
    live: boolean;
    gated: boolean;
}

interface Multiplayer {
    MultiplayerService?: { current: any };
}

function strings(value: unknown): string[] {
    return Array.isArray(value)
        ? value.filter((v) => typeof v === "string").slice(0, 50)
        : [];
}

const EMPTY: AiVoiceState = { live: {}, micOn: false, captions: {} };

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
    const captions = useRef<AiVoiceState["captions"]>({});

    useEffect(() => {
        const svc = service?.current;
        if (!exhibitId || !svc?.onCommand) return;

        const sessions = new Map<string, Session>();
        const retryAt = new Map<string, number>();
        let inputs: VoiceInputs | null = null;
        let mic: MediaStream | null = null;
        let micRequested = false;
        let lastBeat = 0;
        let lastMix = 0;
        let mixedKey = "";
        let disposed = false;

        const artworks = (): any[] => world.current?.getArtworks?.() ?? [];
        const byId = (id: string) =>
            artworks().find((a) => a?.userData?.id === id);
        const voiceChat = () => svc.roomService?.voiceChat;
        const me = (): string | undefined => svc.roomService?.room?.sessionId;

        // --- what the room says ------------------------------------------

        const onHost = (data: any, from: string) => {
            if (typeof from !== "string") return;
            beats.current.set(from, {
                sessionId: from,
                live: strings(data?.live),
                gated: strings(data?.gated),
                at: Date.now(),
            });
        };

        const onAnimation = async (data: any, from: string) => {
            if (from !== host.current) return;
            const clip = voiceAnimation(data?.animation);
            const artwork = byId(data?.avatarId);
            if (!clip || !artwork?.isAvatarModel) return;
            await artwork.prepareAnimations?.({ [clip]: true });
            Object.keys(artwork.activeAnimations || {}).forEach((name) =>
                artwork.stopAnimation?.(name)
            );
            artwork.playAnimation?.(clip);
        };

        const onCaption = (data: any, from: string) => {
            if (from !== host.current || typeof data?.avatarId !== "string")
                return;
            const text = captionText(data.text);
            if (!text) return;
            captions.current = {
                ...captions.current,
                [data.avatarId]: { text, at: Date.now() },
            };
            publish();
        };

        svc.onCommand(VOICE_HOST_COMMAND, onHost);
        svc.onCommand(VOICE_ANIMATION_COMMAND, onAnimation);
        svc.onCommand(VOICE_CAPTION_COMMAND, onCaption);

        // --- running the voices ------------------------------------------

        const stopSession = (id: string) => {
            const session = sessions.get(id);
            if (!session) return;
            sessions.delete(id);
            session.voice?.close();
            if (session.audio) {
                session.audio.pause();
                session.audio.srcObject = null;
            }
            inputs?.removeBot(id);
        };

        const fail = (id: string, reason: string) => {
            stopSession(id);
            retryAt.set(
                id,
                Date.now() + (RETRY_MS[reason] ?? RETRY_OTHERWISE_MS)
            );
            console.warn("[ai-voice]", id, reason);
        };

        const startSession = async (id: string) => {
            const session: Session = {
                voice: null,
                audio: null,
                output: null,
                live: false,
                gated: false,
            };
            sessions.set(id, session);
            let res: any;
            try {
                res = await AIApi.opts({ timeout: 20_000 }).avatarVoiceSession({
                    exhibitId,
                    avatarId: id,
                });
            } catch {
                res = { type: "refused", reason: "network" };
            }
            if (disposed || sessions.get(id) !== session || !inputs) return;
            if (res?.type !== "session") return fail(id, res?.reason);

            session.gated = !!res.nameGated;
            const voice = new RealtimeVoice({
                session: res as VoiceSessionInfo,
                input: inputs.inputFor(id),
                onOutput: (stream) => {
                    // Played here too (and a playing element keeps a remote
                    // stream flowing into the mixes).
                    const audio = session.audio ?? new Audio();
                    audio.autoplay = true;
                    audio.srcObject = stream;
                    audio.play?.().catch(() => {});
                    session.audio = audio;
                    session.output = stream;
                    inputs?.setBotVoice(id, stream);
                },
                onStatus: (status) => {
                    if (sessions.get(id) !== session) return;
                    if (status === "live") {
                        session.live = true;
                        // Tell the room now, not at the next beat.
                        lastBeat = 0;
                    }
                    if (status === "failed") fail(id, "connect");
                },
                onCaption: (text) =>
                    svc.sendCommand?.(VOICE_CAPTION_COMMAND, {
                        avatarId: id,
                        text,
                    }),
                onUsage: (tokens) =>
                    AIApi.avatarVoiceUsage({
                        exhibitId,
                        avatarId: id,
                        tokens,
                    }).catch(() => {}),
                onAnimation: (animation) =>
                    svc.sendCommand?.(VOICE_ANIMATION_COMMAND, {
                        avatarId: id,
                        animation,
                    }),
            });
            session.voice = voice;
            voice.start();
        };

        const startHosting = () => {
            if (!inputs) inputs = new VoiceInputs();
            if (!micRequested) {
                micRequested = true;
                // Its own capture: the published mic will carry the
                // avatars' voices, which they must not hear back.
                navigator.mediaDevices
                    ?.getUserMedia({
                        audio: {
                            echoCancellation: true,
                            noiseSuppression: true,
                        },
                    })
                    .then((stream) => {
                        if (disposed || !inputs) {
                            stream.getTracks().forEach((t) => t.stop());
                            return;
                        }
                        mic = stream;
                        inputs.setMic(stream);
                    })
                    .catch(() => {
                        micRequested = false;
                    });
            }
        };

        const stopHosting = () => {
            if (!inputs && sessions.size === 0) return;
            const wasLive = Array.from(sessions.values()).some((s) => s.live);
            Array.from(sessions.keys()).forEach(stopSession);
            // Say at once that these voices are gone from here.
            if (wasLive) lastBeat = 0;
            inputs?.dispose();
            inputs = null;
            mic?.getTracks().forEach((t) => t.stop());
            mic = null;
            micRequested = false;
            if (mixedKey) voiceChat()?.setExtraMicAudio?.([]);
            mixedKey = "";
        };

        const runVoices = (voiced: string[], now: number) => {
            startHosting();
            const voiceSvc = voiceChat();
            voiced.forEach((id) => {
                if (!sessions.has(id) && (retryAt.get(id) ?? 0) <= now)
                    startSession(id);
            });
            sessions.forEach((_, id) => {
                if (!voiced.includes(id)) stopSession(id);
            });
            inputs.setPeers(voiceSvc?.micStreams ?? {});
            inputs.setMicEnabled(!voiceSvc?.isMuted?.());

            const outputs = Array.from(sessions.values())
                .map((s) => s.output)
                .filter(Boolean) as MediaStream[];
            const key = outputs.map((s) => s.id).join();
            if (key !== mixedKey || now - lastMix > MIX_CHECK_MS) {
                lastMix = now;
                mixedKey = key;
                voiceSvc?.setExtraMicAudio?.(outputs);
            }
        };

        // --- every second ------------------------------------------------

        const publish = () => {
            const now = Date.now();
            const live: AiVoiceState["live"] = {};
            beats.current.forEach((beat) => {
                if (now - beat.at > HOST_EXPIRY_MS) return;
                beat.live.forEach(
                    (id) => (live[id] = { gated: beat.gated.includes(id) })
                );
            });
            const voiceSvc = voiceChat();
            const fresh: AiVoiceState["captions"] = {};
            Object.entries(captions.current).forEach(([id, c]) => {
                if (now - c.at < CAPTION_MS) fresh[id] = c;
            });
            captions.current = fresh;
            const next: AiVoiceState = {
                live,
                micOn: !!voiceSvc?.localMicStream && !voiceSvc.isMuted?.(),
                captions: fresh,
            };
            setState((prev) =>
                JSON.stringify(prev) === JSON.stringify(next) ? prev : next
            );
        };

        const tick = () => {
            const now = Date.now();
            const self = me();
            const voiceSvc = voiceChat();
            const voiced = artworks()
                .filter((a) => a?.isAvatarModel && hasAiVoice(a.userData))
                .map((a) => a.userData.id as string);
            const canHost =
                !!self &&
                voiced.length > 0 &&
                !(Camera as any).isEditing &&
                !!voiceSvc?.isVoiceEnabled?.() &&
                !!voiceSvc?.localMicStream;

            beats.current.forEach((beat, id) => {
                if (now - beat.at > HOST_EXPIRY_MS) beats.current.delete(id);
            });
            if (canHost && now - lastBeat >= HOST_HEARTBEAT_MS) {
                lastBeat = now;
                const live = Array.from(sessions.entries())
                    .filter(([, s]) => s.live)
                    .map(([id]) => id);
                const beat = {
                    live,
                    gated: live.filter((id) => sessions.get(id)?.gated),
                };
                // Counted at once; the room's echo refreshes it.
                onHost(beat, self);
                svc.sendCommand?.(VOICE_HOST_COMMAND, beat);
            }
            if (!canHost && self) beats.current.delete(self);

            host.current = pickVoiceHost(beats.current.values(), now);
            if (canHost && host.current === self) runVoices(voiced, now);
            else stopHosting();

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
            stopHosting();
        };
    }, [service, exhibitId, world]);

    return state;
}
