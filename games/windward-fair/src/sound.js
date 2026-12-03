// Short, clockwork instruments all share the page's output. Nothing schedules
// beyond the current gesture or cue, so a slow frame cannot build a note queue.
const NOTHING = () => {};
const MUSIC_BOX = [74, 81, 78, 0, 76, 73, 69, 0, 74, 78, 83, 0, 81, 76, 74, 0];
const BELL_SCALE = [62, 64, 66, 69, 71, 74, 76];
const hz = (key) => 440 * Math.pow(2, (key - 69) / 12);
const MAX_VOICES = 18;

export function createSound(audio) {
    const ctx = audio?.context;
    if (!ctx || !audio.output)
        return { update: NOTHING, select: NOTHING, dispose: NOTHING };

    const output = ctx.createGain();
    output.gain.value = 0.65;
    output.connect(audio.output);
    const voices = new Set();
    const breeze = ctx.createBufferSource();
    const lowpass = ctx.createBiquadFilter();
    const surf = ctx.createGain();
    const air = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const samples = air.getChannelData(0);
    let seed = 413;
    for (let i = 0; i < samples.length; i++) {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        samples[i] = seed / 0x80000000 - 1;
    }
    breeze.buffer = air;
    breeze.loop = true;
    lowpass.type = "lowpass";
    lowpass.frequency.value = 620;
    lowpass.Q.value = 0.5;
    surf.gain.value = 0;
    breeze.connect(lowpass).connect(surf).connect(output);
    breeze.start();

    let disposed = false;
    let prev = null;
    let musicBeat = -1;
    let musicTime = 0;
    let tideBeat = -1;
    let lastGain = 0;
    const visible = () => !globalThis.document?.hidden;
    function setSurf(value) {
        if (value === lastGain) return;
        lastGain = value;
        surf.gain.setTargetAtTime(value, ctx.currentTime, value ? 0.35 : 0.025);
    }
    function quietWhenHidden() {
        if (!visible() || !audio.audible) {
            setSurf(0);
            for (const voice of [...voices]) voice.stop();
        }
    }
    const offAudio = audio.onChange?.(quietWhenHidden);
    globalThis.document?.addEventListener("visibilitychange", quietWhenHidden);

    function tone(key, duration, level, delay = 0, type = "sine", to = key) {
        if (disposed || !audio.audible || !visible()) return;
        if (voices.size >= MAX_VOICES) voices.values().next().value.stop();
        const osc = ctx.createOscillator();
        const envelope = ctx.createGain();
        const at = ctx.currentTime + delay;
        osc.type = type;
        osc.frequency.setValueAtTime(hz(key), at);
        if (to !== key)
            osc.frequency.exponentialRampToValueAtTime(hz(to), at + duration);
        envelope.gain.setValueAtTime(0.0001, at);
        envelope.gain.exponentialRampToValueAtTime(level, at + 0.006);
        envelope.gain.exponentialRampToValueAtTime(0.0001, at + duration);
        osc.connect(envelope).connect(output);
        const voice = {
            stop() {
                osc.stop();
                release();
            },
        };
        function release() {
            if (!voices.delete(voice)) return;
            osc.onended = null;
            osc.disconnect();
            envelope.disconnect();
        }
        voices.add(voice);
        osc.onended = release;
        osc.start(at);
        osc.stop(at + duration + 0.01);
    }

    // A tine's inharmonic overtone decays before its fundamental.
    function tine(key, duration = 0.4, level = 0.13, delay = 0) {
        tone(key, duration, level, delay);
        tone(key + 19.4, duration * 0.28, level * 0.22, delay);
    }
    const select = () => tine(78, 0.18, 0.085);
    function update(s, local, dt) {
        if (!s || disposed) return;
        const p =
            typeof local === "string"
                ? s.players?.find((player) => player.id === local)
                : local;
        const runner = s.round?.runners?.[p?.id];
        const now = {
            phase: s.phase,
            game: s.game,
            round: s.roundNumber,
            frame: s.frame,
            second: Math.ceil(s.remaining),
            action: p?.action,
            score: p?.score ?? 0,
            bumps: runner?.bumps ?? 0,
            clears: runner?.clears ?? 0,
            id: p?.id,
        };
        const last = prev;
        prev = now;
        if (!audio.audible || !visible()) {
            quietWhenHidden();
            return;
        }

        // Modulate the continuous sea slightly, even on the pauses in the music box.
        musicTime += Math.min(Math.max(dt || 0, 0), 0.1);
        const crest = Math.floor(musicTime * 4);
        if (crest !== tideBeat || last?.phase !== s.phase || !lastGain) {
            tideBeat = crest;
            const base = s.phase === "lobby" ? 0.038 : 0.015;
            setSurf(base * (1 + 0.28 * Math.sin(crest * 0.31)));
        }
        if (s.phase === "lobby") {
            const beat = Math.floor(musicTime / 0.8);
            if (beat !== musicBeat) {
                musicBeat = beat;
                const note = MUSIC_BOX[beat % MUSIC_BOX.length];
                if (note) tine(note, 0.65, 0.045);
            }
        }
        if (!last || (s.frame < last.frame && now.round === last.round)) return;
        const changed =
            now.round !== last.round ||
            s.phase !== last.phase ||
            s.game !== last.game;
        if (
            s.phase === "countdown" &&
            (changed || now.second !== last.second) &&
            now.second > 0
        ) {
            tone(68, 0.085, 0.14, 0, "triangle", 60);
        }
        if (s.phase === "playing" && last.phase === "countdown") {
            tine(74, 0.24, 0.13);
            tine(81, 0.4, 0.14, 0.09);
        }
        if (s.phase === "results" && changed) {
            [74, 78, 81, 86].forEach((key, i) =>
                tine(key, i === 3 ? 0.65 : 0.24, 0.12, i * 0.11)
            );
        }
        if (changed || !p || p.spectating || p.id !== last.id) return;
        if (now.action === "jump" && last.action !== "jump")
            tone(54, 0.15, 0.1, 0, "triangle", 79);
        if (s.phase !== "playing") return;
        if (s.game === "ribbon") {
            if (now.bumps > last.bumps) tone(50, 0.18, 0.14, 0, "triangle", 32);
            if (now.clears > last.clears)
                tine(79 + (now.clears % 3) * 2, 0.24, 0.09);
        } else if (s.game === "bells") {
            if (now.score > last.score) {
                // Match pitch to the station's fresh hit. A soft clapper travels to its bell.
                const hits = s.round.hits ?? [];
                const station = hits.indexOf(Math.max(...hits));
                tone(57, 0.045, 0.12, 0, "triangle", 45);
                tine(BELL_SCALE[station] ?? 69, 0.6, 0.24, 0.015);
                if (now.score - last.score >= 3) tine(86, 0.48, 0.13, 0.12);
            } else if (now.action === "strike" && last.action !== "strike") {
                tone(61, 0.065, 0.06, 0, "triangle", 44);
            }
        } else if (s.game === "kites") {
            if (now.action === "dash" && last.action !== "dash")
                tone(79, 0.11, 0.075, 0, "triangle", 55);
            if (now.score > last.score) {
                tine(78, 0.15, 0.12);
                tine(now.score - last.score >= 3 ? 90 : 85, 0.45, 0.11, 0.07);
            }
        }
    }

    function dispose() {
        if (disposed) return;
        disposed = true;
        offAudio?.();
        globalThis.document?.removeEventListener(
            "visibilitychange",
            quietWhenHidden
        );
        for (const voice of [...voices]) voice.stop();
        breeze.stop();
        breeze.disconnect();
        lowpass.disconnect();
        surf.disconnect();
        output.disconnect();
    }
    return { update, select, dispose };
}
