import { Client, type Room } from "colyseus.js";
import type { LobbyMessage } from "@features/lobby/LobbyConnection";
import { ARENA_HTTP_URL, ARENA_WS_URL } from "@utils/arena/constants";
import { ColyseusSignaling } from "@utils/voiceChat/ColyseusSignaling";
import type { WebRTCClient } from "@utils/voiceChat/WebRTCClient";

/**
 * One shared native `cyber` room for everyone in the world: presence and
 * poses, chat, and WebRTC voice signalling all ride the same connection, the
 * way they do in galleries. (The crowd lobby room can't host it: it clamps
 * players to ±200 m, and the town and its woods are wider than that.)
 */
export const WORLD_ROOM = "oncyber-cafe-terrace-v1";
// Voice carries across a square: full volume up close, silent past this.
const VOICE_FULL = 4;
const VOICE_RANGE = 45;
const MAX_MESSAGES = 60;

export type WorldIdentity = {
    userId: string;
    name: string;
    pfp: string;
    avatarUrl: string;
    token?: string;
};

/** Mirrors the game's pose message: active entity position, heading, mode*8+anim. */
export type WorldPose = {
    x: number;
    y: number;
    z: number;
    h: number;
    a: number;
};

export type WorldPeer = WorldPose & {
    id: string;
    name: string;
    pfp: string;
    vrm: string;
    /** True when the room reported a new pose since the previous sample. */
    fresh: boolean;
};

export type VoiceState = "off" | "connecting" | "live" | "muted";

/** The lobby chat's message: public, or a DM when `recipientId` is set. */
export type WorldMessage = LobbyMessage;

export type WorldRoomState = {
    status: "connecting" | "connected" | "error";
    players: number;
    /** This visit's id in the room, and the people one can write to. */
    sessionId: string;
    people: Array<{ id: string; name: string; avatar: string }>;
    messages: WorldMessage[];
    voiceState: VoiceState;
    voiceError: string;
};

const finite = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value) ? value : 0;
const decode = (value: unknown) => {
    if (typeof value !== "string") return "";
    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
};

export class WorldRoom {
    private room: Room | null = null;
    private closed = false;
    private pose: WorldPose = { x: 0, y: 0, z: 0, h: 0, a: 0 };
    private last = new Map<string, string>();
    private voice: WebRTCClient | null = null;
    private signaling: ColyseusSignaling | null = null;
    private microphone: MediaStream | null = null;
    private audio = new Map<string, HTMLAudioElement>();
    private distances = new Map<string, number>();
    state: WorldRoomState = {
        status: "connecting",
        players: 0,
        sessionId: "",
        people: [],
        messages: [],
        voiceState: "off",
        voiceError: "",
    };

    constructor(
        private identity: WorldIdentity,
        private onChange: (state: WorldRoomState) => void,
        private label: string = WORLD_ROOM
    ) {}

    private update(next: Partial<WorldRoomState>) {
        this.state = { ...this.state, ...next };
        if (!this.closed) this.onChange(this.state);
    }

    async connect() {
        try {
            const response = await fetch(`${ARENA_HTTP_URL}/join`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    label: this.label,
                    currentSpace: this.label,
                    userId: this.identity.userId,
                    username: encodeURIComponent(this.identity.name),
                    avatar: this.identity.pfp,
                    VRM: this.identity.avatarUrl,
                    token: this.identity.token || "",
                    position: {
                        x: String(this.pose.x),
                        y: String(this.pose.y),
                        z: String(this.pose.z),
                    },
                    rotationY: String(this.pose.h),
                }),
            });
            const result = await response.json();
            if (!result?.success)
                throw new Error(result?.message || "The room is unavailable.");
            const room = await new Client(ARENA_WS_URL).consumeSeatReservation(
                result.reservation
            );
            if (this.closed) {
                void Promise.resolve(room.leave(true)).catch(() => {});
                return;
            }
            this.room = room;
            room.onLeave(() => {
                if (this.room === room) this.update({ status: "error" });
            });
            room.onMessage("chat-channel", (message: any) =>
                this.receiveChat(
                    message?.data,
                    message?.from,
                    message?.server_ts
                )
            );
            // A DM: the room hands it to us alone.
            room.onMessage("chat-peer", (message: any) =>
                this.receiveChat(
                    message?.data,
                    message?.from,
                    message?.server_ts,
                    room.sessionId,
                    message?.profile
                )
            );
            // Messages this client has no use for; registered so they are not warnings.
            for (const type of ["attr-reply", "kick"])
                room.onMessage(type, () => {});
            this.sendPose();
            this.update({ status: "connected", sessionId: room.sessionId });
            void this.listen().catch((error) =>
                console.warn("[cafe-terrace] voice:", error)
            );
        } catch (error) {
            console.warn("[cafe-terrace] room:", error);
            this.update({ status: "error" });
        }
    }

    private sequence = 0;
    private receiveChat(
        data: any,
        from: string,
        sentAt: number,
        recipientId?: string,
        profile?: { username?: string; avatar?: string }
    ) {
        const room = this.room;
        if (!room || data?.type !== "MESSAGE" || typeof data.text !== "string")
            return;
        // Our own lines are shown as soon as they are sent.
        if (from === room.sessionId) return;
        const text = data.text.trim().slice(0, 500);
        const player = (room.state as any)?.players?.get?.(from) || profile;
        if (!text || !player) return;
        this.pushMessage({
            id: `${from}-${sentAt}-${this.sequence++}`,
            sessionId: from,
            name: decode(player.username) || "Visitor",
            avatar: typeof player.avatar === "string" ? player.avatar : "",
            text,
            sentAt: finite(sentAt) || Date.now(),
            recipientId,
        });
    }

    /** A line in the chat that did not come through the room (a townsperson's). */
    pushMessage(message: WorldMessage) {
        this.update({
            messages: [...this.state.messages, message].slice(-MAX_MESSAGES),
        });
    }

    /** Send to the room, or to one person in it as a DM. */
    sendChat = (value: string, recipientId?: string) => {
        const text = value.trim().slice(0, 500);
        if (!text || !this.room) return false;
        const data = {
            type: "MESSAGE",
            text,
            acc_date: new Date().toISOString(),
        };
        try {
            if (recipientId)
                this.room.send("chat-peer", { to: recipientId, data });
            else this.room.send("chat-channel", data);
        } catch {
            return false;
        }
        this.pushMessage({
            id: `me-${Date.now()}-${this.sequence++}`,
            sessionId: this.room.sessionId,
            name: this.identity.name,
            avatar: this.identity.pfp,
            text,
            sentAt: Date.now(),
            recipientId,
        });
        return true;
    };

    setPose(pose: WorldPose) {
        this.pose = pose;
        this.sendPose();
    }

    private sendPose() {
        const { x, y, z, h, a } = this.pose;
        try {
            this.room?.send("move", [x, y, z, h, a, true]);
        } catch {
            // Socket closing; the next room owns poses.
        }
    }

    /** Everyone else in the room, ready for the game's peer renderer. */
    samplePeers(): WorldPeer[] {
        const room = this.room;
        const players = (room?.state as any)?.players;
        if (!room || !players?.forEach) return [];
        const peers: WorldPeer[] = [];
        const seen = new Set<string>();
        players.forEach((player: any, id: string) => {
            if (id === room.sessionId || peers.length >= 32) return;
            const pose = {
                x: finite(player.positionX),
                y: finite(player.positionY),
                z: finite(player.positionZ),
                h: finite(player.rotation),
                a: Math.max(
                    0,
                    Math.min(31, Math.round(finite(player.animation)))
                ),
            };
            const key = `${pose.x},${pose.y},${pose.z},${pose.h},${pose.a}`;
            seen.add(id);
            const fresh = this.last.get(id) !== key;
            this.last.set(id, key);
            this.distances.set(
                id,
                Math.hypot(
                    pose.x - this.pose.x,
                    pose.y - this.pose.y,
                    pose.z - this.pose.z
                )
            );
            peers.push({
                id,
                ...pose,
                name: decode(player.username) || "Visitor",
                pfp: typeof player.avatar === "string" ? player.avatar : "",
                vrm: typeof player.VRM === "string" ? player.VRM : "",
                fresh,
            });
        });
        for (const id of Array.from(this.last.keys()))
            if (!seen.has(id)) {
                this.last.delete(id);
                this.distances.delete(id);
            }
        const people = peers.map((peer) => ({
            id: peer.id,
            name: peer.name,
            avatar: peer.pfp,
        }));
        if (
            peers.length + 1 !== this.state.players ||
            people.map((p) => p.id + p.name).join() !==
                this.state.people.map((p) => p.id + p.name).join()
        )
            this.update({ players: peers.length + 1, people });
        this.updateVolumes();
        return peers;
    }

    private updateVolumes() {
        this.audio.forEach((audio, id) => {
            const distance = this.distances.get(id) ?? Infinity;
            audio.volume = Math.max(
                0,
                Math.min(
                    1,
                    1 - (distance - VOICE_FULL) / (VOICE_RANGE - VOICE_FULL)
                )
            );
        });
    }

    private removeAudio(id: string) {
        const audio = this.audio.get(id);
        if (!audio) return;
        audio.pause();
        audio.srcObject = null;
        this.audio.delete(id);
    }

    /** Join the voice mesh without a microphone, so you hear people nearby. */
    private listening: Promise<void> | null = null;
    private listen = () => {
        if (!this.room) return Promise.resolve();
        this.listening ||= this.startListening(this.room).catch((error) => {
            this.listening = null;
            throw error;
        });
        return this.listening;
    };

    private startListening = async (room: Room) => {
        const { WebRTCClient } = await import("@utils/voiceChat/WebRTCClient");
        if (this.closed || this.room !== room) return;
        const voice = new WebRTCClient();
        this.voice = voice;
        voice.on("user-published", (user, stream, channel) => {
            if (this.closed || channel !== "mic") return;
            this.removeAudio(user.uid);
            const audio = new Audio();
            audio.autoplay = true;
            audio.srcObject = stream;
            this.audio.set(user.uid, audio);
            this.updateVolumes();
            void audio.play().catch(() => {
                this.update({
                    voiceError: "Tap the microphone to enable audio playback.",
                });
            });
        });
        voice.on("user-unpublished", (user) => this.removeAudio(user.uid));
        voice.on("user-left", (user) => this.removeAudio(user.uid));
        this.signaling = new ColyseusSignaling(room);
        await voice.init({
            transport: this.signaling,
            userId: room.sessionId,
            turnBaseUrl: ARENA_HTTP_URL,
        });
        voice.setRole("host");
    };

    /** Same WebRTC mesh and Colyseus signaling as native spaces. */
    toggleVoice = async () => {
        const room = this.room;
        if (!room) return;
        if (this.state.voiceState === "live") {
            this.microphone
                ?.getTracks()
                .forEach((track) => (track.enabled = false));
            this.update({ voiceState: "muted" });
            return;
        }
        this.update({ voiceState: "connecting", voiceError: "" });
        try {
            if (!navigator.mediaDevices?.getUserMedia)
                throw new Error(
                    "Voice needs a browser with microphone access."
                );
            await this.listen();
            if (this.closed || !this.voice) return;
            if (!this.microphone) {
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
                this.microphone = stream;
                this.voice.publish(stream, "mic");
            }
            this.microphone
                .getTracks()
                .forEach((track) => (track.enabled = true));
            this.audio.forEach((audio) => void audio.play().catch(() => {}));
            this.update({ voiceState: "live", voiceError: "" });
        } catch (error) {
            if (this.closed) return;
            this.update({
                voiceState: this.voice ? "muted" : "off",
                voiceError:
                    error?.name === "NotAllowedError"
                        ? "Microphone access was declined. You can still listen."
                        : "Couldn’t start your microphone. Tap to try again.",
            });
        }
    };

    async close() {
        this.closed = true;
        this.microphone?.getTracks().forEach((track) => track.stop());
        this.microphone = null;
        Array.from(this.audio.keys()).forEach((id) => this.removeAudio(id));
        this.voice?.leave();
        this.voice = null;
        this.signaling?.dispose();
        this.signaling = null;
        const room = this.room;
        this.room = null;
        if (room)
            await Promise.race([
                Promise.resolve(room.leave(true)).catch(() => {}),
                new Promise((resolve) => setTimeout(resolve, 2000)),
            ]);
    }
}
