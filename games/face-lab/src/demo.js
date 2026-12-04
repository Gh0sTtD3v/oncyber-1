// A face to wear when no camera is on: readings shaped like the page's
// (MediaPipe's blendshapes and a head matrix), made up over time. It shows
// the figure alive before the visitor shares, and lets a headless check see
// every part move.

import { axisAngle, multiply } from "./face.js";

/** The moods the demo goes through, each `seconds` long. */
export const DEMO_MOODS = [
    { id: "talk", seconds: 4 },
    { id: "smile", seconds: 3 },
    { id: "lips", seconds: 6 },
    { id: "look", seconds: 4 },
    { id: "surprise", seconds: 2.5 },
    { id: "frown", seconds: 2.5 },
    { id: "turn", seconds: 4 },
];
const LENGTH = DEMO_MOODS.reduce((sum, mood) => sum + mood.seconds, 0);

/** Which mood plays at `t` seconds, and how far into it (0 to 1). */
export function moodAt(t) {
    let at = ((t % LENGTH) + LENGTH) % LENGTH;
    for (const mood of DEMO_MOODS) {
        if (at < mood.seconds) return { id: mood.id, at: at / mood.seconds };
        at -= mood.seconds;
    }
    return { id: DEMO_MOODS[0].id, at: 0 };
}

/** A column-by-column matrix of a turn, as the page's readings carry one. */
export function matrixOf([x, y, z, w]) {
    return [
        1 - 2 * (y * y + z * z),
        2 * (x * y + z * w),
        2 * (x * z - y * w),
        0,
        2 * (x * y - z * w),
        1 - 2 * (x * x + z * z),
        2 * (y * z + x * w),
        0,
        2 * (x * z + y * w),
        2 * (y * z - x * w),
        1 - 2 * (x * x + y * y),
        0,
        0,
        0,
        -45,
        1,
    ];
}

/** Rises and falls once over a mood (0 at its ends). */
const swell = (at) => Math.sin(Math.PI * Math.min(1, Math.max(0, at)));

/** The demo's reading at `t` seconds, or one mood held (`only`). */
export function demoFace(t, only = "") {
    const mood = only ? { id: only, at: 0.5 } : moodAt(t);
    const s = {};
    // Blinks every few seconds, in every mood.
    const blink = Math.max(0, 1 - Math.abs(((t % 3.7) - 0.1) / 0.09));
    s.eyeBlinkLeft = s.eyeBlinkRight = blink * 0.9;
    let yaw = Math.sin(t * 0.5) * 0.05;
    let pitch = Math.sin(t * 0.37) * 0.03;
    let roll = 0;
    const k = only ? 1 : swell(mood.at);
    if (mood.id === "talk") {
        // Syllables: the jaw opens and shuts, the lips round now and then.
        const syllable =
            Math.max(0, Math.sin(t * 11)) * (0.6 + 0.4 * Math.sin(t * 3.1));
        s.jawOpen = only ? 0.45 : syllable * 0.55;
        s.mouthFunnel = Math.max(0, Math.sin(t * 2.3)) * 0.4 * syllable;
        s.mouthStretchLeft = s.mouthStretchRight =
            Math.max(0, Math.sin(t * 1.7 + 1)) * 0.3;
        s.browInnerUp = 0.15 + 0.1 * Math.sin(t * 2);
    } else if (mood.id === "smile") {
        s.mouthSmileLeft = s.mouthSmileRight = 0.75 * k;
        s.eyeSquintLeft = s.eyeSquintRight = 0.6 * k;
        s.cheekSquintLeft = s.cheekSquintRight = 0.5 * k;
        s.jawOpen = 0.12 * k;
        roll = 0.06 * k;
    } else if (mood.id === "lips") {
        // One side at a time: a smirk each way, the mouth slid, a sneer,
        // pressed lips.
        const phase = only ? 0.1 : mood.at;
        const step = Math.min(4, Math.floor(phase * 5));
        const amount = only ? 1 : swell((phase * 5) % 1);
        if (step === 0) s.mouthSmileLeft = 0.8 * amount;
        if (step === 1) s.mouthSmileRight = 0.8 * amount;
        if (step === 2) {
            s.mouthLeft = 0.3 * amount;
            s.mouthPressLeft = s.mouthPressRight = 0.2 * amount;
        }
        if (step === 3) {
            s.mouthUpperUpLeft = 0.6 * amount;
            s.mouthLowerDownRight = 0.4 * amount;
            s.jawOpen = 0.12 * amount;
        }
        if (step === 4) {
            s.mouthPressLeft = s.mouthPressRight = 0.6 * amount;
            s.mouthRollLower = 0.4 * amount;
        }
    } else if (mood.id === "look") {
        // Left, then right, then up.
        const phase = only ? 0.2 : mood.at;
        const side = phase < 0.4 ? 1 : phase < 0.8 ? -1 : 0;
        const amount = only ? 1 : swell((phase % 0.4) / 0.4);
        s.eyeLookOutLeft = s.eyeLookInRight = side > 0 ? 0.8 * amount : 0;
        s.eyeLookInLeft = s.eyeLookOutRight = side < 0 ? 0.8 * amount : 0;
        s.eyeLookUpLeft = s.eyeLookUpRight = side === 0 ? 0.7 * amount : 0;
    } else if (mood.id === "surprise") {
        s.eyeWideLeft = s.eyeWideRight = 0.7 * k;
        s.browInnerUp = 0.9 * k;
        s.browOuterUpLeft = s.browOuterUpRight = 0.8 * k;
        s.jawOpen = 0.5 * k;
        s.mouthFunnel = 0.3 * k;
        pitch += 0.08 * k;
    } else if (mood.id === "frown") {
        s.browDownLeft = s.browDownRight = 0.6 * k;
        s.mouthFrownLeft = s.mouthFrownRight = 0.5 * k;
        s.mouthPressLeft = s.mouthPressRight = 0.5 * k;
        pitch -= 0.06 * k;
    } else if (mood.id === "turn") {
        const phase = only ? 0.25 : mood.at;
        yaw += Math.sin(phase * Math.PI * 2) * 0.45;
        pitch += Math.sin(phase * Math.PI * 4) * 0.12;
        roll += Math.sin(phase * Math.PI * 2) * 0.1;
    }
    const turn = multiply(
        multiply(axisAngle([0, 1, 0], yaw), axisAngle([1, 0, 0], -pitch)),
        axisAngle([0, 0, 1], roll)
    );
    return { shapes: s, matrix: matrixOf(turn), mood: mood.id };
}
