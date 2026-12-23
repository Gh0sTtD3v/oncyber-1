/**
 * Decisions taken from measured frame times, kept pure so they can be tested
 * without a renderer. The engine feeds each one the milliseconds between two
 * rendered frames (api.js, from the update loop).
 *
 * Gaps longer than `maxGapMs` are not frames: the loop was paused, the tab
 * was hidden or the main thread was busy loading. They are ignored rather
 * than counted as slow frames.
 */

/** A frame time this long is a pause or a stall, not a rendered frame. */
export const MAX_FRAME_GAP_MS = 250;

/**
 * Whether the device renders this world smoothly enough to sharpen its room
 * textures (mid file to high file). Waits `settleMs` of rendered frames after
 * arrival (shaders compile, artworks stream in), then judges `windowMs` of
 * frames once: "good" when the average stays within `goodFrameMs` (50 fps)
 * and few frames are long.
 *
 * observe(frameMs) returns "wait" until it has decided, then "good" or
 * "poor" (and keeps returning that answer).
 */
export function createSharpenGate({
    settleMs = 3000,
    windowMs = 4000,
    goodFrameMs = 20,
    longFrameMs = 50,
    maxLongFrameShare = 0.05,
    maxGapMs = MAX_FRAME_GAP_MS,
    graceMs = ARRIVAL_GRACE_MS,
} = {}) {
    let settled = 0;
    let measured = 0;
    let frames = 0;
    let longFrames = 0;
    let verdict = "wait";
    return {
        observe(frameMs) {
            if (verdict !== "wait") return verdict;
            if (!(frameMs > 0) || frameMs > maxGapMs) return verdict;
            if (settled < settleMs) {
                settled += frameMs;
                return verdict;
            }
            measured += frameMs;
            frames++;
            if (frameMs > longFrameMs) longFrames++;
            if (measured >= windowMs) {
                const average = measured / frames;
                verdict =
                    average <= goodFrameMs &&
                    longFrames / frames <= maxLongFrameShare
                        ? "good"
                        : "poor";
            }
            return verdict;
        },
        get verdict() {
            return verdict;
        },
    };
}

/** resizer.js multiplies each axis by this at LOW quality; nothing goes lower. */
export const LOW_RESOLUTION_MULTIPLIER = 0.6;

/** resizer.js's per-axis multiplier for each quality. */
export const QUALITY_RESOLUTION_MULTIPLIER = {
    high: 1,
    medium: 0.8,
    low: LOW_RESOLUTION_MULTIPLIER,
};

/** Chrome's battery saver holds pages to 30 fps. */
export const BROWSER_CAP_MS = 1000 / 30;

/** How far over the cap's interval a capped window may average. */
export const CAP_SLACK_MS = 4;

/** How long after arrival the resolution governor starts counting. */
export const ARRIVAL_GRACE_MS = 6000;

/**
 * The same wait on a desktop or laptop. A slow-ish first stretch there
 * (a cold cache, many artworks streaming in) said nothing of the machine
 * and cost the visitor resolution or sharp textures for the whole visit.
 * Phones keep the short wait: running too heavy for long can crash them.
 */
export const DESKTOP_ARRIVAL_GRACE_MS = 15000;

/** How long to wait after arrival before judging frames, by device. */
export function arrivalGraceMs({ isMobile = false } = {}) {
    return isMobile ? ARRIVAL_GRACE_MS : DESKTOP_ARRIVAL_GRACE_MS;
}

/**
 * Lowers the render resolution in steps when frames stay slow, so a phone
 * or weak GPU keeps a usable frame rate instead of stuttering.
 *
 * The governor owns a scale that resizer.js applies on top of the quality's
 * own multiplier. It starts at 1 and never takes the result below LOW's
 * multiplier. Hysteresis keeps it from oscillating:
 * - it steps down only after `slowWindows` consecutive windows of
 *   `windowMs` whose average frame time is above `budgetMs` (40 fps);
 * - after any step it ignores one window, so the new size is measured;
 * - it steps back up only after `fastWindows` windows averaging under
 *   `recoverMs` (83 fps). On a 60 Hz display frames never get that short,
 *   so there it only ever steps down; a 120 Hz display can recover.
 * - with a frame-rate cap (`capFps`, utils/frameCap.ts) frames are never
 *   shorter than the cap's interval, so holding the cap counts as fast.
 *   Without this, one slow stretch (arrival, a heavy room) kept the world
 *   at a lower resolution for the rest of the visit.
 * - a step up that is followed by a step down sets a ceiling: the governor
 *   does not try that size again, so it cannot keep swinging between two.
 *
 * - a window held at about 30 fps while `browserCapped()` says the
 *   browser may be capping frames (on battery, low: Chrome's battery
 *   saver) is not slow. The cap would hold a smaller canvas to 30 fps too.
 *
 * - the first `graceMs` of frames after it starts are not counted. Arrival
 *   is the slowest stretch of a visit and says nothing of the device: the
 *   world's first shaders and uploads, a script starting, and in a framed
 *   world the page's loading cover, under which the browser slows the
 *   world's frames on purpose (features/worlds/worldFrames.ts). Counted,
 *   they stepped down a fast GPU four seconds in, and on a first visit the
 *   resize that followed froze the screen for seconds.
 *
 * observe(frameMs) returns the new scale when it changes, otherwise null.
 */
export function createResolutionGovernor({
    quality = "high",
    budgetMs = 25,
    recoverMs = 12,
    capFps = 0,
    windowMs = 2000,
    slowWindows = 2,
    fastWindows = 5,
    step = 0.1,
    maxGapMs = MAX_FRAME_GAP_MS,
    graceMs = ARRIVAL_GRACE_MS,
    browserCapped = /** @type {() => boolean} */ (() => false),
} = {}) {
    // A capped frame lands on the cap's interval, give or take the jitter
    // the cap itself tolerates (utils/frameCap.ts).
    const fastMs =
        capFps > 0 ? Math.max(recoverMs, 1000 / capFps + 2) : recoverMs;
    // A cap slower than the budget (`?fps=30`) is not a slow device.
    const slowMs = fastMs >= budgetMs ? fastMs * 1.5 : budgetMs;
    const qualityMultiplier = QUALITY_RESOLUTION_MULTIPLIER[quality] || 1;
    // Rounded up, so float error cannot dip below LOW (resizer clamps too).
    const minScale = Math.min(
        1,
        Math.ceil((LOW_RESOLUTION_MULTIPLIER / qualityMultiplier) * 1000) / 1000
    );
    let scale = 1;
    let measured = 0;
    let frames = 0;
    let slow = 0;
    let fast = 0;
    let settling = false;
    let ceiling = 1;
    let steppedUp = false;
    let grace = graceMs;
    const round = (value) => Math.round(value * 100) / 100;
    return {
        get scale() {
            return scale;
        },
        get minScale() {
            return minScale;
        },
        observe(frameMs) {
            if (!(frameMs > 0)) return null;
            if (grace > 0) {
                grace -= frameMs;
                return null;
            }
            if (frameMs > maxGapMs) return null;
            measured += frameMs;
            frames++;
            if (measured < windowMs) return null;
            const average = measured / frames;
            measured = 0;
            frames = 0;
            if (settling) {
                settling = false;
                return null;
            }
            // The browser holding every frame to 30 fps (Chrome's battery
            // saver) is not a slow device: a smaller canvas only blurs it.
            // A hitch in the window (a throw, an upload) still averages
            // near the cap, so allow a little over it.
            const capped =
                average < BROWSER_CAP_MS + CAP_SLACK_MS && browserCapped();
            slow = average > slowMs && !capped ? slow + 1 : 0;
            fast = average < fastMs ? fast + 1 : 0;
            let next = scale;
            if (slow >= slowWindows && scale > minScale)
                next = Math.max(minScale, round(scale - step));
            else if (fast >= fastWindows && scale < ceiling)
                next = Math.min(ceiling, round(scale + step));
            if (next === scale) return null;
            if (next < scale && steppedUp) ceiling = next;
            steppedUp = next > scale;
            scale = next;
            slow = 0;
            fast = 0;
            settling = true;
            return scale;
        },
    };
}

/**
 * The quality a world starts at when the visitor has not chosen one: phones
 * and weak GPUs (detect-gpu tier "low", which every phone reports) start at
 * medium, everything else at high.
 *
 * @param {{ isMobile?: boolean, gpuTier?: string }} [options]
 */
export function defaultQuality({ isMobile = false, gpuTier } = {}) {
    return isMobile || gpuTier === "low" ? "medium" : "high";
}
