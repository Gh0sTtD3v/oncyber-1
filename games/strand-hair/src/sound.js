// Every sound in Strand Hair is synthesised here: a soft room tone that
// plays from the start, a brush of noise when the hair is grown in a new
// cut, and a small chime when its colour changes. All of it goes into the
// runtime's one output (docs/games/sound.md): the page owns volume and mute.

/** `audio` is the session's sound output (`context.audio`); it may have no Web Audio. */
export function createSound(audio) {
    const ctx = audio?.context ?? null;
    const out = audio?.output ?? null;
    if (!ctx || !out) {
        const none = () => {};
        return {
            start: none,
            cut: none,
            colour: none,
            pause: none,
            dispose: none,
        };
    }
    const bed = ctx.createGain();
    bed.gain.value = 0;
    bed.connect(out);
    const effects = ctx.createGain();
    effects.gain.value = 0.4;
    effects.connect(out);

    // Noise, for the room and the brush.
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    let seed = 7654321;
    for (let i = 0; i < data.length; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        data[i] = (seed / 4294967296) * 2 - 1;
    }

    // The room: two quiet detuned tones under filtered air.
    const sources = [];
    const air = ctx.createBufferSource();
    air.buffer = noise;
    air.loop = true;
    const airFilter = ctx.createBiquadFilter();
    airFilter.type = "lowpass";
    airFilter.frequency.value = 600;
    const airGain = ctx.createGain();
    airGain.gain.value = 0.25;
    air.connect(airFilter).connect(airGain).connect(bed);
    sources.push(air);
    for (const [frequency, level] of [
        [110, 0.18],
        [164.8, 0.1],
    ]) {
        const tone = ctx.createOscillator();
        tone.frequency.value = frequency;
        tone.detune.value = Math.random() * 6 - 3;
        const gain = ctx.createGain();
        gain.gain.value = level;
        tone.connect(gain).connect(bed);
        sources.push(tone);
    }
    let started = false;

    function start() {
        if (started) return;
        started = true;
        for (const s of sources) s.start();
        bed.gain.setTargetAtTime(0.12, ctx.currentTime, 1.2);
    }

    function cut() {
        const brush = ctx.createBufferSource();
        brush.buffer = noise;
        const filter = ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.Q.value = 0.8;
        const t = ctx.currentTime;
        filter.frequency.setValueAtTime(1800, t);
        filter.frequency.exponentialRampToValueAtTime(5200, t + 0.35);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0, t);
        gain.gain.linearRampToValueAtTime(0.5, t + 0.05);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
        brush.connect(filter).connect(gain).connect(effects);
        brush.start(t, Math.random(), 0.45);
    }

    function colour() {
        const t = ctx.currentTime;
        for (const [frequency, delay] of [
            [880, 0],
            [1318.5, 0.07],
        ]) {
            const tone = ctx.createOscillator();
            tone.type = "sine";
            tone.frequency.value = frequency;
            const gain = ctx.createGain();
            gain.gain.setValueAtTime(0, t + delay);
            gain.gain.linearRampToValueAtTime(0.25, t + delay + 0.01);
            gain.gain.exponentialRampToValueAtTime(0.001, t + delay + 0.5);
            tone.connect(gain).connect(effects);
            tone.start(t + delay);
            tone.stop(t + delay + 0.55);
        }
    }

    function pause(paused) {
        if (!started) return;
        bed.gain.setTargetAtTime(paused ? 0 : 0.12, ctx.currentTime, 0.2);
    }

    function dispose() {
        for (const s of sources)
            try {
                s.stop();
            } catch {
                /* never started */
            }
        bed.disconnect();
        effects.disconnect();
    }

    return { start, cut, colour, pause, dispose };
}
