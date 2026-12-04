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
     * The lips' outline, for a game that asked for `lips`: the 40 points of
     * LIP_POINTS, each x, y, z one after another (120 numbers), in the
     * face's own axes (x to the visitor's left, y up, z out of the face)
     * from the bridge of the nose, in eye-widths (outer corner to outer
     * corner). The head's turn and distance are taken out.
     */
    lips?: number[];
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

/**
 * The face mesh's points on the lips, in the order a reading carries them:
 * the outer outline's upper edge corner to corner (11), its lower edge
 * between the corners (9), then the opening's upper edge corner to corner
 * (11) and its lower edge between them (9). Corners are the visitor's
 * right first (the picture's left).
 */
export const LIP_POINTS = [
    61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 146, 91, 181, 84, 17, 314,
    405, 321, 375, 78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 95, 88,
    178, 87, 14, 317, 402, 318, 324,
];
/** The bridge of the nose, and the eyes' outer corners. */
const NOSE_BRIDGE = 168;
const EYE_CORNERS = [33, 263] as const;

/**
 * The lips' outline in the face's own axes (see FaceReading.lips), from
 * one result's landmarks and the picture's size.
 */
export function readLips(
    landmarks: { x: number; y: number; z: number }[] | undefined,
    matrix: ArrayLike<number> | undefined,
    width: number,
    height: number
): number[] | null {
    if (!landmarks || landmarks.length < 468 || !matrix || !width || !height)
        return null;
    // In pixels both ways, y up and z toward the camera, as the matrix's.
    const at = (i: number) => {
        const p = landmarks[i];
        return [p.x * width, -p.y * height, -p.z * width];
    };
    const origin = at(NOSE_BRIDGE);
    const [a, b] = EYE_CORNERS.map(at);
    const eyes = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    if (!(eyes > 0)) return null;
    // The face's axes: the matrix's columns, made unit length.
    const axes = [0, 1, 2].map((c) => {
        const v = [matrix[c * 4], matrix[c * 4 + 1], matrix[c * 4 + 2]];
        const length = Math.hypot(v[0], v[1], v[2]) || 1;
        return v.map((n) => n / length);
    });
    const out: number[] = [];
    for (const index of LIP_POINTS) {
        const p = at(index);
        const d = [p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]];
        for (const axis of axes) {
            const v = (axis[0] * d[0] + axis[1] * d[1] + axis[2] * d[2]) / eyes;
            out.push(Math.round(v * 10000) / 10000);
        }
    }
    return out;
}

/** The reading of one result, or null when it found no face. */
export function readFace(
    result: FaceLandmarkerResult,
    picture?: { width: number; height: number } | null
): FaceReading | null {
    const categories = result.faceBlendshapes?.[0]?.categories;
    const matrix = result.facialTransformationMatrixes?.[0]?.data;
    if (!categories?.length || !matrix) return null;
    const shapes: Record<string, number> = {};
    for (const { categoryName, score } of categories)
        if (categoryName !== "_neutral")
            shapes[categoryName] = Math.round(score * 1000) / 1000;
    const reading: FaceReading = {
        shapes,
        matrix: Array.from(matrix, (v) => Math.round(v * 1000) / 1000),
    };
    if (picture) {
        const lips = readLips(
            result.faceLandmarks?.[0],
            matrix,
            picture.width,
            picture.height
        );
        if (lips) reading.lips = lips;
    }
    return reading;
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
