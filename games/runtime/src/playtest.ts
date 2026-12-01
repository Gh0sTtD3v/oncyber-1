/**
 * The play tester's rules: what it measures in a running game and when a
 * number becomes a finding. The runner (scripts/games/playtest.mjs) drives
 * a real browser on a phone-sized and a desktop-sized screen, sends input,
 * and hands what it saw to the functions below. Everything here is pure, so
 * the checks, the cloud worker and the site share one copy.
 *
 * It looks at a game from the outside only: frames on the screen, the page's
 * animation callbacks, its elements, and the input a visitor would send. It
 * needs nothing from the game, so it fits any engine's web build.
 *
 * Docs: docs/games/playtest.md. No imports: the scripts load this file
 * directly.
 */

export type Severity = "blocking" | "warning";

export interface Finding {
    code: string;
    severity: Severity;
    /** Which screen it was seen on: "desktop" or "phone". */
    profile?: string;
    message: string;
    /** Seconds into the run, when it happened at one moment. */
    at?: number;
}

export interface Profile {
    id: "desktop" | "phone";
    /** CSS pixels. The phone is the browser's Pixel 7. */
    width: number;
    height: number;
    touch: boolean;
    /** The slowest 5 % of frames should come in under this, in ms. */
    frameBudgetMs: number;
    /** Smallest text a visitor can read on this screen, CSS px. */
    minTextPx: number;
    /** Smallest target a finger or pointer can hit, CSS px. */
    minTapPx: number;
}

export const PROFILES: Record<"desktop" | "phone", Profile> = {
    desktop: {
        id: "desktop",
        width: 1280,
        height: 720,
        touch: false,
        frameBudgetMs: 20,
        minTextPx: 12,
        // WCAG 2.2 target size, minimum (2.5.8).
        minTapPx: 24,
    },
    phone: {
        id: "phone",
        width: 412,
        height: 839,
        touch: true,
        frameBudgetMs: 34,
        minTextPx: 12,
        // The size phones' own guidelines ask for.
        minTapPx: 44,
    },
};

/**
 * What each finding means and what to do about it. Blocking findings fail
 * the check; warnings are printed and kept in the report.
 */
export const RULES: Record<string, { severity: Severity; fix: string }> = {
    NO_FRAMES: {
        severity: "blocking",
        fix: "The game never drew. Open it in a browser and look at the console.",
    },
    BLANK_SCREEN: {
        severity: "blocking",
        fix: "Every frame was one flat colour. Check that the canvas is sized and the camera looks at the scene.",
    },
    FREEZE: {
        severity: "blocking",
        fix: "The page stopped drawing for over a second. Split long work across frames or move it to a worker.",
    },
    REFERENCE_MISMATCH: {
        severity: "blocking",
        fix: "A named moment no longer looks like its reference. If the change is wanted, run with --update-references and commit the new pictures.",
    },
    PAGE_ERROR: {
        severity: "warning",
        fix: "An error reached the page while playing. Fix it, or catch it where it starts.",
    },
    FLICKER: {
        severity: "warning",
        fix: "Single frames differed from the ones on both sides. Look for z-fighting, a material or light toggling, or a frame drawn before the scene is ready.",
    },
    HITCH: {
        severity: "warning",
        fix: "Frames over 100 ms. Look for loading, shader compiles or garbage collection during play.",
    },
    SLOW_FRAMES: {
        severity: "warning",
        fix: "The slowest frames are over this screen's budget. See the scene profile for what a frame draws.",
    },
    LONG_TASKS: {
        severity: "warning",
        fix: "Script ran for long stretches without letting the page draw or answer input.",
    },
    INPUT_NO_EFFECT: {
        severity: "warning",
        fix: "Nothing on the screen changed while the tester played. Check that the game listens for this screen's input (touch on a phone).",
    },
    TEXT_SMALL: {
        severity: "warning",
        fix: "Text this small is hard to read on this screen. Use the UI kit's text sizes.",
    },
    TEXT_LOW_CONTRAST: {
        severity: "warning",
        fix: "Text and what is behind it are too close in brightness. Darken the backing or lighten the text.",
    },
    TAP_SMALL: {
        severity: "warning",
        fix: "A control smaller than a fingertip. Grow its hit area (padding counts).",
    },
    TAP_COVERED: {
        severity: "warning",
        fix: "Something sits on top of this control, so a tap or click lands on that instead.",
    },
    TAP_OFFSCREEN: {
        severity: "warning",
        fix: "A control is partly off the screen. Keep controls inside the safe area.",
    },
    LEFT_GAME: {
        severity: "warning",
        fix: "An input took the page away from the game. Open outside links in a new tab, or ask the page.",
    },
    AI_REVIEW: {
        severity: "warning",
        fix: "Seen by the AI reviewer in a screenshot. Look at the picture named in the report.",
    },
};

/** A finding with its severity taken from RULES. */
export function finding(
    code: string,
    message: string,
    extra: { profile?: string; at?: number } = {}
): Finding {
    const rule = RULES[code];
    return {
        code,
        severity: rule ? rule.severity : "warning",
        message,
        ...(extra.profile ? { profile: extra.profile } : {}),
        ...(typeof extra.at === "number"
            ? { at: Math.round(extra.at * 10) / 10 }
            : {}),
    };
}

// --- Frames -------------------------------------------------------------

export interface FrameStats {
    frames: number;
    seconds: number;
    fps: number;
    medianMs: number;
    p95Ms: number;
    worstMs: number;
    /** Frames over 100 ms. */
    hitches: number;
    /** Gaps over a second, with when they started (seconds). */
    freezes: Array<{ at: number; ms: number }>;
}

function percentile(sorted: number[], p: number) {
    if (!sorted.length) return 0;
    const i = Math.min(
        sorted.length - 1,
        Math.ceil((p / 100) * sorted.length) - 1
    );
    return sorted[Math.max(0, i)];
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * From the times of the game's animation callbacks (ms, page clock) to
 * frame statistics. `start` drops what came before (loading).
 */
export function frameStats(times: number[], start = 0): FrameStats {
    const t = times.filter((x) => x >= start);
    const gaps: number[] = [];
    const freezes: Array<{ at: number; ms: number }> = [];
    for (let i = 1; i < t.length; i++) {
        const gap = t[i] - t[i - 1];
        gaps.push(gap);
        if (gap > 1000)
            freezes.push({ at: round1(t[i - 1] / 1000), ms: Math.round(gap) });
    }
    const sorted = [...gaps].sort((a, b) => a - b);
    const seconds = t.length > 1 ? (t[t.length - 1] - t[0]) / 1000 : 0;
    return {
        frames: t.length,
        seconds: round1(seconds),
        fps: seconds > 0 ? round1((t.length - 1) / seconds) : 0,
        medianMs: round1(percentile(sorted, 50)),
        p95Ms: round1(percentile(sorted, 95)),
        worstMs: round1(sorted.length ? sorted[sorted.length - 1] : 0),
        hitches: gaps.filter((g) => g > 100).length,
        freezes,
    };
}

export interface PerfInput {
    stats: FrameStats;
    /** Long tasks (> 50 ms) seen after loading: their durations in ms. */
    longTasks: number[];
    /** True when the browser drew without a GPU: times are not a visitor's. */
    software: boolean;
}

/** Freezes, hitches, slow frames and long tasks on one screen. */
export function perfFindings(input: PerfInput, profile: Profile): Finding[] {
    const { stats, longTasks, software } = input;
    const out: Finding[] = [];
    const where = { profile: profile.id };
    const note = software ? " (measured without a GPU)" : "";
    if (stats.frames < 2) {
        out.push(finding("NO_FRAMES", "the game drew no frames", where));
        return out;
    }
    // Without a GPU a heavy frame can take a second; three is a freeze anywhere.
    const freezes = stats.freezes.filter(
        (f) => f.ms > (software ? 3000 : 1000)
    );
    for (const f of freezes.slice(0, 5))
        out.push(
            finding(
                "FREEZE",
                `nothing drawn for ${(f.ms / 1000).toFixed(1)} s`,
                { ...where, at: f.at }
            )
        );
    // Without a GPU every frame is slow; only freezes are about the game.
    if (software) return out;
    if (stats.hitches >= 3)
        out.push(
            finding(
                "HITCH",
                `${stats.hitches} frames over 100 ms${note}`,
                where
            )
        );
    if (stats.p95Ms > profile.frameBudgetMs)
        out.push(
            finding(
                "SLOW_FRAMES",
                `slowest 5 % of frames take ${stats.p95Ms} ms; this screen's budget is ${profile.frameBudgetMs} ms${note}`,
                where
            )
        );
    const long = longTasks.filter((ms) => ms > 200);
    if (long.length)
        out.push(
            finding(
                "LONG_TASKS",
                `${
                    long.length
                } script task(s) over 200 ms, longest ${Math.round(
                    Math.max(...long)
                )} ms${note}`,
                where
            )
        );
    return out;
}

// --- What the screen showed -----------------------------------------------

/** One captured frame, compared with its neighbours (0 = same, 1 = opposite). */
export interface ScreenFrame {
    /** Seconds into the run. */
    at: number;
    /** Mean brightness, 0 to 1. */
    luma: number;
    /** How much the brightness varies across the frame, 0 to 1. */
    spread: number;
    /** Difference from the previous frame. */
    diffPrev: number;
    /** Difference between the previous and the next frame, skipping this one. */
    diffSkip: number;
    /** Difference from the next frame. */
    diffNext: number;
}

/**
 * Single frames that differ from both neighbours while the neighbours match
 * each other: A, B, A. Scene cuts change once and stay changed, so they
 * don't count.
 */
export function flickerEvents(frames: ScreenFrame[], threshold = 0.08) {
    const events: Array<{ at: number; size: number }> = [];
    for (let i = 1; i < frames.length - 1; i++) {
        const f = frames[i];
        if (
            f.diffPrev > threshold &&
            f.diffNext > threshold &&
            f.diffSkip < Math.min(f.diffPrev, f.diffNext) / 3
        )
            events.push({
                at: f.at,
                size: round1(Math.min(f.diffPrev, f.diffNext) * 100) / 100,
            });
    }
    return events;
}

export interface ScreenInput {
    frames: ScreenFrame[];
    /** When the tester was sending input, seconds into the run. */
    inputFrom: number;
    inputTo: number;
}

/** Flicker, a blank screen and input that changed nothing, on one screen. */
export function screenFindings(
    input: ScreenInput,
    profile: Profile
): Finding[] {
    const { frames } = input;
    const out: Finding[] = [];
    const where = { profile: profile.id };
    if (frames.length < 3) return out;
    if (frames.every((f) => f.spread < 0.01))
        out.push(
            finding(
                "BLANK_SCREEN",
                `all ${frames.length} captured frames were one flat colour`,
                where
            )
        );
    const flicker = flickerEvents(frames);
    // One can be a legitimate flash; a pattern is a bug.
    if (flicker.length >= 2)
        out.push(
            finding(
                "FLICKER",
                `${
                    flicker.length
                } single-frame flashes, first at ${flicker[0].at.toFixed(1)} s`,
                { ...where, at: flicker[0].at }
            )
        );
    const during = frames.filter(
        (f) => f.at >= input.inputFrom && f.at <= input.inputTo
    );
    if (
        during.length >= 5 &&
        input.inputTo - input.inputFrom >= 3 &&
        during.every((f) => f.diffPrev < 0.002)
    )
        out.push(
            finding(
                "INPUT_NO_EFFECT",
                `the screen did not change during ${Math.round(
                    input.inputTo - input.inputFrom
                )} s of input`,
                where
            )
        );
    return out;
}

// --- Text and controls ------------------------------------------------------

export type Rgb = [number, number, number];

/** "rgb(1, 2, 3)" or "rgba(1, 2, 3, 0.5)" to channels and alpha. */
export function parseColor(css: string): { rgb: Rgb; alpha: number } | null {
    const m =
        /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)/.exec(
            css || ""
        );
    if (!m) return null;
    let alpha = m[4] === undefined ? 1 : parseFloat(m[4]);
    if (m[4] && m[4].endsWith("%")) alpha /= 100;
    return { rgb: [+m[1], +m[2], +m[3]], alpha };
}

/** `top` laid over `bottom` at `alpha`. */
export function blend(top: Rgb, alpha: number, bottom: Rgb): Rgb {
    return [0, 1, 2].map(
        (i) => top[i] * alpha + bottom[i] * (1 - alpha)
    ) as Rgb;
}

function luminance([r, g, b]: Rgb) {
    const c = [r, g, b].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/** WCAG contrast ratio, 1 to 21. */
export function contrastRatio(a: Rgb, b: Rgb) {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

export interface TextSample {
    text: string;
    /** Font size, CSS px. */
    px: number;
    bold: boolean;
    color: Rgb;
    /** What is behind it: from the page's own backgrounds, or the screen. */
    background: Rgb | null;
}

/** Text too small or too faint to read on this screen. */
export function textFindings(
    samples: TextSample[],
    profile: Profile
): Finding[] {
    const out: Finding[] = [];
    const where = { profile: profile.id };
    const seen = new Set<string>();
    for (const s of samples) {
        const label = s.text.trim().replace(/\s+/g, " ").slice(0, 40);
        if (!label || seen.has(label)) continue;
        if (s.px < profile.minTextPx) {
            seen.add(label);
            out.push(
                finding(
                    "TEXT_SMALL",
                    `"${label}" is ${round1(s.px)} px; ${
                        profile.minTextPx
                    } px is the smallest readable here`,
                    where
                )
            );
            continue;
        }
        if (!s.background) continue;
        const ratio = contrastRatio(s.color, s.background);
        // Large text is 24 px, or 18.66 px bold (WCAG).
        const large = s.px >= 24 || (s.bold && s.px >= 18.66);
        const need = large ? 3 : 4.5;
        if (ratio < need) {
            seen.add(label);
            out.push(
                finding(
                    "TEXT_LOW_CONTRAST",
                    `"${label}" has a contrast of ${ratio.toFixed(
                        1
                    )}:1; it needs ${need}:1`,
                    where
                )
            );
        }
    }
    return out.slice(0, 12);
}

export interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface TapTarget {
    label: string;
    box: Box;
    /** True when a tap at its centre lands on it (or inside it). */
    hit: boolean;
}

/** Controls too small, covered or off the screen. */
export function tapFindings(
    targets: TapTarget[],
    profile: Profile,
    viewport: { width: number; height: number }
): Finding[] {
    const out: Finding[] = [];
    const where = { profile: profile.id };
    const seen = new Set<string>();
    for (const t of targets) {
        // Once per control, however many times it was seen.
        if (seen.has(t.label)) continue;
        seen.add(t.label);
        const name = t.label ? `"${t.label.slice(0, 40)}"` : "a control";
        const { x, y, width, height } = t.box;
        if (
            x + width <= 0 ||
            y + height <= 0 ||
            x >= viewport.width ||
            y >= viewport.height
        )
            continue; // Scrolled away or parked off screen on purpose.
        if (
            x < -0.5 ||
            y < -0.5 ||
            x + width > viewport.width + 0.5 ||
            y + height > viewport.height + 0.5
        )
            out.push(
                finding(
                    "TAP_OFFSCREEN",
                    `${name} is partly off the ${viewport.width} x ${viewport.height} screen`,
                    where
                )
            );
        else if (!t.hit)
            out.push(
                finding(
                    "TAP_COVERED",
                    `${name} is under something else at its centre`,
                    where
                )
            );
        if (Math.min(width, height) < profile.minTapPx)
            out.push(
                finding(
                    "TAP_SMALL",
                    `${name} is ${Math.round(width)} x ${Math.round(
                        height
                    )} px; ${profile.minTapPx} px is the smallest target here`,
                    where
                )
            );
    }
    return out.slice(0, 12);
}

// --- Reference pictures -----------------------------------------------------

export interface ReferenceResult {
    shot: string;
    profile: string;
    /** Share of pixels that differ, 0 to 1; null when there is no reference. */
    changed: number | null;
    tolerance: number;
}

export function referenceFindings(results: ReferenceResult[]): Finding[] {
    return results
        .filter((r) => r.changed !== null && r.changed > r.tolerance)
        .map((r) =>
            finding(
                "REFERENCE_MISMATCH",
                `"${r.shot}" differs from its reference in ${Math.round(
                    (r.changed as number) * 100
                )} % of the picture (allowed ${Math.round(
                    r.tolerance * 100
                )} %)`,
                { profile: r.profile }
            )
        );
}

// --- Input -------------------------------------------------------------------

/**
 * One step of a play script. Positions are fractions of the screen, so the
 * same script plays on the phone and the desktop. `only` keeps a step to
 * one screen.
 */
export type Step = (
    | { wait: number }
    | { key: string }
    | { hold: string; ms: number }
    | { click: [number, number] }
    | { tap: [number, number] }
    | { drag: [[number, number], [number, number]]; ms?: number }
    | { press: string } // a control by its visible text or aria-label
    | { shot: string; tolerance?: number }
    | { explore: number }
) & { only?: "desktop" | "phone" }; // seconds of the tester's own play

export interface PlayScript {
    version: 1;
    /** Played first, on each screen. */
    steps: Step[];
    /** Seconds of the tester's own play after the steps. Default 15. */
    explore?: number;
    /** Same seed, same choices. */
    seed?: number;
    /** Screens to test. Default both. */
    profiles?: Array<"desktop" | "phone">;
    /** Allowed share of changed pixels for every reference. Default 0.05. */
    tolerance?: number;
}

const STEP_KEYS = [
    "wait",
    "key",
    "hold",
    "click",
    "tap",
    "drag",
    "press",
    "shot",
    "explore",
];
const isPoint = (p: unknown) =>
    Array.isArray(p) &&
    p.length === 2 &&
    p.every((n) => typeof n === "number" && n >= 0 && n <= 1);

/** Problems with a play script, as sentences. Empty when it is fine. */
export function validateScript(script: any): string[] {
    const errors: string[] = [];
    if (!script || script.version !== 1) return ['"version" must be 1'];
    if (!Array.isArray(script.steps)) return ['"steps" must be a list'];
    script.steps.forEach((step: any, i: number) => {
        const kinds = Object.keys(step || {}).filter((k) =>
            STEP_KEYS.includes(k)
        );
        const at = `step ${i + 1}`;
        if (kinds.length !== 1)
            return errors.push(
                `${at}: needs exactly one of ${STEP_KEYS.join(", ")}`
            );
        const type = kinds[0];
        const v = step[type];
        if (step.only && step.only !== "desktop" && step.only !== "phone")
            errors.push(`${at}: "only" is desktop or phone`);
        if (
            (type === "wait" || type === "explore") &&
            !(typeof v === "number" && v >= 0 && v <= 600000)
        )
            errors.push(`${at}: ${type} is a number`);
        if (
            (type === "key" ||
                type === "hold" ||
                type === "press" ||
                type === "shot") &&
            (typeof v !== "string" || !v)
        )
            errors.push(`${at}: ${type} is a name`);
        if (
            type === "hold" &&
            !(typeof step.ms === "number" && step.ms > 0 && step.ms <= 60000)
        )
            errors.push(`${at}: hold needs "ms"`);
        if ((type === "click" || type === "tap") && !isPoint(v))
            errors.push(`${at}: ${type} is [x, y], each 0 to 1`);
        if (
            type === "drag" &&
            !(Array.isArray(v) && v.length === 2 && v.every(isPoint))
        )
            errors.push(`${at}: drag is [[x, y], [x, y]]`);
        if (type === "shot" && !/^[a-z0-9][a-z0-9-]{0,40}$/.test(String(v)))
            errors.push(
                `${at}: shot names are lowercase letters, digits and dashes`
            );
    });
    if (
        script.explore !== undefined &&
        !(
            typeof script.explore === "number" &&
            script.explore >= 0 &&
            script.explore <= 600
        )
    )
        errors.push('"explore" is seconds, 0 to 600');
    if (
        script.profiles !== undefined &&
        !(
            Array.isArray(script.profiles) &&
            script.profiles.every((p: any) => p === "desktop" || p === "phone")
        )
    )
        errors.push('"profiles" lists desktop and/or phone');
    return errors;
}

/**
 * A play script from a game's bot (bot.ts) and the keys game.json binds,
 * for games in this repository that have no playtest.json. Waiting for the
 * game's own facts can't be done from outside, so those steps become short
 * waits.
 */
export function scriptFromBot(
    bot: { arrival?: any[]; play?: any[]; query?: string },
    input: Record<string, { keyboard?: string[] }> = {},
    budgetMs = 20000
): PlayScript {
    const steps: Step[] = [];
    let spent = 0;
    const keyFor = (action: string, key?: string) =>
        key || input[action]?.keyboard?.[0] || null;
    const add = (step: Step, ms: number) => {
        if (spent >= budgetMs) return false;
        steps.push(step);
        spent += ms;
        return true;
    };
    const walk = (list: any[], depth = 0): void => {
        for (const s of list || []) {
            if (spent >= budgetMs) return;
            if (typeof s.wait === "number")
                add({ wait: Math.min(s.wait, 5000) }, Math.min(s.wait, 5000));
            else if (s.press) {
                const key = keyFor(s.press, s.key);
                if (key) add({ key }, 100);
            } else if (s.hold) {
                const key = keyFor(s.hold, s.key);
                if (key) add({ hold: key, ms: s.ms }, s.ms);
            } else if (s.until && !s.repeat) add({ wait: 1500 }, 1500);
            else if (s.repeat && depth < 2) {
                const until = Math.min(s.timeoutMs || 10000, budgetMs - spent);
                const before = spent;
                while (spent - before < until && spent < budgetMs) {
                    const was = spent;
                    walk(s.repeat, depth + 1);
                    if (spent === was) break;
                }
            }
        }
    };
    walk(bot.arrival || []);
    if (steps.length) steps.push({ shot: "arrived" });
    walk(bot.play || []);
    steps.push({ shot: "played" });
    return { version: 1, steps, explore: 10 };
}

/** A small seeded random generator (mulberry32): same seed, same run. */
export function random(seed: number) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const LEAVING = /\b(lobby|leave|exit|quit|back|close|log ?out|sign ?out)\b/i;
const MOVE_KEYS = [
    "KeyW",
    "KeyA",
    "KeyS",
    "KeyD",
    "ArrowUp",
    "ArrowLeft",
    "ArrowDown",
    "ArrowRight",
];
const ACTION_KEYS = ["Space", "Enter", "KeyE", "KeyJ", "ShiftLeft"];

/**
 * The tester's next move when it plays on its own: walk, act, try a
 * control it has not tried yet, or touch the world. `controls` is what the
 * screen offers now (labels); `tried` what it already pressed.
 */
export function nextMove(
    next: () => number,
    profile: Profile,
    controls: string[],
    tried: Set<string>
): Step {
    // Ways out of the game are tried last: they end the visit.
    const fresh = controls
        .filter((c) => !tried.has(c))
        .sort((a, b) => Number(LEAVING.test(a)) - Number(LEAVING.test(b)));
    const staying = fresh.filter((c) => !LEAVING.test(c));
    const roll = next();
    const point = (): [number, number] => [
        round2(0.1 + next() * 0.8),
        round2(0.15 + next() * 0.7),
    ];
    if (staying.length && roll < 0.4)
        return { press: staying[Math.floor(next() * staying.length)] };
    if (fresh.length && roll < 0.42) return { press: fresh[0] };
    if (profile.touch) {
        if (roll < 0.55) {
            // A thumb on the lower left, where sticks usually are.
            const from: [number, number] = [
                round2(0.12 + next() * 0.15),
                round2(0.75 + next() * 0.1),
            ];
            const to: [number, number] = [
                clamp01(round2(from[0] + (next() - 0.5) * 0.25)),
                clamp01(round2(from[1] + (next() - 0.5) * 0.15)),
            ];
            return { drag: [from, to], ms: 400 + Math.floor(next() * 1200) };
        }
        if (roll < 0.8) return { tap: point() };
        return { drag: [point(), point()], ms: 300 + Math.floor(next() * 500) };
    }
    if (roll < 0.65)
        return {
            hold: MOVE_KEYS[Math.floor(next() * MOVE_KEYS.length)],
            ms: 300 + Math.floor(next() * 1200),
        };
    if (roll < 0.8)
        return { key: ACTION_KEYS[Math.floor(next() * ACTION_KEYS.length)] };
    if (roll < 0.92) return { click: point() };
    return { drag: [point(), point()], ms: 400 };
}

function round2(n: number) {
    return Math.round(n * 100) / 100;
}
function clamp01(n: number) {
    return Math.max(0, Math.min(1, n));
}

// --- The verdict ---------------------------------------------------------------

export function verdict(findings: Finding[]) {
    const blocking = findings.filter((f) => f.severity === "blocking");
    return {
        status: blocking.length ? ("failed" as const) : ("passed" as const),
        blocking: blocking.length,
        warnings: findings.length - blocking.length,
    };
}
