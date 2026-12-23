import type { Room } from "colyseus.js";
import { ARENA_HTTP_URL } from "@utils/arena/constants";
import { ColyseusSignaling } from "@utils/voiceChat/ColyseusSignaling";
import type { WebRTCClient } from "@utils/voiceChat/WebRTCClient";
import { VoiceLevels } from "./voiceLevels";
import { TalkingMeter } from "./gameTalking";
import { isPhone, wantsPan, type VoicePlan } from "@utils/voiceChat/voicePlan";

const PLAYBACK = "Tap or press a key to hear nearby visitors.";
const RETRYING = "Reconnecting voice…";
const FAILED = "Voice couldn’t connect. Mute and unmute to retry.";
const DEVICE = "Microphone disconnected. Tap the mic to reconnect.";

export type VoiceState = "off" | "connecting" | "live" | "muted";

/**
 * Voice in one room, held by the page: the same WebRTC mesh and room
 * signalling as native spaces. The page listens as soon as it is in the
 * room and publishes a microphone only when its visitor turns one on, so a
 * framed game or world never touches the microphone itself. One per room
 * connection; a game's room and a framed world's room both use it.
 */
export class RoomVoice {
    readonly levels = new VoiceLevels();
    readonly talking = new TalkingMeter();
    state: VoiceState = "off";
    error = "";
    private closed = false;
    private voice: WebRTCClient | null = null;
    private signaling: ColyseusSignaling | null = null;
    private microphone: MediaStream | null = null;
    private audio = new Map<string, HTMLAudioElement>();
    private listening: Promise<void> | null = null;
    private reconnect: ReturnType<typeof setInterval> | undefined;
    private checking = false;
    private blocked = new Set<HTMLAudioElement>();

    constructor(
        private room: Room,
        private options: {
            /** How loud a room member is heard, 0 to 1. */
            volume(id: string): number;
            onChange(state: VoiceState, error: string): void;
            /** A room member's microphone came on, or went off. */
            onPublished?(id: string, published: boolean): void;
            /** Left (-1) to right (1), when the room plans voice. */
            pan?(id: string): number;
            /** The room's voice plan changed (who you hear, your area). */
            onPlan?(plan: VoicePlan): void;
        }
    ) {}

    /** The room's voice plan; null in a room without one. */
    plan: VoicePlan | null = null;
    private panning = false;

    private update(next: { state?: VoiceState; error?: string }) {
        if (next.state && next.state !== this.state)
            this.signaling?.setFlags({ mic: next.state === "live" });
        this.state = next.state ?? this.state;
        this.error = next.error ?? this.error;
        if (!this.closed) this.options.onChange(this.state, this.error);
    }

    /** Applies the volume rule to everyone heard now. */
    updateVolumes() {
        this.audio.forEach((audio, id) => {
            const volume = this.options.volume(id);
            // Desktop with the plan: through the audio graph, left or right.
            if (
                this.panning &&
                this.levels.spatial(id, volume, this.options.pan?.(id) ?? 0)
            ) {
                if (!audio.muted) audio.muted = true;
                return;
            }
            if (!this.levels.remoteVolume(id, volume)) audio.volume = volume;
        });
    }

    private receivePlan = (plan: VoicePlan) => {
        if (this.closed || !this.voice) return;
        // Warm peers keep a silent sender: walking closer is a track swap.
        this.voice.prewarmMic = true;
        plan.peers.forEach((peer) =>
            this.voice?.setMicGated(peer.id, !peer.send)
        );
        if (!this.plan) this.panning = wantsPan();
        this.plan = plan;
        this.updateVolumes();
        this.options.onPlan?.(plan);
    };

    private removeAudio(id: string) {
        const audio = this.audio.get(id);
        if (!audio) return;
        this.blocked.delete(audio);
        this.playbackListeners();
        audio.onpause = null;
        audio.pause();
        audio.srcObject = null;
        this.audio.delete(id);
        this.levels.set(id, null);
        this.talking.unwatch(id);
        if (!this.closed) this.options.onPublished?.(id, false);
    }

    /** Join the voice mesh without a microphone, so you hear people nearby. */
    listen = () => {
        this.listening ||= this.startListening().catch((error) => {
            this.listening = null;
            throw error;
        });
        return this.listening;
    };

    private startListening = async () => {
        const { WebRTCClient } = await import("@utils/voiceChat/WebRTCClient");
        if (this.closed) return;
        const voice = new WebRTCClient();
        this.voice = voice;
        voice.on("user-published", (user, stream, channel) => {
            if (this.closed || channel !== "mic") return;
            this.removeAudio(user.uid);
            const audio = new Audio();
            // Explicit play() below owns playback and the blocked path.
            audio.autoplay = false;
            audio.srcObject = stream;
            this.audio.set(user.uid, audio);
            // Browser interruptions may pause an established call without
            // changing the ICE state. Resume only a still-current remote stream.
            audio.onpause = () => {
                if (
                    !this.closed &&
                    !audio.muted &&
                    audio.paused &&
                    stream.active &&
                    this.audio.get(user.uid) === audio &&
                    !this.blocked.has(audio)
                )
                    this.play(user.uid, audio);
            };
            this.levels.set(user.uid, stream);
            this.talking.watch(user.uid, stream);
            this.updateVolumes();
            this.options.onPublished?.(user.uid, true);
            this.play(user.uid, audio);
        });
        voice.on("user-unpublished", (user, stream) => {
            if (this.audio.get(user.uid)?.srcObject === stream)
                this.removeAudio(user.uid);
        });
        voice.on("user-left", (user) => this.removeAudio(user.uid));
        this.signaling = new ColyseusSignaling(this.room);
        this.signaling.onPlan(this.receivePlan);
        this.signaling.setFlags({
            mic: this.state === "live",
            phone: isPhone(),
        });
        await voice.init({
            transport: this.signaling,
            userId: this.room.sessionId,
            turnBaseUrl: ARENA_HTTP_URL,
        });
        voice.setRole("host");
    };

    private play(id: string, audio: HTMLAudioElement) {
        void audio
            .play()
            .then(() => {
                if (this.closed || this.audio.get(id) !== audio) return;
                this.blocked.delete(audio);
                this.playbackListeners();
            })
            .catch(() => {
                if (this.closed || this.audio.get(id) !== audio) return;
                // The user may have enabled voice before negotiation finished.
                // The context was unlocked by that tap. Never route the local
                // capture back to the listener or play through both paths.
                if (
                    audio.paused &&
                    id !== this.room.sessionId &&
                    this.levels.playRemote(id, this.options.volume(id))
                ) {
                    audio.muted = true;
                    this.blocked.delete(audio);
                    this.playbackListeners();
                    return;
                }
                this.blocked.add(audio);
                this.playbackListeners();
                this.update({ error: PLAYBACK });
            });
    }

    // A listener should not need to grant mic access to unlock playback.
    private resumePlayback = () => {
        this.levels.resume(true);
        for (const [id, audio] of this.audio) {
            if (audio.muted) continue;
            if (this.blocked.has(audio) || audio.paused) this.play(id, audio);
        }
    };

    private playbackListeners() {
        for (const event of ["pointerdown", "keydown", "touchend"]) {
            if (!this.closed && this.blocked.size)
                window.addEventListener(event, this.resumePlayback, true);
            else window.removeEventListener(event, this.resumePlayback, true);
        }
        if (!this.blocked.size && this.error === PLAYBACK)
            this.update({ error: "" });
    }

    private stopChecking() {
        clearInterval(this.reconnect);
        this.reconnect = undefined;
    }

    private async check(reenabled = false) {
        if (
            this.checking ||
            this.closed ||
            this.state !== "live" ||
            !this.voice
        )
            return;
        this.checking = true;
        try {
            const result = await this.voice.checkMicrophone(reenabled);
            if (this.closed || this.state !== "live") return;
            if (result === "failed") this.update({ error: FAILED });
            else if (result === "retrying") this.update({ error: RETRYING });
            else if (this.error === RETRYING || this.error === FAILED)
                this.update({ error: "" });
        } finally {
            this.checking = false;
        }
    }

    private lostInput = () => {
        if (
            this.closed ||
            this.microphone?.getAudioTracks()[0]?.readyState !== "ended"
        )
            return;
        this.stopChecking();
        this.levels.set(this.room.sessionId, null);
        this.update({ state: "muted", error: DEVICE });
    };

    /** Microphone on, or muted when it is on. */
    toggle = async () => {
        if (this.closed || this.state === "connecting") return;
        this.resumePlayback();
        if (
            this.state === "live" &&
            this.microphone?.getAudioTracks()[0]?.readyState === "live"
        ) {
            this.stopChecking();
            this.microphone
                ?.getTracks()
                .forEach((track) => (track.enabled = false));
            this.update({
                state: "muted",
                error: this.blocked.size ? PLAYBACK : "",
            });
            return;
        }
        this.update({ state: "connecting", error: "" });
        try {
            if (!navigator.mediaDevices?.getUserMedia)
                throw new Error(
                    "Voice needs a browser with microphone access."
                );
            await this.listen();
            if (this.closed || !this.voice) return;
            const reenabled = !!this.microphone;
            const previous = this.microphone?.getAudioTracks()[0];
            if (
                !previous ||
                previous.readyState === "ended" ||
                previous.muted
            ) {
                const stream = await navigator.mediaDevices.getUserMedia({
                    audio: {
                        echoCancellation: true,
                        noiseSuppression: true,
                        channelCount: 1,
                    },
                    video: false,
                });
                if (this.closed) {
                    stream.getTracks().forEach((track) => track.stop());
                    return;
                }
                const track = stream.getAudioTracks()[0];
                if (!track || track.readyState === "ended") {
                    stream.getTracks().forEach((t) => t.stop());
                    throw new Error("No live input");
                }
                if (this.microphone) {
                    // Preserve the negotiated sender and the remote audio element.
                    await this.voice.replaceLocalTrack(this.microphone, track);
                    if (this.closed) return;
                } else {
                    this.microphone = stream;
                    this.voice.publish(stream, "mic");
                }
                track.addEventListener("ended", this.lostInput, { once: true });
                this.levels.set(this.room.sessionId, this.microphone);
            }
            this.enableInput(reenabled);
        } catch (error) {
            if (this.closed) return;
            this.update({
                state: this.voice ? "muted" : "off",
                error:
                    error?.name === "NotAllowedError"
                        ? "Microphone access was declined. You can still listen."
                        : "Couldn’t start your microphone. Tap to try again.",
            });
        }
    };

    private enableInput(reenabled: boolean) {
        this.microphone
            .getAudioTracks()
            .forEach((track) => (track.enabled = true));
        this.levels.resume();
        this.update({
            state: "live",
            error: this.blocked.size ? PLAYBACK : "",
        });
        this.stopChecking();
        void this.check(reenabled);
        this.reconnect = setInterval(() => void this.check(), 1000);
    }

    /** Keep only a disabled copy of a live input while the socket rejoins. */
    holdInput() {
        const input = this.microphone?.getAudioTracks()[0];
        if (
            this.closed ||
            this.state !== "live" ||
            !input?.enabled ||
            input.muted ||
            input.readyState !== "live"
        )
            return null;
        try {
            const held = input.clone();
            held.enabled = false;
            return held;
        } catch {
            return null;
        }
    }

    /** Called after listen(), for the very same room. No new permission or device. */
    restoreInput(track: MediaStreamTrack) {
        if (
            this.closed ||
            !this.voice ||
            this.state !== "off" ||
            track.readyState !== "live" ||
            track.muted
        ) {
            track.stop();
            return;
        }
        try {
            this.microphone = new MediaStream([track]);
            this.voice.publish(this.microphone, "mic");
            track.addEventListener("ended", this.lostInput, { once: true });
            this.levels.set(this.room.sessionId, this.microphone);
            this.enableInput(false);
        } catch {
            track.stop();
            this.update({ state: "muted", error: DEVICE });
        }
    }

    /** Whose microphones are on, the visitor's own aside. */
    published() {
        return Array.from(this.audio.keys());
    }

    /** Stops (or resumes) sending this visitor's voice to one room member. */
    setGated(id: string, gated: boolean) {
        this.voice?.setMicGated(id, gated);
    }

    /** The room is gone, or the page is leaving it. */
    close() {
        this.closed = true;
        this.stopChecking();
        this.blocked.clear();
        this.playbackListeners();
        this.microphone?.getTracks().forEach((track) => track.stop());
        this.microphone = null;
        Array.from(this.audio.keys()).forEach((id) => this.removeAudio(id));
        this.levels.dispose();
        this.voice?.leave();
        this.voice = null;
        this.signaling?.dispose();
        this.signaling = null;
    }
}
