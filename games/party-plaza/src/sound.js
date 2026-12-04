// Every sound in Party Plaza is synthesised here (no files): a light bed
// of a soft pad and the odd bird, and short party notes for jumping,
// landing, a round's countdown and start, being knocked out, scoring and
// winning. All of it goes into the runtime's one output (docs/games/sound.md):
// the page owns volume and mute.

export function createSound(audio) {
    const ctx = audio?.context ?? null;
    const out = audio?.output ?? null;
    const names = [
        "jump",
        "land",
        "tick",
        "go",
        "out",
        "score",
        "win",
        "lose",
        "join",
    ];
    if (!ctx || !out) {
        const none = () => {};
        return Object.fromEntries(
            [...names, "update", "dispose"].map((n) => [n, none])
        );
    }
    const effects = ctx.createGain();
    effects.gain.value = 0.45;
    effects.connect(out);
    const bed = ctx.createGain();
    bed.gain.value = 0.05;
    bed.connect(out);
    const pad = [261.6, 329.6, 392].map((f) => {
        const o = ctx.createOscillator();
        o.type = "sine";
        o.frequency.value = f / 2;
        o.connect(bed);
        o.start();
        return o;
    });

    function note(
        freq,
        { at = 0, length = 0.12, type = "triangle", gain = 0.4, slide = 0 } = {}
    ) {
        const t = ctx.currentTime + at;
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(freq, t);
        if (slide)
            o.frequency.exponentialRampToValueAtTime(
                Math.max(30, freq * slide),
                t + length
            );
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + length);
        o.connect(g).connect(effects);
        o.start(t);
        o.stop(t + length + 0.05);
    }
    let birdAt = 3;
    const C = [523.3, 587.3, 659.3, 784, 880, 1046.5];
    return {
        jump: () => note(420, { length: 0.14, slide: 1.8, gain: 0.18 }),
        land: () =>
            note(140, { length: 0.08, type: "sine", gain: 0.25, slide: 0.6 }),
        tick: () => note(880, { length: 0.08, type: "square", gain: 0.12 }),
        go: () =>
            [0, 2, 3].forEach((k, i) =>
                note(C[k] * 2, { at: i * 0.07, length: 0.18, gain: 0.25 })
            ),
        out: () =>
            note(300, {
                length: 0.35,
                type: "sawtooth",
                slide: 0.3,
                gain: 0.2,
            }),
        score: () => note(C[4] * 2, { length: 0.1, gain: 0.18 }),
        win: () =>
            [0, 2, 3, 5].forEach((k, i) =>
                note(C[k], { at: i * 0.11, length: 0.3, gain: 0.3 })
            ),
        lose: () =>
            [3, 1, 0].forEach((k, i) =>
                note(C[k] / 2, { at: i * 0.14, length: 0.3, gain: 0.2 })
            ),
        join: () => note(C[2], { length: 0.12, gain: 0.2 }),
        update(seconds) {
            birdAt -= seconds;
            if (birdAt <= 0) {
                birdAt = 4 + Math.random() * 7;
                const f = 2200 + Math.random() * 900;
                [0, 0.09, 0.18].forEach((at) =>
                    note(f, {
                        at,
                        length: 0.06,
                        type: "sine",
                        gain: 0.03,
                        slide: 1.2,
                    })
                );
            }
        },
        dispose() {
            for (const o of pad) o.stop();
            bed.disconnect();
            effects.disconnect();
        },
    };
}
