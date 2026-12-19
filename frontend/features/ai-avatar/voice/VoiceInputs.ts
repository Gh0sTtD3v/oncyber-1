/**
 * What each voiced avatar hears, on the visitor who runs them: that
 * visitor's mic (silent while they are muted), everyone else in voice
 * range, and the other avatars, so characters can talk to each other.
 * Never its own voice: that would feed back.
 *
 *     mic ─► gain ─┬─► avatar A's input
 *     peers ───────┤
 *     B's voice ───┘   (and the same for B, with A's voice)
 */
export class VoiceInputs {
    private context: AudioContext;
    private micGain: GainNode;
    private mic: { stream: MediaStream; source: AudioNode } | null = null;
    private peers = new Map<
        string,
        { stream: MediaStream; source: AudioNode }
    >();
    private bots = new Map<
        string,
        {
            destination: MediaStreamAudioDestinationNode;
            voice: { stream: MediaStream; source: AudioNode } | null;
        }
    >();

    constructor(
        ContextClass: typeof AudioContext = (globalThis as any).AudioContext ||
            (globalThis as any).webkitAudioContext
    ) {
        this.context = new ContextClass();
        this.context.resume?.().catch?.(() => {});
        this.micGain = this.context.createGain();
    }

    /** The stream to send as this avatar's input. */
    inputFor(botId: string): MediaStream {
        let bot = this.bots.get(botId);
        if (!bot) {
            const destination = this.context.createMediaStreamDestination();
            this.micGain.connect(destination);
            this.peers.forEach(({ source }) => source.connect(destination));
            this.bots.forEach(({ voice }) =>
                voice?.source.connect(destination)
            );
            bot = { destination, voice: null };
            this.bots.set(botId, bot);
        }
        return bot.destination.stream;
    }

    setMic(stream: MediaStream | null) {
        if (this.mic?.stream === stream) return;
        this.mic?.source.disconnect();
        this.mic = null;
        if (!stream?.getAudioTracks().length) return;
        const source = this.context.createMediaStreamSource(stream);
        source.connect(this.micGain);
        this.mic = { stream, source };
    }

    setMicEnabled(enabled: boolean) {
        this.micGain.gain.value = enabled ? 1 : 0;
    }

    /** Exactly these remote visitors, by id. */
    setPeers(streams: Record<string, MediaStream | null | undefined>) {
        this.peers.forEach((peer, id) => {
            if (streams[id] === peer.stream) return;
            peer.source.disconnect();
            this.peers.delete(id);
        });
        Object.entries(streams).forEach(([id, stream]) => {
            if (this.peers.has(id) || !stream?.getAudioTracks?.().length)
                return;
            const source = this.context.createMediaStreamSource(stream);
            this.bots.forEach(({ destination }) => source.connect(destination));
            this.peers.set(id, { stream, source });
        });
    }

    get peerCount() {
        return this.peers.size;
    }

    /** An avatar's voice, heard by the other avatars. */
    setBotVoice(botId: string, stream: MediaStream | null) {
        const bot = this.bots.get(botId);
        if (!bot || bot.voice?.stream === stream) return;
        bot.voice?.source.disconnect();
        bot.voice = null;
        if (!stream?.getAudioTracks().length) return;
        const source = this.context.createMediaStreamSource(stream);
        this.bots.forEach((other, id) => {
            if (id !== botId) source.connect(other.destination);
        });
        bot.voice = { stream, source };
    }

    removeBot(botId: string) {
        const bot = this.bots.get(botId);
        if (!bot) return;
        bot.voice?.source.disconnect();
        this.bots.delete(botId);
        // Its input: nothing feeds it any more.
        this.micGain.disconnect(bot.destination);
        this.peers.forEach(({ source }) => {
            try {
                source.disconnect(bot.destination);
            } catch {}
        });
        this.bots.forEach(({ voice }) => {
            try {
                voice?.source.disconnect(bot.destination);
            } catch {}
        });
        bot.destination.stream.getTracks().forEach((t) => t.stop());
    }

    dispose() {
        Array.from(this.bots.keys()).forEach((id) => this.removeBot(id));
        this.peers.forEach(({ source }) => source.disconnect());
        this.peers.clear();
        this.mic?.source.disconnect();
        this.mic = null;
        this.context.close?.().catch?.(() => {});
    }
}
