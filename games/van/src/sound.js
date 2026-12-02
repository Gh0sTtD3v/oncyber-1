// Every sound in Exchange is synthesised here: the hall's air and hum,
// which play from the start, and short notes for pressing a screen and
// stepping up to one. All of it goes into the
// runtime's one output (docs/games/sound.md): the page owns volume and mute.

/** `audio` is the session's sound output (`context.audio`); it may have no Web Audio. */
export function createSound(audio) {
    const ctx = audio?.context ?? null;
    const out = audio?.output ?? null;
    if (!ctx || !out) {
        const none = () => {};
        return { click: none, focus: none, dispose: none };
    }
    const effects = ctx.createGain();
    effects.gain.value = 0.5;
    effects.connect(out);
    const bed = ctx.createGain();
    bed.gain.value = 0.1;
    bed.connect(out);

    // The bed: a large room's air (filtered noise, slowly breathing, like
    // ventilation), a low mains hum with its harmonic, and nothing else.
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    let seed = 1234567;
    for (let i = 0; i < data.length; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        data[i] = (seed / 4294967296) * 2 - 1;
    }
    const air = ctx.createBufferSource();
    air.buffer = noise;
    air.loop = true;
    const airFilter = ctx.createBiquadFilter();
    airFilter.type = "lowpass";
    airFilter.frequency.value = 520;
    const breathe = ctx.createOscillator();
    breathe.frequency.value = 0.07;
    const breatheDepth = ctx.createGain();
    breatheDepth.gain.value = 120;
    breathe.connect(breatheDepth).connect(airFilter.frequency);
    air.connect(airFilter).connect(bed);
    const hum = ctx.createOscillator();
    hum.type = "sine";
    hum.frequency.value = 50;
    const humGain = ctx.createGain();
    humGain.gain.value = 0.35;
    hum.connect(humGain).connect(bed);
    const harmonic = ctx.createOscillator();
    harmonic.type = "sine";
    harmonic.frequency.value = 100;
    const harmonicGain = ctx.createGain();
    harmonicGain.gain.value = 0.12;
    harmonic.connect(harmonicGain).connect(bed);
    const sources = [air, breathe, hum, harmonic];
    sources.forEach((s) => s.start());

    /** One struck note: a sine with a soft overtone and a quick decay. */
    function note(
        frequency,
        { at = 0, length = 0.5, level = 0.5, type = "sine" } = {}
    ) {
        if (!audio.audible) return;
        const start = ctx.currentTime + at;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(level, start + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
        gain.connect(effects);
        for (const [ratio, share] of [
            [1, 1],
            [2.76, 0.28],
        ]) {
            const osc = ctx.createOscillator();
            osc.type = type;
            osc.frequency.value = frequency * ratio;
            const part = ctx.createGain();
            part.gain.value = share;
            osc.connect(part).connect(gain);
            osc.start(start);
            osc.stop(start + length + 0.05);
        }
    }

    return {
        /** A press on a screen: a short, dry tick. */
        click: () =>
            note(1760, { length: 0.06, level: 0.12, type: "triangle" }),
        /** Stepping up to look at a screen. */
        focus: () => note(660, { length: 0.25, level: 0.14 }),
        dispose() {
            sources.forEach((s) => {
                try {
                    s.stop();
                } catch {
                    /* already stopped */
                }
            });
            effects.disconnect();
            bed.disconnect();
        },
    };
}
