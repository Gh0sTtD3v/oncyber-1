/**
 * The rules for a game's camera, microphone and face tracking, which the
 * page owns (docs/games/media.md; the game's side is
 * games/runtime/src/media.ts). Pure, so the hook (useGameMedia.tsx) only
 * does what these say.
 */
import type { GameEntry, GameMedia } from "../catalog";

export const MEDIA_ASK_KIND = "media-ask";
export const MEDIA_STOP_KIND = "media-stop";
export const MEDIA_STATE_KIND = "media";
export const CAMERA_FRAME_KIND = "camera-frame";
export const MICROPHONE_AUDIO_KIND = "microphone-audio";
export const FACE_KIND = "face";

/** As the runtime's media.ts. */
export const CAMERA_WIDTH_MAX = 1280;
export const CAMERA_FPS_MAX = 60;

export type MediaState = "off" | "asking" | "on" | "denied" | "unavailable";
export interface MediaStates {
    camera: MediaState;
    microphone: MediaState;
    face: MediaState;
}
export const MEDIA_OFF: MediaStates = {
    camera: "off",
    microphone: "off",
    face: "off",
};
const PARTS = ["camera", "microphone", "face"] as const;

/** What a game asked for, after the page's limits and the game's listing. */
export interface MediaAsk {
    /** Frames of the camera's picture. */
    camera: { width: number; fps: number } | null;
    microphone: boolean;
    /**
     * The face's expression and pose, tracked on the page: no picture.
     * With `body`, where the shoulders are too (the pose tracker); with
     * `lips`, the lips' outline.
     */
    face: { fps: number; body: boolean; lips: boolean } | null;
}

const whole = (value: unknown, low: number, high: number, or: number) =>
    typeof value === "number" && Number.isFinite(value)
        ? Math.min(high, Math.max(low, Math.round(value)))
        : or;

/**
 * Read a `media-ask`. Only what the game's listing declares (`page.media`)
 * may be asked for; the rest is `unavailable`. Null when nothing that may
 * be asked for was.
 */
export function readMediaAsk(
    data: any,
    declared: readonly GameMedia[] = []
): { ask: MediaAsk; refused: MediaStates } | null {
    const wants = {
        camera: !!data?.camera,
        microphone: data?.microphone === true,
        face: !!data?.face,
    };
    const ask: MediaAsk = {
        camera:
            wants.camera && declared.includes("camera")
                ? {
                      width: whole(
                          data.camera?.width,
                          64,
                          CAMERA_WIDTH_MAX,
                          640
                      ),
                      fps: whole(data.camera?.fps, 1, CAMERA_FPS_MAX, 30),
                  }
                : null,
        microphone: wants.microphone && declared.includes("microphone"),
        face:
            wants.face && declared.includes("face")
                ? {
                      fps: whole(data.face?.fps, 1, CAMERA_FPS_MAX, 30),
                      body: data.face?.body === true,
                      lips: data.face?.lips === true,
                  }
                : null,
    };
    const refused = { ...MEDIA_OFF };
    for (const part of PARTS)
        if (wants[part] && !ask[part]) refused[part] = "unavailable";
    if (!ask.camera && !ask.microphone && !ask.face) return null;
    return { ask, refused };
}

/** The states once the visitor has answered, or the browser has. */
export function answeredStates(
    ask: MediaAsk,
    answer: MediaState,
    refused: MediaStates = MEDIA_OFF
): MediaStates {
    const states = { ...refused };
    for (const part of PARTS) if (ask[part]) states[part] = answer;
    return states;
}

/** What the browser's refusal of getUserMedia means for the game. */
export function refusalState(error: unknown): "denied" | "unavailable" {
    const name = (error as { name?: string })?.name;
    return name === "NotAllowedError" || name === "SecurityError"
        ? "denied"
        : "unavailable";
}

/** The visitor's words for what the game wants. */
export function mediaWords(ask: MediaAsk): string {
    const things = [
        ask.camera || ask.face ? "camera" : "",
        ask.microphone ? "microphone" : "",
    ].filter(Boolean);
    return `your ${things.join(" and ")}`;
}

/** The line under the ask: what the game gets. */
export function mediaPromise(ask: MediaAsk): string {
    if (ask.face && !ask.camera)
        return "It follows your expression and how you hold your head; the picture itself stays on this page.";
    return "Only this game, for this visit.";
}

/** The size of a frame `width` wide, in the camera's shape. */
export function frameSize(
    width: number,
    video: { videoWidth: number; videoHeight: number }
) {
    const w = Math.min(width, video.videoWidth || width);
    const h = video.videoWidth
        ? Math.max(1, Math.round((w * video.videoHeight) / video.videoWidth))
        : Math.round((w * 3) / 4);
    return { width: w, height: h };
}

/** What is on, in the page's indicator. */
export function sharingWords(states: MediaStates): string | null {
    const camera = states.camera === "on" || states.face === "on";
    const microphone = states.microphone === "on";
    if (camera && microphone) return "Camera and microphone on";
    if (camera) return "Camera on";
    return microphone ? "Microphone on" : null;
}

/** The game's listed media, for a catalog entry. */
export const declaredMedia = (game: Pick<GameEntry, "media">) =>
    game.media ?? [];
