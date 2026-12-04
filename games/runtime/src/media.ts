/**
 * The visitor's camera and microphone, from the page (docs/games/media.md).
 *
 * A game's frame may not open either: it is sandboxed, and its policy says
 * `camera 'none'; microphone 'none'`. The page owns them. A game that
 * declares `page.media` in game.json asks; the page asks the visitor, with
 * its own panel, and while they share, hands the game what it needs: camera
 * frames as `ImageBitmap`s, at the size and rate the game asked for,
 * microphone sound as mono samples, or, tracked on the page, what the
 * visitor's face is doing (`face`: expression weights and the head's pose,
 * no picture). The page shows that they are sharing,
 * with a way to stop, at all times.
 *
 *     const media = connectMedia();
 *     media.onFace((face) => face && pose(face.shapes.jawOpen, face.matrix));
 *     media.onState((state) => showCameraButton(state.face));
 *     button.onclick = () => media.ask({ face: { fps: 30 } });
 *
 * A frame is the game's to read during the call only: it is closed after
 * the handlers have run. Copy what must outlast it.
 *
 * Messages (`oncyber:game:<kind>`): game to page `media-ask`,
 * `media-stop`; page to game `media` (the state), `camera-frame`,
 * `microphone-audio`, `face`.
 *
 * Outside a page (the game alone, from its dev server) there is no camera:
 * an ask answers `unavailable`. A game never opens either itself
 * (docs/games/voice-chat.md); open it in the page, `/games/<id>?dev=<port>`
 * for a dev server (docs/games/live.md).
 */
import { GAME_MESSAGE_PREFIX } from "./contract.ts";
import { pageOrigin } from "./pageOrigin.ts";

/** Where one of the two stands. */
export type MediaState =
    /** Not asked for, or stopped. */
    | "off"
    /** The visitor is being asked. */
    | "asking"
    | "on"
    /** The visitor said no, or their browser did. */
    | "denied"
    /** No such device, or the game did not declare it (`page.media`). */
    | "unavailable";
export interface MediaStates {
    camera: MediaState;
    microphone: MediaState;
    face: MediaState;
}
/** What the page read off the visitor's face, for one frame. */
export interface FaceReading {
    /**
     * The 52 expression weights, 0 to 1, by name: `eyeBlinkLeft`,
     * `jawOpen`, `mouthSmileRight`, `browInnerUp`, `eyeLookOutLeft`, ...
     * Left and Right are the visitor's own.
     */
    shapes: Record<string, number>;
    /**
     * The head: a 4 by 4 matrix, column by column, from the face's space to
     * the camera's, in centimetres, the camera looking down -z.
     */
    matrix: number[];
    /**
     * Asked for with `face: { body: true }`: where the shoulders are, in
     * metres from the middle of the hips, in the camera's axes (x to the
     * picture's right, y up, z toward the camera). Left and right are the
     * visitor's. Missing while the shoulders are out of view.
     */
    body?: { shoulders: { left: number[]; right: number[] } };
    /**
     * Asked for with `face: { lips: true }`: the lips' outline, 40 points
     * as 120 numbers (x, y, z each), in the face's own axes (x to the
     * visitor's left, y up, z out of the face) from the bridge of the nose,
     * in eye-widths. The order is in docs/games/media.md.
     */
    lips?: number[];
}
export interface CameraAsk {
    /** Width of the frames handed over, in pixels; height keeps the shape. */
    width?: number;
    /** Most frames a second. */
    fps?: number;
}
export interface MediaAsk {
    camera?: boolean | CameraAsk;
    microphone?: boolean;
    /**
     * Track the face on the page; `fps` at most 60, 30 unless given.
     * `body` adds where the shoulders are to each reading, `lips` the
     * lips' outline.
     */
    face?: boolean | { fps?: number; body?: boolean; lips?: boolean };
}

/** Limits on what a game may ask for, as the page applies them. */
export const CAMERA_WIDTH_MAX = 1280;
export const CAMERA_FPS_MAX = 60;
export const OFF: MediaStates = {
    camera: "off",
    microphone: "off",
    face: "off",
};

const clampNumber = (value: unknown, low: number, high: number, or: number) =>
    typeof value === "number" && Number.isFinite(value)
        ? Math.min(high, Math.max(low, Math.round(value)))
        : or;

/** The camera ask with the page's limits: `{ width, fps }`, or null. */
export function readCameraAsk(value: unknown): Required<CameraAsk> | null {
    if (!value) return null;
    const ask = typeof value === "object" ? (value as CameraAsk) : {};
    return {
        width: clampNumber(ask.width, 64, CAMERA_WIDTH_MAX, 640),
        fps: clampNumber(ask.fps, 1, CAMERA_FPS_MAX, 30),
    };
}

const STATES: MediaState[] = ["off", "asking", "on", "denied", "unavailable"];
/** A state message's states, each `off` unless it says otherwise. */
export function readMediaStates(value: any): MediaStates {
    const one = (v: unknown): MediaState =>
        STATES.includes(v as MediaState) ? (v as MediaState) : "off";
    return {
        camera: one(value?.camera),
        microphone: one(value?.microphone),
        face: one(value?.face),
    };
}

/** How many numbers a reading's lips are: 40 points, x, y and z each. */
export const LIP_NUMBERS = 120;

/** A `face` message's reading, or null (no face in view). */
export function readFace(value: any): FaceReading | null {
    if (!value || typeof value !== "object") return null;
    const matrix = value.matrix;
    if (
        !Array.isArray(matrix) ||
        matrix.length !== 16 ||
        !matrix.every((v: unknown) => typeof v === "number" && isFinite(v))
    )
        return null;
    const shapes: Record<string, number> = {};
    for (const [name, weight] of Object.entries(value.shapes ?? {}).slice(
        0,
        64
    ))
        if (typeof weight === "number" && isFinite(weight))
            shapes[name.slice(0, 40)] = Math.min(1, Math.max(0, weight));
    const point = (v: unknown) =>
        Array.isArray(v) &&
        v.length === 3 &&
        v.every((n) => typeof n === "number" && isFinite(n))
            ? (v as number[])
            : null;
    const left = point(value.body?.shoulders?.left);
    const right = point(value.body?.shoulders?.right);
    const reading: FaceReading = { shapes, matrix };
    if (left && right) reading.body = { shoulders: { left, right } };
    const lips = value.lips;
    if (
        Array.isArray(lips) &&
        lips.length === LIP_NUMBERS &&
        lips.every((v: unknown) => typeof v === "number" && isFinite(v))
    )
        reading.lips = lips;
    return reading;
}

type FrameHandler = (frame: ImageBitmap, at: number) => void;
type SoundHandler = (samples: Float32Array, rate: number, at: number) => void;
type StateHandler = (state: MediaStates) => void;
type FaceHandler = (face: FaceReading | null, at: number) => void;

export function connectMedia(scope: Window = window) {
    const page = scope.parent;
    const embedded = page !== scope;
    const origin = pageOrigin(scope.location);
    const frames = new Set<FrameHandler>();
    const sounds = new Set<SoundHandler>();
    const watchers = new Set<StateHandler>();
    const faces = new Set<FaceHandler>();
    let state: MediaStates = { ...OFF };
    const set = (next: MediaStates) => {
        state = next;
        for (const watch of watchers) watch(state);
    };
    const deliver = (frame: ImageBitmap, at: number) => {
        try {
            for (const handle of frames) handle(frame, at);
        } finally {
            frame.close?.();
        }
    };
    const hear = (samples: Float32Array, rate: number, at: number) => {
        for (const handle of sounds) handle(samples, rate, at);
    };

    function receive(event: MessageEvent) {
        if (event.source !== page || event.origin !== origin) return;
        const data = event.data ?? {};
        if (typeof data.type !== "string") return;
        if (!data.type.startsWith(GAME_MESSAGE_PREFIX)) return;
        const kind = data.type.slice(GAME_MESSAGE_PREFIX.length);
        if (kind === "media") set(readMediaStates(data.state));
        else if (kind === "camera-frame" && data.frame)
            deliver(data.frame, Number(data.at) || 0);
        else if (kind === "face") {
            const face = readFace(data.face);
            for (const handle of faces) handle(face, Number(data.at) || 0);
        } else if (
            kind === "microphone-audio" &&
            data.samples instanceof Float32Array
        )
            hear(
                data.samples,
                Number(data.rate) || 48000,
                Number(data.at) || 0
            );
    }
    if (embedded) scope.addEventListener("message", receive);
    const post = (kind: string, data: object = {}) =>
        page.postMessage({ type: GAME_MESSAGE_PREFIX + kind, ...data }, origin);

    return {
        get state() {
            return state;
        },
        /** Ask for the camera, the microphone or both. The page asks the visitor. */
        ask(ask: MediaAsk) {
            const camera = readCameraAsk(ask.camera);
            const microphone = ask.microphone === true;
            const face = ask.face
                ? {
                      fps: clampNumber(
                          typeof ask.face === "object" ? ask.face.fps : 30,
                          1,
                          CAMERA_FPS_MAX,
                          30
                      ),
                      body:
                          typeof ask.face === "object" &&
                          ask.face.body === true,
                      lips:
                          typeof ask.face === "object" &&
                          ask.face.lips === true,
                  }
                : null;
            if (!camera && !microphone && !face) return;
            if (!embedded)
                return set({
                    camera: camera ? "unavailable" : state.camera,
                    microphone: microphone ? "unavailable" : state.microphone,
                    face: face ? "unavailable" : state.face,
                });
            post("media-ask", { camera, microphone, face });
        },
        /** Stop sharing both. The visitor can also stop from the page. */
        stop() {
            if (embedded) post("media-stop");
        },
        onState(handler: StateHandler) {
            watchers.add(handler);
            handler(state);
            return () => watchers.delete(handler);
        },
        onCameraFrame(handler: FrameHandler) {
            frames.add(handler);
            return () => frames.delete(handler);
        },
        /** Each reading of the face, or null when it leaves the camera's view. */
        onFace(handler: FaceHandler) {
            faces.add(handler);
            return () => faces.delete(handler);
        },
        onMicrophone(handler: SoundHandler) {
            sounds.add(handler);
            return () => sounds.delete(handler);
        },
        dispose() {
            scope.removeEventListener("message", receive);
            frames.clear();
            sounds.clear();
            faces.clear();
            watchers.clear();
        },
    };
}
export type MediaLink = ReturnType<typeof connectMedia>;
