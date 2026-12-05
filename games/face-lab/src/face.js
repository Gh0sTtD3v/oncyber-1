// From what the page reads off the visitor's face (MediaPipe's 52
// blendshapes and the head's matrix, docs/games/media.md) to what the
// figure's face can do: its morphs (VRoid's Fcl_* set, 42 of them), where
// its eyes look and how its head is held. Pure: no three.js, no DOM, so the
// mapping is tested on its own (test/face.test.js) and tuned live.

/** How a weight from the tracker is read: below `from` is 0, above `to` 1. */
export const ramp = (value, from, to) =>
    Math.min(1, Math.max(0, (value - from) / (to - from)));
const avg = (a, b) => (a + b) / 2;

/**
 * Tuning, in one place. Every number here was set by looking at the
 * figure; change them live and watch.
 */
export const TUNING = {
    blink: [0.22, 0.6],
    /** One eye shut this much more than the other is a wink. */
    wink: [0.15, 0.38],
    wide: [0.08, 0.5],
    squint: [0.2, 0.7],
    /** A squint with no smile: how far each lid closes the eye. */
    narrow: { close: 0.3, lower: 0.4 },
    /**
     * How far apart the lips are: jawOpen less mouthClose (a jaw can drop
     * behind closed lips). Below the first value the mouth is shut.
     */
    lips: [0.06, 0.42],
    /** Lips this far apart or less are shut, whatever else reads. */
    sealed: 0.05,
    funnel: [0.12, 0.55],
    pucker: [0.25, 0.85],
    stretch: [0.08, 0.45],
    smile: [0.12, 0.65],
    frown: [0.1, 0.5],
    press: [0.15, 0.6],
    browUp: [0.1, 0.65],
    browDown: [0.08, 0.5],
    /**
     * Gain from MediaPipe's look readings to a share of the eyes' reach
     * (-1 to 1). A full look reads about 0.7, so it reaches the end.
     */
    gaze: { yaw: 1.4, pitch: 1.6 },
    /** How the head's turn is shared from the chest up. */
    neck: { chest: 0.15, neck: 0.35, head: 0.5 },
    /**
     * Following the visitor's own lips (the page's outline): how much
     * their movement is enlarged on the figure, and how much of moving
     * toward or away from the camera it takes (that reading is noisier).
     */
    lipGain: 1.15,
    lipDepth: 0.5,
    /** How many still, closed readings make the lips' rest. */
    lipRestFrames: 20,
    /** Then, each reading at rest, how much the rest moves to it. */
    lipRestDrift: 0.01,
    /** How fast each part follows, per second (higher: closer). */
    follow: { eyes: 30, mouth: 34, brows: 14, gaze: 18, head: 12 },
};

/** Every morph the face lab drives, by its name after `Fcl_`. */
export const MORPHS = [
    "EYE_Close_L",
    "EYE_Close_R",
    "EYE_Surprised",
    "EYE_Joy_L",
    "EYE_Joy_R",
    "EYE_Angry",
    "EYE_Sorrow",
    "BRW_Surprised",
    "BRW_Angry",
    "BRW_Sorrow",
    "BRW_Joy",
    "MTH_A",
    "MTH_I",
    "MTH_U",
    "MTH_E",
    "MTH_O",
    "MTH_Fun",
    "MTH_Joy",
    "MTH_Sorrow",
    "MTH_Angry",
    "MTH_Surprised",
    "MTH_Up",
    "MTH_Down",
];

/**
 * The figure's resting face. Its neutral face reads as stern (low brows,
 * heavy lids), so a still visitor wears this instead: softer brows, open
 * eyes and the start of a smile.
 */
export const REST = {
    BRW_Fun: 0.6,
    BRW_Surprised: 0.3,
    EYE_Spread: 0.6,
    MTH_Fun: 0.2,
};

/** Every morph the face lab writes: the driven ones and the resting ones. */
export const WRITTEN = [...new Set([...MORPHS, ...Object.keys(REST)])];

/**
 * The morphs with the resting face under them. Each resting value gives way
 * as the tracked face moves the same part (brows, eyes or mouth), so a blink
 * still shuts the eyes and a frown still frowns.
 */
export function withRest(morphs, rest = REST) {
    const busy = {};
    for (const name of MORPHS) {
        const part = name.slice(0, 3);
        busy[part] = Math.max(busy[part] ?? 0, morphs[name] ?? 0);
    }
    const out = {};
    for (const name of WRITTEN) {
        const still =
            (rest[name] ?? 0) * (1 - Math.min(1, busy[name.slice(0, 3)] ?? 0));
        out[name] = Math.min(1, Math.max(0, (morphs[name] ?? 0) + still));
    }
    return out;
}

/** Which follow rate each morph uses. */
const PART = (name) =>
    name.startsWith("EYE_Close")
        ? "eyes"
        : name.startsWith("BRW")
        ? "brows"
        : name.startsWith("EYE")
        ? "brows"
        : "mouth";

/**
 * The figure's face for one reading. `mirror` (the default) makes the
 * figure a mirror: the visitor's left eye closes the eye on the screen's
 * left, which is the figure's right.
 *
 * `shapes` are MediaPipe's names; `baseline` (from calibrating) is what the
 * visitor's resting face reads, taken off brows and mouth so a face that
 * rests a little frowning reads neutral.
 */
export function faceMorphs(shapes, { mirror = true, baseline = null } = {}) {
    const raw = (name) => shapes[name] ?? 0;
    const s = (name) =>
        Math.max(
            0,
            raw(name) -
                (baseline && !/Blink/.test(name) ? baseline[name] ?? 0 : 0)
        );
    // The visitor's sides, as the figure's.
    const L = mirror ? "Right" : "Left";
    const R = mirror ? "Left" : "Right";
    const t = TUNING;

    // A wink: one eye shut well past the other. The tracker reads the
    // open eye as half shut with it (the cheek rises), so that one opens.
    const shutL = raw(`eyeBlink${L}`);
    const shutR = raw(`eyeBlink${R}`);
    const winkL = ramp(shutL - shutR, ...t.wink);
    const winkR = ramp(shutR - shutL, ...t.wink);
    const blinkL = Math.max(winkL, ramp(shutL, ...t.blink) * (1 - winkR));
    const blinkR = Math.max(winkR, ramp(shutR, ...t.blink) * (1 - winkL));
    const wide = ramp(avg(s("eyeWideLeft"), s("eyeWideRight")), ...t.wide);
    const squintL = ramp(s(`eyeSquint${L}`), ...t.squint);
    const squintR = ramp(s(`eyeSquint${R}`), ...t.squint);
    const smile = ramp(
        avg(s("mouthSmileLeft"), s("mouthSmileRight")),
        ...t.smile
    );
    // The lips' gap, eased so the small openings of speech show.
    const gap = Math.max(0, s("jawOpen") - raw("mouthClose"));
    const jaw = Math.pow(ramp(gap, ...t.lips), 0.8);
    // Sealed lips close every open shape; just past it they open gently.
    const shut = gap <= t.sealed ? 0 : Math.min(1, (gap - t.sealed) / 0.04);
    const funnel = ramp(s("mouthFunnel"), ...t.funnel);
    const pucker = ramp(s("mouthPucker"), ...t.pucker);
    const stretch = ramp(
        avg(s("mouthStretchLeft"), s("mouthStretchRight")),
        ...t.stretch
    );
    const frown = ramp(
        avg(s("mouthFrownLeft"), s("mouthFrownRight")),
        ...t.frown
    );
    const press = ramp(
        avg(s("mouthPressLeft"), s("mouthPressRight")),
        ...t.press
    );
    const browDown = ramp(
        avg(s("browDownLeft"), s("browDownRight")),
        ...t.browDown
    );
    const innerUp = ramp(s("browInnerUp"), ...t.browUp);
    const outerUp = ramp(
        avg(s("browOuterUpLeft"), s("browOuterUpRight")),
        ...t.browUp
    );

    // An eye half shut by a smile is the happy eye, not a blink.
    const joyL = Math.min(1, squintL * smile * 1.4);
    const joyR = Math.min(1, squintR * smile * 1.4);
    // A squint without a smile narrows the eye: the lower lid up (the
    // happy eye's curve, a little of it) and the upper lid down.
    const narrowL = squintL * (1 - smile) * (1 - winkR);
    const narrowR = squintR * (1 - smile) * (1 - winkL);
    // Open vowels share the gap: a round mouth is O, a narrow one U, a
    // wide one E, the rest A.
    const round = Math.max(funnel, pucker * 0.6);
    const open = jaw * (1 - round * 0.75);
    return capOpening({
        EYE_Close_L: Math.min(
            1,
            Math.max(0, blinkL - joyL * 0.6) + narrowL * TUNING.narrow.close
        ),
        EYE_Close_R: Math.min(
            1,
            Math.max(0, blinkR - joyR * 0.6) + narrowR * TUNING.narrow.close
        ),
        EYE_Joy_L: Math.min(1, joyL + narrowL * TUNING.narrow.lower),
        EYE_Joy_R: Math.min(1, joyR + narrowR * TUNING.narrow.lower),
        EYE_Surprised: wide * (1 - Math.max(blinkL, blinkR)),
        EYE_Angry: browDown * 0.55,
        EYE_Sorrow: Math.max(0, innerUp - outerUp) * 0.5,
        BRW_Surprised: Math.min(1, avg(innerUp, outerUp) * 1.15),
        BRW_Angry: browDown,
        BRW_Sorrow:
            Math.max(0, innerUp - outerUp * 0.8) * frown * 1.5 +
            Math.max(0, innerUp - outerUp) * 0.6,
        BRW_Joy: smile * 0.35 * (1 - browDown),
        MTH_A: shut * open * (1 - stretch * 0.5),
        MTH_I: shut * stretch * (1 - jaw * 0.6) * (1 - smile * 0.6),
        MTH_U: pucker * (1 - funnel * 0.5) * (0.6 + 0.4 * shut),
        MTH_E: shut * Math.min(jaw, stretch) * 0.85,
        MTH_O: shut * funnel * Math.min(1, jaw * 1.6),
        MTH_Fun: smile * (1 - jaw * 0.8),
        MTH_Joy: shut * smile * jaw,
        MTH_Sorrow: frown * (1 - smile),
        MTH_Angry: press * 0.35 * (1 - jaw),
        MTH_Surprised: shut * wide * jaw * 0.6,
        MTH_Up: 0,
        MTH_Down: 0,
    });
}

/**
 * The figure's open shapes each carry the jaw and the teeth down; added
 * together they take them past the chin. Together they open the mouth one
 * full opening at most.
 */
export const OPENING = [
    "MTH_A",
    "MTH_I",
    "MTH_U",
    "MTH_E",
    "MTH_O",
    "MTH_Joy",
    "MTH_Surprised",
];
export function capOpening(morphs) {
    const total = OPENING.reduce((sum, name) => sum + (morphs[name] ?? 0), 0);
    if (total > 1)
        for (const name of OPENING) morphs[name] = (morphs[name] ?? 0) / total;
    return morphs;
}

const clamp1 = (v) => Math.max(-1, Math.min(1, v));

/**
 * A body that is never quite still: a slow breath in the chest and an
 * unhurried sway of the neck, as turns (quaternions) for `seconds` in.
 * Small enough to sit under a tracked head without fighting it.
 */
export function idleMotion(seconds) {
    const breath = Math.sin((seconds * 2 * Math.PI) / 4.2);
    const sway = Math.sin((seconds * 2 * Math.PI) / 7.3);
    const drift = Math.sin((seconds * 2 * Math.PI) / 11.1 + 1.2);
    return {
        chest: axisAngle([1, 0, 0], breath * 0.012),
        neck: multiply(
            axisAngle([0, 0, 1], sway * 0.012),
            axisAngle([0, 1, 0], drift * 0.01)
        ),
    };
}

/**
 * Where the figure's eyes look, as yaw (to the figure's left, +) and pitch
 * (up, +), each a share of how far its eyes can turn (-1 to 1). MediaPipe says how far each eye looks in, out, up
 * and down; both eyes look the same way here, as eyes do.
 */
export function gazeOf(shapes, { mirror = true } = {}) {
    const raw = (name) => shapes[name] ?? 0;
    // To the visitor's left: the left eye looks out, the right eye in.
    const toTheirLeft =
        avg(raw("eyeLookOutLeft"), raw("eyeLookInRight")) -
        avg(raw("eyeLookInLeft"), raw("eyeLookOutRight"));
    const up =
        avg(raw("eyeLookUpLeft"), raw("eyeLookUpRight")) -
        avg(raw("eyeLookDownLeft"), raw("eyeLookDownRight"));
    // A mirror turns their left into the figure's right.
    return {
        yaw: clamp1((mirror ? -1 : 1) * toTheirLeft * TUNING.gaze.yaw),
        pitch: clamp1(up * TUNING.gaze.pitch),
    };
}

// --- Quaternions, as [x, y, z, w] ---------------------------------------

/** The rotation of a 4 by 4 matrix, column by column. */
export function quatOfMatrix(m) {
    // Take the scale out of each column first.
    const col = (i) => {
        const len = Math.hypot(m[i * 4], m[i * 4 + 1], m[i * 4 + 2]) || 1;
        return [m[i * 4] / len, m[i * 4 + 1] / len, m[i * 4 + 2] / len];
    };
    const [x, y, z] = [col(0), col(1), col(2)];
    const [m00, m10, m20] = x;
    const [m01, m11, m21] = y;
    const [m02, m12, m22] = z;
    const trace = m00 + m11 + m22;
    let q;
    if (trace > 0) {
        const s = 0.5 / Math.sqrt(trace + 1);
        q = [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s];
    } else if (m00 > m11 && m00 > m22) {
        const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
        q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
    } else if (m11 > m22) {
        const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
        q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
    } else {
        const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
        q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
    }
    return normalize(q);
}

export function normalize(q) {
    const len = Math.hypot(...q) || 1;
    return q.map((v) => v / len);
}
export const conjugate = ([x, y, z, w]) => [-x, -y, -z, w];
export function multiply([ax, ay, az, aw], [bx, by, bz, bw]) {
    return [
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    ];
}
/** The same turn, seen in a mirror across x: yaw and roll change sides. */
export const mirrored = ([x, y, z, w]) => [x, -y, -z, w];
/** A part of a turn: `t` of the way from none to `q`. */
export function partOf(q, t) {
    const [x, y, z, w] = q[3] < 0 ? q.map((v) => -v) : q;
    const angle = 2 * Math.acos(Math.min(1, w));
    const sin = Math.sqrt(1 - Math.min(1, w * w));
    if (sin < 1e-6) return [0, 0, 0, 1];
    const half = (angle * t) / 2;
    const k = Math.sin(half) / sin;
    return [x * k, y * k, z * k, Math.cos(half)];
}
export function slerp(a, b, t) {
    let [bx, by, bz, bw] = b;
    let dot = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
    if (dot < 0) {
        [bx, by, bz, bw] = [-bx, -by, -bz, -bw];
        dot = -dot;
    }
    if (dot > 0.9995)
        return normalize([
            a[0] + (bx - a[0]) * t,
            a[1] + (by - a[1]) * t,
            a[2] + (bz - a[2]) * t,
            a[3] + (bw - a[3]) * t,
        ]);
    const theta = Math.acos(dot);
    const sin = Math.sin(theta);
    const wa = Math.sin((1 - t) * theta) / sin;
    const wb = Math.sin(t * theta) / sin;
    return [
        a[0] * wa + bx * wb,
        a[1] * wa + by * wb,
        a[2] * wa + bz * wb,
        a[3] * wa + bw * wb,
    ];
}
/** A rotation of `angle` radians about a unit axis. */
export function axisAngle([x, y, z], angle) {
    const s = Math.sin(angle / 2);
    return [x * s, y * s, z * s, Math.cos(angle / 2)];
}

/**
 * The head's turn from a reading's matrix, as the figure takes it: in a
 * mirror unless `mirror` is false, and from the calibrated rest (`rest`,
 * the inverse of the turn read when calibrating) when there is one.
 */
export function headTurn(matrix, { mirror = true, rest = null } = {}) {
    let q = quatOfMatrix(matrix);
    if (rest) q = multiply(rest, q);
    const [x, y, z, w] = mirror ? mirrored(q) : q;
    // MediaPipe's nod comes the other way round from the figure's: a
    // visitor looking down tipped the figure's head up until this.
    return [-x, y, z, w];
}

/** How much of a step toward a target to take, at `rate` per second. */
export const follow = (rate, seconds) => 1 - Math.exp(-rate * seconds);

/**
 * A face that keeps itself between readings: each reading sets targets,
 * and every frame moves toward them at each part's own pace. With no face
 * in view it eases back to rest.
 */
/**
 * The lips, one side at a time (lips.js): weights for the shapes the face
 * lab models on top of the figure's own. Smiles and frowns are what one
 * side has beyond both (the figure's own shape carries what both share).
 */
export function lipDrive(shapes, { mirror = true, baseline = null } = {}) {
    const s = (name) =>
        Math.max(0, (shapes[name] ?? 0) - (baseline?.[name] ?? 0));
    // MediaPipe's sides are the visitor's; a mirror swaps them.
    const L = mirror ? "Right" : "Left";
    const R = mirror ? "Left" : "Right";
    const r = (name, from, to) => ramp(s(name), from, to);
    const gap = Math.max(0, s("jawOpen") - (shapes.mouthClose ?? 0));
    const jaw = ramp(gap, ...TUNING.lips);
    const smileL = r(`mouthSmile${L}`, ...TUNING.smile);
    const smileR = r(`mouthSmile${R}`, ...TUNING.smile);
    const smile = ramp(
        avg(s("mouthSmileLeft"), s("mouthSmileRight")),
        ...TUNING.smile
    );
    const frownL = r(`mouthFrown${L}`, ...TUNING.frown);
    const frownR = r(`mouthFrown${R}`, ...TUNING.frown);
    const frown = ramp(
        avg(s("mouthFrownLeft"), s("mouthFrownRight")),
        ...TUNING.frown
    );
    const closed = 1 - jaw;
    return {
        smileL: (smileL - smile) * (1 - jaw * 0.8),
        smileR: (smileR - smile) * (1 - jaw * 0.8),
        frownL: (frownL - frown) * (1 - smile),
        frownR: (frownR - frown) * (1 - smile),
        stretchL: r(`mouthStretch${L}`, 0.05, 0.4) * 0.8,
        stretchR: r(`mouthStretch${R}`, 0.05, 0.4) * 0.8,
        upperUpL: r(`mouthUpperUp${L}`, 0.08, 0.55),
        upperUpR: r(`mouthUpperUp${R}`, 0.08, 0.55),
        lowerDownL: r(`mouthLowerDown${L}`, 0.08, 0.55),
        lowerDownR: r(`mouthLowerDown${R}`, 0.08, 0.55),
        // + toward the figure's right.
        shift: r(`mouth${R}`, 0.02, 0.3) - r(`mouth${L}`, 0.02, 0.3),
        press:
            ramp(avg(s("mouthPressLeft"), s("mouthPressRight")), 0.08, 0.5) *
            closed,
        rollUpper: r("mouthRollUpper", 0.08, 0.5) * closed,
        rollLower: r("mouthRollLower", 0.08, 0.5) * closed,
        shrugUpper: r("mouthShrugUpper", 0.1, 0.55),
        shrugLower: r("mouthShrugLower", 0.1, 0.55),
    };
}

/**
 * Where the visitor's head is, in metres from where it was when the face
 * lab took its rest: x to the screen's right (a mirror's, unless `mirror`
 * is false), y up, z toward the camera.
 * MediaPipe's matrix carries it in centimetres from the camera.
 */
export function placeOf(matrix, rest, { mirror = true } = {}) {
    const [x, y, z] = pivotOf(matrix);
    const dx = (x - rest[0]) / 100;
    const dy = (y - rest[1]) / 100;
    const dz = (z - rest[2]) / 100;
    return [mirror ? -dx : dx, dy, dz];
}

/**
 * Where the head turns from, in the face's own centimetres: below and
 * behind the face's origin, at the top of the neck.
 */
export const NECK = [0, -9, -6];

/**
 * The top of the neck, in MediaPipe's camera centimetres: the face's
 * origin moves when the head only nods or turns, the neck does not, so
 * where the visitor sits is read from here.
 */
export function pivotOf(matrix) {
    const [a, b, c] = NECK;
    return [
        matrix[12] + matrix[0] * a + matrix[4] * b + matrix[8] * c,
        matrix[13] + matrix[1] * a + matrix[5] * b + matrix[9] * c,
        matrix[14] + matrix[2] * a + matrix[6] * b + matrix[10] * c,
    ];
}

/**
 * The turn of the visitor's shoulders, as the figure's chest takes it:
 * turning to one side (from how far one shoulder is nearer the camera)
 * and tipping (one shoulder higher). `shoulders` are the page's: the
 * visitor's own left and right, in the camera's axes. `rest` (a turn)
 * is taken off first, as calibrating sets it.
 */
export function torsoTurn(shoulders, { mirror = true, rest = null } = {}) {
    const [lx, ly, lz] = shoulders.left;
    const [rx, ry, rz] = shoulders.right;
    // From the left shoulder to the right: toward the picture's left when
    // the visitor faces the camera.
    const dx = rx - lx;
    const dy = ry - ly;
    const dz = rz - lz;
    // Turned to their left: the right shoulder comes nearer the camera.
    const yaw = Math.atan2(dz, -dx);
    // Their right shoulder higher.
    const roll = Math.atan2(dy, Math.hypot(dx, dz));
    let q = multiply(axisAngle([0, 1, 0], yaw), axisAngle([0, 0, 1], -roll));
    if (rest) q = multiply(rest, q);
    return mirror ? mirrored(q) : q;
}

export function createFaceState() {
    const morphs = Object.fromEntries(MORPHS.map((name) => [name, 0]));
    const targets = { ...morphs };
    return {
        morphs,
        targets,
        gaze: { yaw: 0, pitch: 0 },
        gazeTarget: { yaw: 0, pitch: 0 },
        head: [0, 0, 0, 1],
        headTarget: [0, 0, 0, 1],
        torso: [0, 0, 0, 1],
        torsoTarget: [0, 0, 0, 1],
        /** Whether readings carry the shoulders (the page's body). */
        hasBody: false,
        torsoRest: null,
        lips: {},
        lipTargets: {},
        /** The visitor's lip outline: at rest, as read, and as shown. */
        lipRest: null,
        lipRestCount: 0,
        lipTarget: null,
        lipPoints: null,
        place: [0, 0, 0],
        placeTarget: [0, 0, 0],
        /** Where the visitor's head was at rest (the matrix's, in cm). */
        placeRest: null,
        /** Seconds since the last face was seen. */
        lost: Infinity,
    };
}

/** Take one reading (or null: the face left the view). */
export function readInto(state, face, options) {
    if (!face) return;
    state.lost = 0;
    Object.assign(state.targets, faceMorphs(face.shapes, options));
    state.gazeTarget = gazeOf(face.shapes, options);
    state.headTarget = headTurn(face.matrix, options);
    state.lipTargets = lipDrive(face.shapes, options);
    if (face.lips?.length === 120) readLipOutline(state, face, options);
    else state.lipTarget = null;
    state.hasBody = !!face.body?.shoulders;
    if (state.hasBody)
        state.torsoTarget = torsoTurn(face.body.shoulders, {
            ...options,
            rest: state.torsoRest,
        });
    if (face.matrix?.length === 16) {
        state.placeRest ??= pivotOf(face.matrix);
        state.placeTarget = placeOf(face.matrix, state.placeRest, options);
    }
}

/**
 * The lips' outline from one reading. Their rest is learned from the
 * first still, closed readings (and again on calibrating): an average,
 * so one reading's noise is not taken for the face.
 */
function readLipOutline(state, face, options) {
    state.lipTarget = face.lips;
    if (!mouthAtRest(face.shapes, options?.baseline)) return;
    if (state.lipRestCount < TUNING.lipRestFrames) {
        const n = ++state.lipRestCount;
        if (!state.lipRest) state.lipRest = Float32Array.from(face.lips);
        else
            for (let i = 0; i < 120; i++)
                state.lipRest[i] += (face.lips[i] - state.lipRest[i]) / n;
        return;
    }
    // Learned: while the mouth reads as at rest, the rest keeps slowly
    // to what is seen, so drift (the camera, the light, how the visitor
    // sits) never shows as lips moved.
    const k = TUNING.lipRestDrift;
    for (let i = 0; i < 120; i++)
        state.lipRest[i] += (face.lips[i] - state.lipRest[i]) * k;
}

/**
 * Whether the expression weights say the mouth is doing nothing: shut,
 * no smile, frown, pucker, press or roll (beyond the calibrated rest).
 */
export function mouthAtRest(shapes, baseline = null) {
    const s = (name) =>
        Math.max(0, (shapes[name] ?? 0) - (baseline?.[name] ?? 0));
    const gap = Math.max(0, s("jawOpen") - (shapes.mouthClose ?? 0));
    if (gap > TUNING.sealed + 0.03) return false;
    const busy = [
        "mouthSmileLeft",
        "mouthSmileRight",
        "mouthFrownLeft",
        "mouthFrownRight",
        "mouthPucker",
        "mouthFunnel",
        "mouthPressLeft",
        "mouthPressRight",
        "mouthRollUpper",
        "mouthRollLower",
        "mouthUpperUpLeft",
        "mouthUpperUpRight",
        "mouthLowerDownLeft",
        "mouthLowerDownRight",
        "mouthLeft",
        "mouthRight",
        "mouthShrugUpper",
        "mouthShrugLower",
    ];
    return busy.every((name) => s(name) < 0.25);
}

/** Take the lips as they are now for their rest (calibrating). */
export function restLips(state, lips) {
    if (lips?.length !== 120) return;
    state.lipRest = Float32Array.from(lips);
    state.lipRestCount = TUNING.lipRestFrames;
}

/**
 * Move the shown outline toward the read one: slowly for the reading's
 * small jitter, at once for a real movement.
 */
function stepLipOutline(state, seconds) {
    const target = state.lipTarget ?? state.lipRest;
    if (!target) return;
    if (!state.lipPoints) {
        state.lipPoints = Float32Array.from(target);
        return;
    }
    const p = state.lipPoints;
    for (let i = 0; i < 120; i += 3) {
        const dx = target[i] - p[i];
        const dy = target[i + 1] - p[i + 1];
        const dz = target[i + 2] - p[i + 2];
        // In eye-widths: a hair's jitter is a few thousandths.
        const off = Math.hypot(dx, dy, dz * 0.5);
        const k = follow(16 + off * 2500, seconds);
        p[i] += dx * k;
        p[i + 1] += dy * k;
        p[i + 2] += dz * k;
    }
}

/** Move the face toward its targets over `seconds`. */
export function stepFace(state, seconds) {
    state.lost += seconds;
    // Half a second without a face: rest.
    if (state.lost > 0.5) {
        for (const name of MORPHS) state.targets[name] = 0;
        state.gazeTarget = { yaw: 0, pitch: 0 };
        state.headTarget = [0, 0, 0, 1];
        state.lipTargets = {};
        state.lipTarget = null;
        state.placeTarget = [0, 0, 0];
        state.torsoTarget = [0, 0, 0, 1];
    }
    const rate = TUNING.follow;
    for (const name of MORPHS) {
        const k = follow(rate[PART(name)], seconds);
        state.morphs[name] += (state.targets[name] - state.morphs[name]) * k;
    }
    const m = follow(rate.mouth, seconds);
    for (const name of new Set([
        ...Object.keys(state.lips),
        ...Object.keys(state.lipTargets),
    ])) {
        const now = state.lips[name] ?? 0;
        state.lips[name] = now + ((state.lipTargets[name] ?? 0) - now) * m;
    }
    stepLipOutline(state, seconds);
    state.torso = slerp(
        state.torso,
        state.torsoTarget,
        follow(rate.head, seconds)
    );
    const p = follow(rate.head, seconds);
    for (let i = 0; i < 3; i++)
        state.place[i] += (state.placeTarget[i] - state.place[i]) * p;
    const g = follow(rate.gaze, seconds);
    state.gaze.yaw += (state.gazeTarget.yaw - state.gaze.yaw) * g;
    state.gaze.pitch += (state.gazeTarget.pitch - state.gaze.pitch) * g;
    state.head = slerp(
        state.head,
        state.headTarget,
        follow(rate.head, seconds)
    );
    return state;
}
