/**
 * The published mic with other audio mixed in: the AI avatars' voices, on
 * the visitor whose browser runs them, so everyone in the room hears them.
 *
 *     mic ──► gain (follows mute) ──┐
 *     extra streams ────────────────┼──► destination ──► published track
 *
 * Muting turns the mic's gain down instead of disabling the published track,
 * so the extra audio keeps playing to the room while the visitor is muted.
 */
import { keepAudioRunning } from "./keepAudioRunning";
export class MicMix {
    private context: AudioContext;
    private stopResuming: () => void;
    private destination: MediaStreamAudioDestinationNode;
    private gain: GainNode;
    private mic: MediaStream;
    private micSource: MediaStreamAudioSourceNode;
    private extras = new Map<MediaStream, MediaStreamAudioSourceNode>();
    private _micEnabled = true;

    constructor(
        mic: MediaStream,
        ContextClass: typeof AudioContext = (globalThis as any).AudioContext ||
            (globalThis as any).webkitAudioContext
    ) {
        this.context = new ContextClass();
        this.stopResuming = keepAudioRunning(this.context);
        this.destination = this.context.createMediaStreamDestination();
        this.gain = this.context.createGain();
        this.gain.connect(this.destination);
        this.mic = mic;
        this.micSource = this.context.createMediaStreamSource(mic);
        this.micSource.connect(this.gain);
    }

    /** The mixed track to publish. */
    get track(): MediaStreamTrack {
        return this.destination.stream.getAudioTracks()[0];
    }

    /** The microphone itself (not the mix). */
    get micTrack(): MediaStreamTrack | null {
        return this.mic.getAudioTracks()[0] ?? null;
    }

    get micEnabled() {
        return this._micEnabled;
    }

    setMicEnabled(enabled: boolean) {
        this._micEnabled = enabled;
        this.gain.gain.value = enabled ? 1 : 0;
    }

    /** Another microphone: the old one is stopped. */
    setMic(mic: MediaStream) {
        this.micSource.disconnect();
        this.mic.getTracks().forEach((t) => t.stop());
        this.mic = mic;
        this.micSource = this.context.createMediaStreamSource(mic);
        this.micSource.connect(this.gain);
    }

    /** Exactly these extra streams in the mix. */
    setExtras(streams: MediaStream[]) {
        const wanted = new Set(
            streams.filter((s) => s?.getAudioTracks?.().length > 0)
        );
        this.extras.forEach((source, stream) => {
            if (wanted.has(stream)) return;
            source.disconnect();
            this.extras.delete(stream);
        });
        wanted.forEach((stream) => {
            if (this.extras.has(stream)) return;
            const source = this.context.createMediaStreamSource(stream);
            source.connect(this.destination);
            this.extras.set(stream, source);
        });
    }

    get extraCount() {
        return this.extras.size;
    }

    /** Stops the mic and closes the mix; the extra streams are not stopped. */
    dispose() {
        this.extras.forEach((source) => source.disconnect());
        this.extras.clear();
        this.micSource.disconnect();
        this.mic.getTracks().forEach((t) => t.stop());
        this.stopResuming();
        this.context.close?.().catch?.(() => {});
    }
}
