/**
 * Face tracking on the page, for a game that asked for `face`
 * (docs/games/media.md): MediaPipe's face landmarker reads the camera's
 * picture here, and the game is handed only what it says about the face,
 * its expression as named weights from 0 to 1 and the head's pose, never
 * the picture.
 *
 * The library loads when a game first asks; its runtime and model come
 * from their publishers' addresses, pinned to the version installed.
 */
import type {
    FaceLandmarker,
    FaceLandmarkerResult,
    PoseLandmarker,
    PoseLandmarkerResult,
} from "@mediapipe/tasks-vision";

const VERSION = "1.3.0";
const WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/wasm`;
const MODEL =
    "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const POSE_MODEL =
    "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

/** What a game is handed for each frame with a face in it. */
export interface FaceReading {
    /** The 52 expression weights by name (`jawOpen`, `eyeBlinkLeft`, ...). */
    shapes: Record<string, number>;
    /**
     * Where the head is: a 4 by 4 matrix, column by column, from the face's
     * own space to the camera's (centimetres; the camera looks down -z).
     */
    matrix: number[];
    /**
     * Where the shoulders are, for a game that asked for the body: metres
     * from the middle of the hips, in the camera's axes (x to the picture's
     * right, y up, z toward the camera). Left and right are the visitor's.
     */
    body?: { shoulders: { left: number[]; right: number[] } };
}

/** The pose tracker's landmarks for the shoulders (its numbering). */
const SHOULDERS = { left: 11, right: 12 } as const;
/** Below this, the tracker is guessing where a shoulder is. */
const SHOULDER_SEEN = 0.5;

/** The shoulders in one pose result, or null when they are not seen. */
export function readShoulders(
    result: PoseLandmarkerResult
): FaceReading["body"] | null {
    const world = result.worldLandmarks?.[0];
    if (!world) return null;
    const point = (index: number) => {
        const at = world[index];
        if (!at || (at.visibility ?? 1) < SHOULDER_SEEN) return null;
        // MediaPipe's y points down and z away; the camera's, up and toward.
        const round = (v: number) => Math.round(v * 1000) / 1000;
        return [round(at.x), round(-at.y), round(-at.z)];
    };
    const left = point(SHOULDERS.left);
    const right = point(SHOULDERS.right);
    return left && right ? { shoulders: { left, right } } : null;
}

let posing: Promise<PoseLandmarker> | null = null;

/** The page's one pose tracker, for games that asked for the body. */
export function poseLandmarker(): Promise<PoseLandmarker> {
    posing ??= (async () => {
        const { PoseLandmarker, FilesetResolver } = await import(
            "@mediapipe/tasks-vision"
        );
        const files = await FilesetResolver.forVisionTasks(WASM);
        const make = (delegate: "GPU" | "CPU") =>
            PoseLandmarker.createFromOptions(files, {
                baseOptions: { modelAssetPath: POSE_MODEL, delegate },
                runningMode: "VIDEO",
                numPoses: 1,
            });
        try {
            return await make("GPU");
        } catch {
            return make("CPU");
        }
    })();
    posing.catch(() => {
        posing = null;
    });
    return posing;
}

/** The reading of one result, or null when it found no face. */
export function readFace(result: FaceLandmarkerResult): FaceReading | null {
    const categories = result.faceBlendshapes?.[0]?.categories;
    const matrix = result.facialTransformationMatrixes?.[0]?.data;
    if (!categories?.length || !matrix) return null;
    const shapes: Record<string, number> = {};
    for (const { categoryName, score } of categories)
        if (categoryName !== "_neutral")
            shapes[categoryName] = Math.round(score * 1000) / 1000;
    return {
        shapes,
        matrix: Array.from(matrix, (v) => Math.round(v * 1000) / 1000),
    };
}

let loading: Promise<FaceLandmarker> | null = null;

/** The page's one landmarker, made on first use (on the GPU where it can). */
export function faceLandmarker(): Promise<FaceLandmarker> {
    loading ??= (async () => {
        const { FaceLandmarker, FilesetResolver } = await import(
            "@mediapipe/tasks-vision"
        );
        const files = await FilesetResolver.forVisionTasks(WASM);
        const make = (delegate: "GPU" | "CPU") =>
            FaceLandmarker.createFromOptions(files, {
                baseOptions: { modelAssetPath: MODEL, delegate },
                runningMode: "VIDEO",
                numFaces: 1,
                outputFaceBlendshapes: true,
                outputFacialTransformationMatrixes: true,
            });
        try {
            return await make("GPU");
        } catch {
            return make("CPU");
        }
    })();
    // A failed load may be tried again by the next ask.
    loading.catch(() => {
        loading = null;
    });
    return loading;
}
