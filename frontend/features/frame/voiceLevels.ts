import { decibelsToLevel } from "@utils/voiceChat/levels";

type Meter = {
    stream: MediaStream;
    track: MediaStreamTrack | undefined;
    source: MediaStreamAudioSourceNode;
    analyser: AnalyserNode;
    output?: GainNode;
    panner?: StereoPannerNode;
};

/**
 * How loud each voice stream is, on the 0..1 scale spaces use (0.5 is
 * -50 dB; see utils/voiceChat/levels.ts). Analysis by default. The room
 * may route a remote stream through the unlocked context if play() fails.
 */
export class VoiceLevels {
    private context: AudioContext | null = null;
    private meters = new Map<string, Meter>();
    private samples: Float32Array | null = null;

    /** Measure `stream` as `id`; null stops measuring that id. */
    set(id: string, stream: MediaStream | null) {
        const current = this.meters.get(id);
        const track = stream?.getAudioTracks?.()[0];
        if (current && current.stream === stream && current.track === track)
            return;
        if (current) {
            try {
                current.source.disconnect();
                current.output?.disconnect();
                current.panner?.disconnect();
            } catch {}
            this.meters.delete(id);
        }
        if (!stream || !track) return;
        try {
            this.prepare();
            if (!this.context) return;
            const analyser = this.context.createAnalyser();
            analyser.fftSize = 1024;
            const source = this.context.createMediaStreamSource(stream);
            source.connect(analyser);
            this.meters.set(id, { stream, track, source, analyser });
        } catch (error) {
            console.warn("[game voice] cannot measure a voice:", error);
        }
    }

    private prepare() {
        if (this.context) return;
        try {
            const Context: typeof AudioContext =
                globalThis.AudioContext ||
                (globalThis as any).webkitAudioContext;
            if (!Context) return;
            this.context ||= new Context();
        } catch {
            // Metering is optional.
        }
    }

    /** Only for incoming audio elements the browser refused to start. */
    playRemote(id: string, volume: number) {
        const meter = this.meters.get(id);
        if (!meter || this.context?.state !== "running") return false;
        if (!meter.output) {
            const output = this.context.createGain();
            output.gain.value = volume;
            meter.source.connect(output);
            output.connect(this.context.destination);
            meter.output = output;
        }
        return true;
    }

    /**
     * Plays a remote voice through the audio graph at `volume`, `pan` left
     * (-1) to right (1). False when it can't (no running context): the
     * caller keeps the audio element.
     */
    spatial(id: string, volume: number, pan: number) {
        const meter = this.meters.get(id);
        const context = this.context;
        if (
            !meter ||
            !context ||
            context.state !== "running" ||
            typeof context.createStereoPanner !== "function"
        )
            return false;
        try {
            if (!meter.output) {
                meter.output = context.createGain();
                meter.source.connect(meter.output);
            }
            if (!meter.panner) {
                meter.panner = context.createStereoPanner();
                meter.output.disconnect();
                meter.output.connect(meter.panner);
                meter.panner.connect(context.destination);
            }
            // A short glide, so a voice fades in or out instead of jumping.
            const at = context.currentTime;
            meter.output.gain.setTargetAtTime(volume, at, 0.1);
            meter.panner.pan.setTargetAtTime(pan, at, 0.1);
            return true;
        } catch {
            return false;
        }
    }

    remoteVolume(id: string, volume: number) {
        const output = this.meters.get(id)?.output;
        if (!output) return false;
        output.gain.value = volume;
        return true;
    }

    /** A browser may hold the context until the visitor's first gesture. */
    resume(gesture = false) {
        if (gesture) this.prepare();
        if (this.context?.state === "suspended")
            void this.context.resume().catch(() => {});
    }

    private resumedAt = 0;

    levels(): Array<[string, number]> {
        const levels: Array<[string, number]> = [];
        // A listener who never touched the microphone: the context starts
        // once the browser has seen any gesture, in the game included.
        if (this.meters.size && Date.now() - this.resumedAt > 1000) {
            this.resumedAt = Date.now();
            this.resume();
        }
        this.meters.forEach((meter, id) => {
            // A muted microphone is silent whatever the room picks up.
            if (!meter.track?.enabled) return void levels.push([id, 0]);
            const size = meter.analyser.fftSize;
            if (this.samples?.length !== size)
                this.samples = new Float32Array(size);
            meter.analyser.getFloatTimeDomainData(this.samples as any);
            let sum = 0;
            for (let i = 0; i < size; i++)
                sum += this.samples[i] * this.samples[i];
            levels.push([
                id,
                decibelsToLevel(10 * Math.log10(sum / size)) || 0,
            ]);
        });
        return levels;
    }

    dispose() {
        this.meters.forEach((meter) => {
            try {
                meter.source.disconnect();
                meter.output?.disconnect();
                meter.panner?.disconnect();
            } catch {}
        });
        this.meters.clear();
        void this.context?.close().catch(() => {});
        this.context = null;
    }
}
