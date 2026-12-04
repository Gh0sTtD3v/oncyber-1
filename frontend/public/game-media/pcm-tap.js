// The page's microphone tap for games (features/games/media): hands the
// page mono samples in blocks of 1024, which it passes to the game's frame.
class PcmTap extends AudioWorkletProcessor {
    constructor() {
        super();
        this.block = new Float32Array(1024);
        this.filled = 0;
    }
    process(inputs) {
        const channel = inputs[0] && inputs[0][0];
        if (!channel) return true;
        let read = 0;
        while (read < channel.length) {
            const take = Math.min(
                channel.length - read,
                this.block.length - this.filled
            );
            this.block.set(channel.subarray(read, read + take), this.filled);
            this.filled += take;
            read += take;
            if (this.filled === this.block.length) {
                this.port.postMessage(this.block, [this.block.buffer]);
                this.block = new Float32Array(1024);
                this.filled = 0;
            }
        }
        return true;
    }
}
registerProcessor("oncyber-pcm-tap", PcmTap);
