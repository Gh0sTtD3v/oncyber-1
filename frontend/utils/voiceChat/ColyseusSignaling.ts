import type { Room } from "colyseus.js";
import { readVoicePlan, type VoicePlan } from "./voicePlan";

export interface SignalPayload {
    kind: "offer" | "answer" | "candidate";
    offer?: { offer: RTCSessionDescriptionInit; map: Record<string, string> };
    answer?: RTCSessionDescriptionInit;
    /** An existing track can arrive in a recovery answer. */
    map?: Record<string, string>;
    candidate?: RTCIceCandidateInit;
}

export interface SignalingHandlers {
    onSignal: (from: string, payload: SignalPayload) => void;
    onPeerJoin: (sessionId: string) => void;
    onPeerLeave: (sessionId: string) => void;
}

export interface SignalingTransport {
    readonly selfId: string;
    start(handlers: SignalingHandlers): void;
    initialPeers(): string[];
    send(to: string, payload: SignalPayload): void;
    dispose(): void;
}

// WebRTC voice signaling carried over the existing Colyseus room connection
// (replaces the standalone PartyKit socket). It only relays — it never
// joins or leaves the room (the room is owned by the multiplayer layer).
//
// A room with the voice plan (multiplayer/src/voice/plan.ts) sends
// `voice-plan`: from the first one on, only the people it names are peers.
// A room without it keeps the old way, everyone a peer.
export class ColyseusSignaling implements SignalingTransport {
    private _unsubs: Array<() => void> = [];

    private _disposed = false;

    private _started = false;

    private _handlers: SignalingHandlers | null = null;

    /** Peers handed to the client so far. */
    private _known = new Set<string>();

    private _plan: VoicePlan | null = null;

    private _planListeners = new Set<(plan: VoicePlan) => void>();

    /**
     * `plan: false` keeps the old voice (everyone in the room offered to
     * everyone, the page gating its own microphone by distance) even on a
     * room that plans voice.
     */
    constructor(
        private room: Room,
        private options: { plan?: boolean } = {}
    ) {}

    get selfId() {
        return this.room.sessionId;
    }

    /** The room's latest plan, or null in a room without one. */
    get plan() {
        return this._plan;
    }

    /**
     * Called with each new plan, before its peers join or leave, so gates
     * are in place before a first offer. Returns how to stop.
     */
    onPlan(listener: (plan: VoicePlan) => void) {
        this._planListeners.add(listener);
        if (this._plan) listener(this._plan);
        return () => this._planListeners.delete(listener);
    }

    /** Microphone on or off, phone, sharing, measured upload (kbps). */
    setFlags(flags: {
        mic?: boolean;
        phone?: boolean;
        sharing?: boolean;
        upload?: number;
    }) {
        if (this._disposed) return;
        try {
            this.room.send("voice-flags", flags);
        } catch {}
    }

    private _join(id: string) {
        if (this._plan && !this._plan.peers.has(id)) return;
        this._known.add(id);
        this._handlers?.onPeerJoin(id);
    }

    private _receivePlan = (message: any) => {
        if (this._disposed) return;
        const plan = readVoicePlan(message);
        if (!plan) return;
        plan.peers.delete(this.selfId);
        this._plan = plan;
        this._planListeners.forEach((listener) => {
            try {
                listener(plan);
            } catch (error) {
                console.error("[ColyseusSignaling] plan listener", error);
            }
        });
        for (const id of Array.from(this._known))
            if (!plan.peers.has(id)) {
                this._known.delete(id);
                this._handlers?.onPeerLeave(id);
            }
        for (const id of Array.from(plan.peers.keys()))
            if (!this._known.has(id)) this._join(id);
    };

    start(handlers: SignalingHandlers) {
        if (this._disposed || this._started) return;
        this._started = true;
        this._handlers = handlers;
        // Register handlers BEFORE announcing readiness, so a recovery offer
        // bounced straight back can't arrive before its handler exists.
        this._unsubs.push(
            this.room.onMessage("rtc-signal", (msg: any) => {
                if (
                    this._disposed ||
                    typeof msg?.from !== "string" ||
                    !msg.from ||
                    msg.from === this.selfId ||
                    !["offer", "answer", "candidate"].includes(msg.payload?.kind) ||
                    (this._plan && !this._plan.peers.has(msg.from))
                ) {
                    return;
                }
                handlers.onSignal(msg.from, msg.payload);
            }),
            this.room.onMessage("rtc-join", (msg: any) => {
                if (
                    this._disposed ||
                    typeof msg?.sessionId !== "string" ||
                    !msg.sessionId ||
                    msg.sessionId === this.selfId
                ) return;
                this._join(msg.sessionId);
            }),
            this.room.onMessage("rtc-leave", (msg: any) => {
                if (
                    this._disposed ||
                    typeof msg?.sessionId !== "string" ||
                    !msg.sessionId ||
                    msg.sessionId === this.selfId
                ) return;
                this._known.delete(msg.sessionId);
                handlers.onPeerLeave(msg.sessionId);
            }),
            this.room.onMessage("voice-plan", this._receivePlan)
        );

        // If we joined before the first full state landed, replay the roster
        // once it arrives so we still connect to peers already present.
        if (this.initialPeers().length === 0) {
            this.room.onStateChange.once(() => {
                if (this._disposed || this._plan) return;
                this.initialPeers().forEach((id) => this._join(id));
            });
        }

        try {
            // `plan: 1` asks for the voice plan; older rooms ignore it.
            if (this.options.plan === false) this.room.send("rtc-ready");
            else this.room.send("rtc-ready", { plan: 1 });
        } catch (err) {
            console.error("[ColyseusSignaling] rtc-ready failed", err);
        }
    }

    initialPeers(): string[] {
        if (this._disposed) return [];
        if (this._plan) {
            const ids = Array.from(this._plan.peers.keys());
            ids.forEach((id) => this._known.add(id));
            return ids;
        }
        const players = (this.room.state as any)?.players;
        if (!players?.keys) return [];

        const ids: string[] = [];
        for (const sessionId of Array.from(players.keys()) as string[]) {
            if (sessionId !== this.selfId) ids.push(sessionId);
        }
        ids.forEach((id) => this._known.add(id));
        return ids;
    }

    send(to: string, payload: SignalPayload) {
        if (this._disposed || !this._started || !to || to === this.selfId) return;
        if (this._plan && !this._plan.peers.has(to)) return;
        try {
            this.room.send("rtc-signal", { to, payload });
        } catch (err) {
            console.error("[ColyseusSignaling] send failed", err);
        }
    }

    dispose() {
        if (this._disposed) return;
        this._disposed = true;
        this._unsubs.forEach((unsub) => {
            try {
                unsub();
            } catch (err) {
                // room may already be cleaned up
            }
        });
        this._unsubs = [];
        this._planListeners.clear();
        this._known.clear();
        this._handlers = null;
    }
}
