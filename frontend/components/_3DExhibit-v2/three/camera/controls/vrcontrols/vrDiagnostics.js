// @ts-check

/**
 * What a VR visit reports, so a headset we do not have can be debugged from
 * analytics: the input sources it reports (controllers, hands, a headset
 * button), the clicks and keys that reach the page, what the menu did, and
 * how the picture is drawn (antialiasing, resolution, foveation).
 *
 * It also passes the headset's volume buttons on as a click, for headsets
 * used without controllers: `onVolume(down)` returns whether it used the
 * key (then the volume does not change).
 */

/** Key names a browser gives the volume buttons. */
const VOLUME_KEYS = new Set([
    "AudioVolumeUp",
    "AudioVolumeDown",
    "VolumeUp",
    "VolumeDown",
]);

/** Chrome's key codes for them (VK_VOLUME_DOWN, VK_VOLUME_UP). */
const VOLUME_KEY_CODES = new Set([174, 175]);

/** Input source change reports per session: a pinch adds and removes one each time. */
const MAX_INPUT_REPORTS = 10;

/** Seconds: a frame slower than this missed the headset's rate (under 50 a second). */
const SLOW_FRAME = 0.02;

/** Keys are read before the page sees them. An options object, not `true`: some EventTarget implementations only match it on removal. */
const CAPTURE = { capture: true };

/**
 * @param {{ key?: string, code?: string, keyCode?: number }} event
 */
export function isVolumeKey(event) {
    return (
        VOLUME_KEYS.has(event?.key ?? "") ||
        VOLUME_KEYS.has(event?.code ?? "") ||
        VOLUME_KEY_CODES.has(event?.keyCode ?? 0)
    );
}

/**
 * A plain description of a session's input sources.
 *
 * @param {Iterable<any> | null | undefined} sources - XRInputSourceArray
 */
export function describeInputSources(sources) {
    return Array.from(sources ?? [], (source) => ({
        mode: source?.targetRayMode ?? null,
        hand: source?.handedness ?? null,
        tracksHand: Boolean(source?.hand),
        gamepad: Boolean(source?.gamepad),
        buttons: source?.gamepad?.buttons?.length ?? 0,
        profiles: Array.from(source?.profiles ?? [])
            .slice(0, 3)
            .join(","),
    }));
}

/** @param {Record<string, number>} counts @param {string} key */
function bump(counts, key) {
    counts[key] = (counts[key] ?? 0) + 1;
}

export class VRDiagnostics {
    /**
     * @param {{
     *   session: any,
     *   log: (name: string, properties: Record<string, any>) => void,
     *   drawing?: Record<string, any>,
     *   onVolume?: (down: boolean) => boolean,
     *   target?: { addEventListener: Function, removeEventListener: Function },
     *   now?: () => number,
     * }} options
     */
    constructor({
        session,
        log,
        drawing = {},
        onVolume,
        target = globalThis,
        now = () => performance.now(),
    }) {
        this.session = session;
        this.log = log;
        this.onVolume = onVolume;
        this.target = target;
        this.now = now;
        this.startedAt = now();
        this.inputReports = 0;
        this.ended = false;
        /** @type {{ selects: Record<string, number>, keys: Record<string, number>, menu: Record<string, number>, moves: number }} */
        this.counts = { selects: {}, keys: {}, menu: {}, moves: 0 };
        /** Frames drawn, their seconds, and those slower than `SLOW_FRAME`. */
        this.frames = { count: 0, seconds: 0, slow: 0 };

        session?.addEventListener?.("inputsourceschange", this.onInputs);
        session?.addEventListener?.("selectstart", this.onSelect);
        target.addEventListener("keydown", this.onKey, CAPTURE);
        target.addEventListener("keyup", this.onKey, CAPTURE);

        log("vr session started", {
            ...drawing,
            inputs: describeInputSources(session?.inputSources),
        });
    }

    onInputs = () => {
        if (this.inputReports >= MAX_INPUT_REPORTS) return;
        this.inputReports += 1;
        this.log("vr inputs changed", {
            inputs: describeInputSources(this.session?.inputSources),
            secondsIn: Math.round((this.now() - this.startedAt) / 1000),
        });
    };

    /** @param {any} event */
    onSelect = (event) => {
        bump(
            this.counts.selects,
            event?.inputSource?.targetRayMode ?? "unknown"
        );
    };

    /** @param {any} event */
    onKey = (event) => {
        if (event.type === "keydown")
            bump(
                this.counts.keys,
                event.key || event.code || String(event.keyCode)
            );
        if (!isVolumeKey(event) || event.repeat) return;
        if (this.onVolume?.(event.type === "keydown")) event.preventDefault?.();
    };

    /** @param {string} phase - the menu's phase, when it changes */
    menu(phase) {
        bump(this.counts.menu, phase);
    }

    moved() {
        this.counts.moves += 1;
    }

    /** @param {number} seconds - this frame's time */
    frame(seconds) {
        if (!(seconds > 0) || seconds > 1) return;
        this.frames.count += 1;
        this.frames.seconds += seconds;
        if (seconds > SLOW_FRAME) this.frames.slow += 1;
    }

    end() {
        if (this.ended) return;
        this.ended = true;
        this.session?.removeEventListener?.(
            "inputsourceschange",
            this.onInputs
        );
        this.session?.removeEventListener?.("selectstart", this.onSelect);
        this.target.removeEventListener("keydown", this.onKey, CAPTURE);
        this.target.removeEventListener("keyup", this.onKey, CAPTURE);
        this.log("vr session ended", {
            seconds: Math.round((this.now() - this.startedAt) / 1000),
            ...this.counts,
            fps:
                this.frames.seconds > 0
                    ? Math.round(this.frames.count / this.frames.seconds)
                    : null,
            slowFrames:
                this.frames.count > 0
                    ? Math.round((100 * this.frames.slow) / this.frames.count) /
                      100
                    : null,
        });
    }
}

/**
 * How three draws the session, from its XR manager and the WebGL context:
 * whether the picture is antialiased, its size per eye, foveation.
 *
 * @param {any} renderer
 */
export function describeDrawing(renderer) {
    const xr = renderer?.xr;
    const gl = renderer?.backend?.gl;
    return {
        backend: renderer?.backend?.isWebGPUBackend ? "webgpu" : "webgl2",
        contextAntialias: gl?.getContextAttributes?.()?.antialias ?? null,
        rendererSamples: renderer?.samples ?? null,
        xrSamples: xr?._xrRenderTarget?.samples ?? null,
        layers: xr?._sessionUsesLayers ?? null,
        multiview: xr?._useMultiview ?? null,
        eyeWidth:
            xr?._glProjLayer?.textureWidth ??
            xr?._glBaseLayer?.framebufferWidth ??
            null,
        eyeHeight:
            xr?._glProjLayer?.textureHeight ??
            xr?._glBaseLayer?.framebufferHeight ??
            null,
        foveation: xr?.getFoveation?.() ?? null,
        scaleFactor: xr?._framebufferScaleFactor ?? null,
        frameRate: xr?.getSession?.()?.frameRate ?? null,
    };
}
