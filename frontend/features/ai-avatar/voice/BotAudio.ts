/**
 * One voiced avatar's audio, on the visitor who runs the voices, built like
 * the original voice script: its own audio context, an input mix of the
 * mic, everyone in voice range and the other avatars, and an <audio>
 * element in the page that plays what it says.
 *
 *     mic ─► micGain ─────┐
 *     peer ─► its gain ───┼─► input ─► model ─► <audio> + bus
 *     other avatars ──────┘
 *
 * The gains also keep out whoever is beyond its hearing range: their
 * voice never reaches the model.
 */
import { keepAudioRunning } from "@utils/voiceChat/keepAudioRunning";

type Listener = (botId: string, stream: MediaStream) => void;

/**
 * The avatars' voices, shared between them: an avatar's voice never comes
 * back through the room to this tab, so without this they couldn't hear
 * each other. Subscribing replays the voices already there.
 */
export class AiBus {
    private outputs = new Map<string, MediaStream>();
    private subscribers = new Set<Listener>();

    publish(botId: string, stream: MediaStream) {
        this.outputs.set(botId, stream);
        this.subscribers.forEach((notify) => {
            try {
                notify(botId, stream);
            } catch (error) {
                console.error("[ai-voice] bus subscriber failed", error);
            }
        });
    }

    /** Returns an unsubscribe function. */
    subscribe(notify: Listener): () => void {
        this.subscribers.add(notify);
        this.outputs.forEach((stream, botId) => {
            try {
                notify(botId, stream);
            } catch (error) {
                console.error("[ai-voice] bus replay failed", error);
            }
        });
        return () => this.subscribers.delete(notify);
    }

    remove(botId: string) {
        this.outputs.delete(botId);
    }
}

export class BotAudio {
    private context: AudioContext;
    private stopResuming: () => void;
    private inputDestination: MediaStreamAudioDestinationNode;
    private micGain: GainNode;
    private connectedPeers = new Map<
        string,
        { track: MediaStreamTrack; gain: GainNode }
    >();
    private micMuted = false;
    // Out of range until setHearing says otherwise.
    private micInRange = false;
    private heardBots = new Map<string, GainNode>();
    private unsubscribeBus: () => void;
    private remoteAudio: HTMLAudioElement | null = null;
    /** What it says, once the model sends it. */
    output: MediaStream | null = null;

    constructor(
        private readonly botId: string,
        private readonly label: string,
        mic: MediaStream,
        private readonly bus: AiBus,
        ContextClass: typeof AudioContext = (globalThis as any).AudioContext ||
            (globalThis as any).webkitAudioContext,
        private readonly doc: Document = document
    ) {
        this.context = new ContextClass();
        if (this.context.state === "suspended")
            this.context.resume?.().catch?.(() => {});
        // Not started by a click: it may stay suspended until the next one.
        this.stopResuming = keepAudioRunning(this.context);

        this.inputDestination = this.context.createMediaStreamDestination();
        this.micGain = this.context.createGain();
        this.micGain.gain.value = 0;
        this.context.createMediaStreamSource(mic).connect(this.micGain);
        this.micGain.connect(this.inputDestination);

        // Every other avatar, including those that started earlier.
        this.unsubscribeBus = bus.subscribe((id, stream) =>
            this.hearOtherAi(id, stream)
        );
    }

    /** The stream the model hears. */
    get input(): MediaStream {
        return this.inputDestination.stream;
    }

    setMicMuted(muted: boolean) {
        this.micMuted = muted;
        this.micGain.gain.value = muted || !this.micInRange ? 0 : 1;
    }

    /**
     * Who is close enough to be heard: this visitor (`mic`), the others in
     * voice range and the other avatars, by id. Anyone not listed is out
     * of range.
     */
    setHearing(
        mic: boolean,
        peers: Record<string, boolean>,
        bots: Record<string, boolean> = {}
    ) {
        this.micInRange = mic;
        this.setMicMuted(this.micMuted);
        this.connectedPeers.forEach(({ gain }, id) => {
            gain.gain.value = peers[id] ? 1 : 0;
        });
        this.heardBots.forEach((gain, id) => {
            gain.gain.value = bots[id] ? 1 : 0;
        });
    }

    private hearOtherAi(botId: string, stream: MediaStream) {
        // Never its own voice: a feedback loop.
        if (botId === this.botId || this.heardBots.has(botId)) return;
        try {
            // Out of range until setHearing says otherwise.
            const gain = this.context.createGain();
            gain.gain.value = 0;
            this.context.createMediaStreamSource(stream).connect(gain);
            gain.connect(this.inputDestination);
            this.heardBots.set(botId, gain);
        } catch (error) {
            console.error("[ai-voice] could not hear", botId, error);
        }
    }

    /** Everyone in voice range, by id; each is added once. */
    connectRemoteAudio(
        streams: Record<string, MediaStream | null | undefined>
    ) {
        Object.entries(streams || {}).forEach(([id, stream]) => {
            const track = stream
                ?.getAudioTracks?.()
                .find((t) => t.readyState === "live");
            const known = this.connectedPeers.get(id);
            if (!track || known?.track === track) return;
            known?.gain.disconnect();
            // Out of range until setHearing says otherwise.
            const gain = this.context.createGain();
            gain.gain.value = 0;
            this.context
                .createMediaStreamSource(new MediaStream([track]))
                .connect(gain);
            gain.connect(this.inputDestination);
            this.connectedPeers.set(id, { track, gain });
        });
    }

    get peerCount() {
        return this.connectedPeers.size;
    }

    /** The model's voice: played in this tab and offered to the others. */
    playOutput(stream: MediaStream) {
        if (!this.remoteAudio) {
            const audio = this.doc.createElement("audio");
            audio.autoplay = true;
            audio.controls = false;
            audio.style.display = "none";
            this.doc.body.appendChild(audio);
            this.remoteAudio = audio;
        }
        this.remoteAudio.srcObject = stream;
        this.remoteAudio.play?.()?.catch?.((error: Error) => {
            console.warn(
                `[ai-voice] ${this.label}'s voice autoplay:`,
                error?.name ?? error
            );
        });
        this.output = stream;
        this.bus.publish(this.botId, stream);
    }

    dispose() {
        this.unsubscribeBus();
        this.bus.remove(this.botId);
        if (this.remoteAudio) {
            try {
                this.remoteAudio.pause();
                this.remoteAudio.srcObject = null;
                this.remoteAudio.remove();
            } catch {}
            this.remoteAudio = null;
        }
        this.connectedPeers.clear();
        this.heardBots.clear();
        this.output = null;
        this.stopResuming();
        this.context.close?.().catch?.(() => {});
    }
}
