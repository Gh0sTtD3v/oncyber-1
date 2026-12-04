// Every sound in Crane Valley is synthesised here, into the runtime's one
// output (docs/games/sound.md): the page owns volume and mute.
//   - the engine: a low saw pulsed at the propeller's blade rate (the
//     "brrr" of a small radial engine), brighter and higher on boost
//   - wind: noise through a band-pass that opens with speed, gustier near
//     the ground
//   - a catch: a small bell, one step higher for each crane in the string
//   - the finish: the bells rolled up the scale
//   - the score: an original, generative piece in the yo scale (D E G A B):
//     plucked-string notes over a slow two-note pad, phrases of four bars,
//     sparser while idle at the jetty, fuller in flight.

const YO = [0, 2, 5, 7, 9]; // D E G A B, as semitones above D
const D3 = 146.83;

const hz = (degree, octave = 0) => {
    const n = YO.length;
    const o = Math.floor(degree / n);
    const step = YO[((degree % n) + n) % n];
    return D3 * 2 ** (octave + o + step / 12);
};

/** `audio` is the session's sound output (`context.audio`); it may have no Web Audio. */
export function createSound(audio) {
    const ctx = audio?.context ?? null;
    const out = audio?.output ?? null;
    const none = () => {};
    if (!ctx || !out)
        return {
            start: none,
            engine: none,
            chime: none,
            finish: none,
            dispose: none,
        };

    const nodes = [];
    const keep = (n) => (nodes.push(n), n);
    const master = keep(ctx.createGain());
    master.gain.value = 0.6;
    master.connect(out);

    // A soft room for the bells and the music: a feedback delay, filtered.
    const room = keep(ctx.createGain());
    room.gain.value = 0.32;
    const echo = keep(ctx.createDelay(1.5));
    echo.delayTime.value = 0.41;
    const echoBack = keep(ctx.createGain());
    echoBack.gain.value = 0.38;
    const echoTone = keep(ctx.createBiquadFilter());
    echoTone.type = "lowpass";
    echoTone.frequency.value = 2400;
    room.connect(echo).connect(echoTone).connect(echoBack).connect(echo);
    echoTone.connect(master);

    // White noise, shared and seeded.
    const noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let seed = 20261204;
    for (let i = 0; i < data.length; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        data[i] = (seed / 4294967296) * 2 - 1;
    }
    let rngState = 7;
    const rand = () => {
        rngState = (rngState * 1664525 + 1013904223) >>> 0;
        return rngState / 4294967296;
    };

    // --- the engine.
    const engineOut = keep(ctx.createGain());
    engineOut.gain.value = 0;
    const engineTone = keep(ctx.createBiquadFilter());
    engineTone.type = "lowpass";
    engineTone.frequency.value = 520;
    engineTone.Q.value = 2;
    const pulse = keep(ctx.createGain()); // amplitude, pulsed by the blades
    pulse.gain.value = 0.6;
    engineTone.connect(pulse).connect(engineOut).connect(master);
    const body = keep(ctx.createOscillator());
    body.type = "sawtooth";
    body.frequency.value = 62;
    const body2 = keep(ctx.createOscillator());
    body2.type = "square";
    body2.frequency.value = 31;
    const body2Gain = keep(ctx.createGain());
    body2Gain.gain.value = 0.3;
    body.connect(engineTone);
    body2.connect(body2Gain).connect(engineTone);
    const blades = keep(ctx.createOscillator());
    blades.type = "sine";
    blades.frequency.value = 24;
    const bladeDepth = keep(ctx.createGain());
    bladeDepth.gain.value = 0.4;
    blades.connect(bladeDepth).connect(pulse.gain);

    // --- the wind.
    const wind = keep(ctx.createBufferSource());
    wind.buffer = noiseBuffer;
    wind.loop = true;
    const windTone = keep(ctx.createBiquadFilter());
    windTone.type = "bandpass";
    windTone.frequency.value = 500;
    windTone.Q.value = 0.7;
    const windOut = keep(ctx.createGain());
    windOut.gain.value = 0;
    wind.connect(windTone).connect(windOut).connect(master);

    // --- the music bus.
    const music = keep(ctx.createGain());
    music.gain.value = 0;
    music.connect(master);
    music.connect(room);

    let started = false;
    function start() {
        if (started) return;
        started = true;
        const t = ctx.currentTime + 0.02;
        for (const o of [body, body2, blades, wind]) o.start(t);
        music.gain.setTargetAtTime(0.5, t, 1.5);
    }

    // A plucked string: a bright attack falling to a soft sine.
    function pluck(f, at, level = 0.18, length = 2.2, to = music) {
        const o = ctx.createOscillator();
        o.type = "triangle";
        o.frequency.setValueAtTime(f * 1.006, at);
        o.frequency.exponentialRampToValueAtTime(f, at + 0.08);
        const o2 = ctx.createOscillator();
        o2.type = "sine";
        o2.frequency.value = f * 2;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, at);
        g.gain.linearRampToValueAtTime(level, at + 0.006);
        g.gain.exponentialRampToValueAtTime(level * 0.25, at + 0.25);
        g.gain.exponentialRampToValueAtTime(0.0001, at + length);
        const g2 = ctx.createGain();
        g2.gain.setValueAtTime(level * 0.4, at);
        g2.gain.exponentialRampToValueAtTime(0.0001, at + 0.4);
        const tone = ctx.createBiquadFilter();
        tone.type = "lowpass";
        tone.frequency.setValueAtTime(f * 8, at);
        tone.frequency.exponentialRampToValueAtTime(f * 2, at + 0.6);
        o.connect(tone).connect(g).connect(to);
        o2.connect(g2).connect(to);
        o.start(at);
        o2.start(at);
        o.stop(at + length + 0.05);
        o2.stop(at + 0.45);
    }

    // A bell: two inharmonic partials.
    function bell(f, at, level = 0.2) {
        for (const [ratio, amp, len] of [
            [1, 1, 1.8],
            [2.76, 0.4, 0.7],
            [5.4, 0.18, 0.3],
        ]) {
            const o = ctx.createOscillator();
            o.type = "sine";
            o.frequency.value = f * ratio;
            const g = ctx.createGain();
            g.gain.setValueAtTime(0, at);
            g.gain.linearRampToValueAtTime(level * amp, at + 0.004);
            g.gain.exponentialRampToValueAtTime(0.0001, at + len);
            o.connect(g);
            g.connect(master);
            g.connect(room);
            o.start(at);
            o.stop(at + len + 0.05);
        }
    }

    // A pad note: two detuned sines, slow in and out.
    function pad(f, at, length) {
        for (const d of [0.997, 1.003]) {
            const o = ctx.createOscillator();
            o.type = "sine";
            o.frequency.value = f * d;
            const g = ctx.createGain();
            g.gain.setValueAtTime(0, at);
            g.gain.linearRampToValueAtTime(0.05, at + length * 0.35);
            g.gain.linearRampToValueAtTime(0, at + length);
            o.connect(g).connect(music);
            o.start(at);
            o.stop(at + length + 0.05);
        }
    }

    // The score, scheduled a little ahead from each frame's call.
    const BEAT = 60 / 76;
    let next = 0;
    let step = 0;
    let degree = 5;
    // The pad's roots for each four-bar phrase: D, G, A, E (as degrees).
    const roots = [0, 2, 3, 1];
    let busy = 0.4;
    function schedule() {
        const now = ctx.currentTime;
        if (next < now) next = now + 0.1;
        while (next < now + 0.6) {
            const bar = Math.floor(step / 4);
            const beat = step % 4;
            if (bar % 4 === 0 && beat === 0) busy = 0.35 + rand() * 0.3;
            if (beat === 0 && bar % 2 === 0) {
                const root = roots[(bar / 2) % 4];
                pad(hz(root, -1), next, BEAT * 8);
                pad(hz(root + 2, -1), next + BEAT * 0.5, BEAT * 7.5);
                pluck(hz(root, -1), next, 0.12, 3.2);
            }
            // The melody walks the scale: mostly steps, now and then a leap,
            // drawn back towards the middle. Eighth notes sometimes.
            for (const half of [0, 1]) {
                if (half === 1 && rand() > busy * 0.6) continue;
                if (half === 0 && rand() > busy + 0.25) continue;
                const r = rand();
                degree += r < 0.4 ? 1 : r < 0.8 ? -1 : r < 0.9 ? 2 : -2;
                if (degree > 9) degree -= 2;
                if (degree < 2) degree += 2;
                pluck(
                    hz(degree, 0),
                    next + half * BEAT * 0.5,
                    0.14 + rand() * 0.05,
                    1.6 + rand(),
                );
            }
            next += BEAT;
            step++;
        }
    }

    let lastLevel = 0;
    function engine({ speed = 0, boost = 0, flying = false, ground = 30 }) {
        if (!started) return;
        const t = ctx.currentTime;
        const run = flying ? 0.55 + (speed / 54) * 0.3 + boost * 0.2 : 0.3;
        body.frequency.setTargetAtTime(48 + run * 34, t, 0.15);
        body2.frequency.setTargetAtTime(24 + run * 17, t, 0.15);
        blades.frequency.setTargetAtTime(14 + run * 22, t, 0.15);
        engineTone.frequency.setTargetAtTime(
            380 + run * 700 + boost * 600,
            t,
            0.2,
        );
        engineOut.gain.setTargetAtTime(
            flying ? 0.16 + boost * 0.08 : 0.07,
            t,
            0.3,
        );
        const low = flying
            ? 1 - Math.min(1, Math.max(0, (ground - 4) / 30))
            : 0;
        windTone.frequency.setTargetAtTime(
            400 + speed * 18 + boost * 500,
            t,
            0.3,
        );
        const level = flying
            ? 0.05 + (speed / 54) * 0.12 + low * 0.08 + boost * 0.06
            : 0.025;
        if (Math.abs(level - lastLevel) > 0.002)
            windOut.gain.setTargetAtTime(level, t, 0.4);
        lastLevel = level;
        schedule();
    }

    function chime(count = 1) {
        if (!started) return;
        const t = ctx.currentTime + 0.01;
        const d = 5 + ((count - 1) % 8);
        bell(hz(d, 1), t, 0.16);
        bell(hz(d + 2, 1), t + 0.09, 0.1);
    }

    function finish() {
        if (!started) return;
        const t = ctx.currentTime + 0.05;
        for (let i = 0; i < 8; i++) bell(hz(i + 3, 1), t + i * 0.11, 0.13);
        pluck(hz(0, -1), t, 0.2, 4);
        pluck(hz(2, -1), t + 0.05, 0.15, 4);
    }

    return {
        start,
        engine,
        chime,
        finish,
        dispose() {
            for (const n of nodes) {
                try {
                    n.stop?.();
                } catch {
                    /* never started */
                }
                n.disconnect();
            }
        },
    };
}
