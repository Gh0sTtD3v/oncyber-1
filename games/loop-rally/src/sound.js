// Every sound in Loop Rally is synthesised here, into the runtime's one
// output (docs/games/sound.md): the page owns volume and mute.
//   - the engine: two detuned saws and a square through a low-pass, its
//     pitch climbing through gears with speed, rougher when boosting
//   - tyres: filtered noise while drifting
//   - wind: noise that rises with speed and in the air
//   - one-shots: countdown beeps, go, boost whoosh, wall thump, landing,
//     lap chime, the finish fanfare.

/** `audio` is the session's sound output (`context.audio`); it may have no Web Audio. */
export function createSound(audio) {
    const ctx = audio?.context ?? null;
    const out = audio?.output ?? null;
    const none = () => {};
    if (!ctx || !out)
        return {
            engine: none,
            beep: none,
            go: none,
            boost: none,
            wall: none,
            land: none,
            lap: none,
            finish: none,
            start: none,
            stop: none,
            dispose: none,
        };
    const master = ctx.createGain();
    master.gain.value = 0.55;
    master.connect(out);

    // White noise, shared.
    const noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let seed = 987654321;
    for (let i = 0; i < data.length; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        data[i] = (seed / 4294967296) * 2 - 1;
    }
    const noise = () => {
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer;
        src.loop = true;
        return src;
    };

    // The engine.
    const engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = "lowpass";
    engineFilter.frequency.value = 600;
    engineFilter.Q.value = 4;
    engineFilter.connect(engineGain).connect(master);
    const oscs = [
        ["sawtooth", 1, 0.35],
        ["sawtooth", 1.007, 0.35],
        ["square", 0.5, 0.25],
    ].map(([type, ratio, level]) => {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.value = 60;
        const g = ctx.createGain();
        g.gain.value = level;
        o.connect(g).connect(engineFilter);
        return { o, ratio };
    });

    // Tyres and wind.
    const tyreGain = ctx.createGain();
    tyreGain.gain.value = 0;
    const tyreFilter = ctx.createBiquadFilter();
    tyreFilter.type = "bandpass";
    tyreFilter.frequency.value = 1800;
    tyreFilter.Q.value = 2;
    const tyreSrc = noise();
    tyreSrc.connect(tyreFilter).connect(tyreGain).connect(master);
    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = "lowpass";
    windFilter.frequency.value = 500;
    const windSrc = noise();
    windSrc.connect(windFilter).connect(windGain).connect(master);

    let started = false;
    function start() {
        if (started) return;
        started = true;
        for (const { o } of oscs) o.start();
        tyreSrc.start();
        windSrc.start();
    }

    const GEARS = [0, 14, 26, 38, 50, 62, 80];
    /** Each frame: speed (m/s), throttle 0..1, drifting, boosting, airborne. */
    function engine({
        speed = 0,
        throttle = 0,
        drifting = false,
        boosting = false,
        air = false,
        on = true,
    }) {
        if (!started) return;
        const t = ctx.currentTime;
        const v = Math.abs(speed);
        let gear = 0;
        while (gear < GEARS.length - 2 && v > GEARS[gear + 1]) gear++;
        const lo = GEARS[gear],
            hi = GEARS[gear + 1];
        const rev = Math.min(1, (v - lo) / (hi - lo));
        const base = 55 + gear * 6 + rev * 70 + (air ? 25 : 0);
        for (const { o, ratio } of oscs)
            o.frequency.setTargetAtTime(base * ratio, t, 0.04);
        engineFilter.frequency.setTargetAtTime(
            400 + throttle * 900 + (boosting ? 900 : 0) + rev * 400,
            t,
            0.05,
        );
        engineGain.gain.setTargetAtTime(
            on ? 0.16 + throttle * 0.1 : 0,
            t,
            0.08,
        );
        tyreGain.gain.setTargetAtTime(drifting && !air ? 0.12 : 0, t, 0.05);
        windGain.gain.setTargetAtTime(
            on ? Math.min(0.12, v / 600) + (air ? 0.05 : 0) : 0,
            t,
            0.1,
        );
        windFilter.frequency.setTargetAtTime(300 + v * 20, t, 0.1);
    }

    function tone(
        freq,
        {
            type = "square",
            length = 0.15,
            level = 0.2,
            slide = 0,
            delay = 0,
        } = {},
    ) {
        const t = ctx.currentTime + delay;
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.setValueAtTime(freq, t);
        if (slide)
            o.frequency.exponentialRampToValueAtTime(
                Math.max(20, freq + slide),
                t + length,
            );
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(level, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + length);
        o.connect(g).connect(master);
        o.start(t);
        o.stop(t + length + 0.05);
    }
    function burst({
        length = 0.3,
        level = 0.3,
        from = 400,
        to = 2400,
        type = "bandpass",
    } = {}) {
        const t = ctx.currentTime;
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer;
        const f = ctx.createBiquadFilter();
        f.type = type;
        f.frequency.setValueAtTime(from, t);
        f.frequency.exponentialRampToValueAtTime(to, t + length);
        const g = ctx.createGain();
        g.gain.setValueAtTime(level, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + length);
        src.connect(f).connect(g).connect(master);
        src.start(t, Math.random());
        src.stop(t + length + 0.05);
    }

    return {
        start,
        engine,
        stop() {
            engine({ on: false });
        },
        beep: () => tone(440, { length: 0.18, level: 0.18 }),
        go: () => tone(880, { length: 0.5, level: 0.22 }),
        boost: () => burst({ length: 0.6, level: 0.35, from: 300, to: 3000 }),
        wall: (strength = 0.5) => {
            burst({
                length: 0.15,
                level: 0.2 + strength * 0.3,
                from: 900,
                to: 200,
                type: "lowpass",
            });
            tone(90, { type: "sine", length: 0.12, level: 0.25 * strength });
        },
        land: (strength = 0.5) => {
            tone(70, {
                type: "sine",
                length: 0.2,
                level: 0.15 + strength * 0.3,
                slide: -30,
            });
            burst({
                length: 0.2,
                level: 0.15 * strength,
                from: 600,
                to: 150,
                type: "lowpass",
            });
        },
        lap: () => {
            tone(660, { length: 0.14, level: 0.15, type: "triangle" });
            tone(990, {
                length: 0.3,
                level: 0.15,
                type: "triangle",
                delay: 0.12,
            });
        },
        finish: (won) => {
            const notes = won ? [523, 659, 784, 1047] : [523, 587, 659];
            notes.forEach((f, i) =>
                tone(f, {
                    length: 0.35,
                    level: 0.16,
                    type: "triangle",
                    delay: i * 0.14,
                }),
            );
        },
        dispose() {
            try {
                for (const { o } of oscs) o.stop();
                tyreSrc.stop();
                windSrc.stop();
            } catch {
                /* never started */
            }
            master.disconnect();
        },
    };
}
