/** One utterance at a time. Audio never passes through the game frame. */
type Recognition = {
    lang: string;
    continuous: boolean;
    interimResults: boolean;
    onresult(event: {
        results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
    }): void;
    onerror(event: { error: string }): void;
    onend(): void;
    start(): void;
    abort(): void;
};
type Recognizer = new () => Recognition;
export function recognizer() {
    if (typeof window === "undefined") return;
    const host = window as Window & {
        SpeechRecognition?: Recognizer;
        webkitSpeechRecognition?: Recognizer;
    };
    return host.SpeechRecognition || host.webkitSpeechRecognition;
}

export function listenOnce(
    Engine: Recognizer,
    heard: (text: string, final: boolean) => void,
    fail: (message: string) => void
) {
    let active = true;
    let mic: Recognition;
    let timeout: ReturnType<typeof setTimeout>;
    function stop() {
        if (!active) return;
        active = false;
        clearTimeout(timeout);
        try {
            mic?.abort();
        } catch {
            /* already closed */
        }
    }
    function end(error = "") {
        if (!active) return;
        stop();
        fail(
            error === "not-allowed" || error === "service-not-allowed"
                ? "Microphone unavailable. Type instead."
                : "I missed that. Try again or type."
        );
    }
    try {
        mic = new Engine();
        mic.lang = navigator.language || "en";
        mic.continuous = false;
        mic.interimResults = true;
        mic.onresult = ({ results }) => {
            if (!active) return;
            const parts = Array.from(results);
            const text = parts
                .map((p) => p[0].transcript)
                .join(" ")
                .trim()
                .slice(0, 400);
            if (!text) return;
            const final = parts.every((part) => part.isFinal);
            if (final) stop();
            heard(text, final);
        };
        mic.onend = () => end();
        mic.onerror = (e) => end(e.error);
        timeout = setTimeout(end, 16000);
        mic.start();
    } catch {
        end("not-allowed");
    }
    return stop;
}

export function sayLine(
    text: string,
    lang: string,
    pitch: number,
    rate: number,
    volume: number,
    beat: () => void,
    done: () => void
) {
    let active = true;
    const synth = window.speechSynthesis;
    let line: SpeechSynthesisUtterance | undefined;
    const duration = Math.min(
        25000,
        Math.max(3000, text.split(/\s+/).length * 385 + 500)
    );
    let timeout = setTimeout(finish, duration);
    function stop() {
        if (!active) return;
        active = false;
        clearTimeout(timeout);
        if (line) synth.cancel();
    }
    function finish() {
        if (!active) return;
        stop();
        done();
    }
    if (volume && synth && window.SpeechSynthesisUtterance) {
        try {
            line = new SpeechSynthesisUtterance(text);
            line.lang = lang;
            line.rate = rate;
            line.pitch = pitch;
            line.volume = volume;
            const voices = synth
                .getVoices()
                .filter((v) => v.lang.split("-")[0] === lang.split("-")[0]);
            const local = voices.filter((v) => v.localService);
            const suitable = local.length ? local : voices;
            if (suitable.length)
                line.voice = suitable[pitch < 1 && suitable.length > 1 ? 1 : 0];
            line.onboundary = (e) => {
                if (active && e.name === "word") beat();
            };
            line.onstart = () => {
                if (!active) return;
                clearTimeout(timeout);
                timeout = setTimeout(finish, duration + 5000);
                beat();
            };
            line.onend = finish;
            // No voices installed: time the acting and captions as a read.
            line.onerror = () => {
                line = undefined;
            };
            synth.speak(line);
        } catch {
            line = undefined;
        }
    }
    return stop;
}
