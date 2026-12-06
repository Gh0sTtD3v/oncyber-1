// Motion and feedback for a game's interface: what makes it feel alive.
//
// A game's interface answers the visitor. A number that changes pops, a
// card arrives on a spring, a catch throws sparks, a bar drains as the
// value it shows drains. These helpers are those answers, with no
// dependencies and no framework: each takes an element the game already
// has. Nothing here draws the interface; the look is the game's own
// (docs/games/interface.md).
//
// Every helper does nothing, or jumps to its end, for a visitor who asked
// for less motion, and where there is no document (a test, a server).

/** A damped spring: stiffer is faster, less damping bounces more. */
export type Spring = { stiffness?: number; damping?: number; mass?: number };

/** The kit's springs, by what they are for. */
export const SPRINGS = {
    /** A value changed, a button let go: quick, one small overshoot. */
    pop: { stiffness: 520, damping: 28 },
    /** A card or a row arriving: lands softly, barely overshoots. */
    enter: { stiffness: 230, damping: 21 },
    /** A reward: playful, bounces twice. */
    bounce: { stiffness: 300, damping: 12 },
    /** Slow and soft, for big things. */
    settle: { stiffness: 120, damping: 20 },
} satisfies Record<string, Spring>;

export type SpringName = keyof typeof SPRINGS;

const springOf = (spring: Spring | SpringName | undefined): Spring =>
    typeof spring === "string" ? SPRINGS[spring] : spring ?? SPRINGS.pop;

/**
 * A spring from 0 to 1, sampled every `step` seconds until it rests: the
 * values, and how long it took in milliseconds.
 */
export function springSamples(
    spring: Spring = {},
    step = 1 / 60
): { values: number[]; duration: number } {
    const stiffness = Math.max(1, spring.stiffness ?? 170);
    const damping = Math.max(0.1, spring.damping ?? 14);
    const mass = Math.max(0.01, spring.mass ?? 1);
    const dt = 1 / 2000;
    const values = [0];
    let position = 0;
    let velocity = 0;
    let time = 0;
    let next = step;
    // Three seconds is a long time for an interface: stop there.
    while (time < 3) {
        const force = -stiffness * (position - 1) - damping * velocity;
        velocity += (force / mass) * dt;
        position += velocity * dt;
        time += dt;
        if (time + 1e-9 >= next) {
            next += step;
            // Close enough that the eye sees it at rest.
            const resting =
                Math.abs(position - 1) < 0.004 && Math.abs(velocity) < 0.04;
            values.push(resting ? 1 : Math.round(position * 1000) / 1000);
            if (resting) break;
        }
    }
    if (values[values.length - 1] !== 1) values.push(1);
    return { values, duration: Math.round((values.length - 1) * step * 1000) };
}

/** True where CSS can draw a sampled curve (`linear()`). */
export function hasLinearEasing(): boolean {
    try {
        return (
            typeof CSS !== "undefined" &&
            CSS.supports("animation-timing-function", "linear(0, 1)")
        );
    } catch {
        return false;
    }
}

/**
 * A spring as a CSS easing and its duration. Where the browser can't draw a
 * sampled curve, the nearest curve it can: one overshoot, or none.
 */
export function springEasing(
    spring: Spring | SpringName = "pop",
    sampled = hasLinearEasing()
): { easing: string; duration: number } {
    const chosen = springOf(spring);
    const { values, duration } = springSamples(chosen);
    if (sampled) return { easing: `linear(${values.join(", ")})`, duration };
    const overshoots = values.some((value) => value > 1.005);
    return {
        easing: overshoots
            ? "cubic-bezier(0.34, 1.56, 0.64, 1)"
            : "cubic-bezier(0.22, 1, 0.36, 1)",
        // The stand-in has no tail to wait for.
        duration: Math.round(duration * 0.6),
    };
}

/** True when the visitor asked for less motion. */
export function reducedMotion(): boolean {
    try {
        return (
            typeof matchMedia === "function" &&
            matchMedia("(prefers-reduced-motion: reduce)").matches
        );
    } catch {
        return false;
    }
}

type Target = Element | null | undefined;

export type AnimateOptions = {
    /** A spring gives the curve and the duration. */
    spring?: Spring | SpringName;
    duration?: number;
    delay?: number;
    easing?: string;
    fill?: FillMode;
};

/**
 * Animate an element to where it already rests. `keyframes` end on the
 * element's own style, so skipping the animation (less motion asked for, an
 * old browser, no element) leaves everything where it belongs. Use the
 * single properties `translate`, `scale` and `rotate`: they add to a
 * `transform` the layout already uses. Leave the resting end out (one
 * keyframe, at `offset: 0`) and the browser ends on the element's own
 * style, whatever it is.
 */
export function animate(
    el: Target,
    keyframes: Keyframe[] | PropertyIndexedKeyframes,
    options: AnimateOptions = {}
): Animation | null {
    if (!el || typeof el.animate !== "function" || reducedMotion()) return null;
    const spring =
        options.spring !== undefined || options.duration === undefined
            ? springEasing(options.spring ?? "pop")
            : null;
    try {
        return el.animate(keyframes, {
            duration: options.duration ?? spring?.duration ?? 300,
            easing: options.easing ?? spring?.easing ?? "ease-out",
            delay: options.delay ?? 0,
            // Before a delayed start the element holds its first frame.
            fill: options.fill ?? "backwards",
        });
    } catch {
        return null;
    }
}

/**
 * Where an element rests: its own `translate` and `scale`. A motion is
 * added to these, so a box centred with `translate: -50% 0` stays centred
 * while it moves, and a focused row keeps the size its state gives it.
 */
type Rest = { x: string; y: string; sx: number; sy: number };

const AT_REST: Rest = { x: "0px", y: "0px", sx: 1, sy: 1 };

function restOf(el: Element): Rest {
    try {
        const style = getComputedStyle(el);
        // "none", "-50%", "-50% 0px": a space inside calc() is no break.
        const parts = (value: string | undefined) =>
            !value || value === "none"
                ? []
                : value.trim().split(/\s+(?![^()]*\))/);
        const [x = "0px", y = "0px"] = parts(style.translate);
        const [sx = "1", sy = sx] = parts(style.scale);
        return { x, y, sx: Number(sx) || 1, sy: Number(sy) || 1 };
    } catch {
        return AT_REST;
    }
}

const moved = (rest: Rest, dx: number, dy: number) =>
    `calc(${rest.x} + ${dx}px) calc(${rest.y} + ${dy}px)`;

const scaled = (rest: Rest, by: number) =>
    `${+(rest.sx * by).toFixed(4)} ${+(rest.sy * by).toFixed(4)}`;

// The motion each element is in. A new one ends it first, so it is
// measured from where the element rests, not from the middle of the last.
const moving = new WeakMap<Element, Animation>();

/**
 * Move an element away from where it rests, or back to it. `far` gives
 * the keyframes of the far end only: the resting end is left to the
 * browser, which ends on the element's own style.
 */
function move(
    el: Target,
    far: (rest: Rest) => Keyframe[],
    options: AnimateOptions
): Animation | null {
    if (!el) return null;
    try {
        moving.get(el)?.cancel();
    } catch {
        // Already over.
    }
    moving.delete(el);
    const motion = animate(el, far(restOf(el)), options);
    if (motion) moving.set(el, motion);
    return motion;
}

/** A value changed: the element jumps out and springs back. */
export function pop(
    el: Target,
    { scale = 1.35, spring = "pop" as Spring | SpringName } = {}
) {
    return move(el, (rest) => [{ offset: 0, scale: scaled(rest, scale) }], {
        spring,
    });
}

/** No, or danger: a short sideways shake. */
export function shake(el: Target, { distance = 7, duration = 340 } = {}) {
    const d = distance;
    return move(
        el,
        (rest) =>
            [-d, d, -d / 2, d / 2].map((dx, index) => ({
                offset: (index + 1) / 5,
                translate: moved(rest, dx, 0),
            })),
        { duration, easing: "ease-out" }
    );
}

export type EnterOptions = {
    /** Where it comes from. `scale` grows in place. */
    from?: "below" | "above" | "left" | "right" | "scale";
    distance?: number;
    scale?: number;
    delay?: number;
    spring?: Spring | SpringName;
};

/** How far away `distance` is, on the side a motion names. */
const AWAY = {
    below: [0, 1],
    above: [0, -1],
    left: [-1, 0],
    right: [1, 0],
    scale: [0, 0],
} as const;

/** Something arrives: it fades in at once and lands on a spring. */
export function enter(el: Target, options: EnterOptions = {}) {
    const {
        from = "below",
        distance = 18,
        delay = 0,
        spring = "enter",
    } = options;
    const scale = options.scale ?? (from === "scale" ? 0.6 : 0.94);
    const [x, y] = AWAY[from];
    animate(el, [{ offset: 0, opacity: 0 }], {
        duration: 140,
        delay,
        easing: "linear",
    });
    return move(
        el,
        (rest) => [
            {
                offset: 0,
                translate: moved(rest, x * distance, y * distance),
                scale: scaled(rest, scale),
            },
        ],
        { spring, delay }
    );
}

/**
 * Something goes: it slides and fades away. Resolves when it is gone, so
 * the game can hide it then; at once where nothing moves.
 */
export function leave(
    el: Target,
    {
        to = "below" as "below" | "above" | "left" | "right" | "scale",
        distance = 14,
        duration = 160,
    } = {}
): Promise<void> {
    const [x, y] = AWAY[to];
    const going = move(
        el,
        (rest) => [
            {
                offset: 1,
                opacity: 0,
                translate: moved(rest, x * distance, y * distance),
                scale: scaled(rest, to === "scale" ? 0.8 : 0.97),
            },
        ],
        { duration, easing: "ease-in", fill: "forwards" }
    );
    if (!going) return Promise.resolve();
    return going.finished.then(
        // Its last frame held it hidden; hand the element back as it was.
        () => going.cancel(),
        () => undefined
    );
}

/** A list arrives one after another, `each` milliseconds apart. */
export function stagger(
    els: Iterable<Target>,
    { each = 45, delay = 0, ...rest }: EnterOptions & { each?: number } = {}
) {
    let index = 0;
    for (const el of els) enter(el, { ...rest, delay: delay + index++ * each });
}

/** Where a count is `t` (0 to 1) of the way from `from` to `to`: fast, then slow. */
export function rollValue(from: number, to: number, t: number): number {
    const at = Math.max(0, Math.min(1, t));
    return from + (to - from) * (1 - Math.pow(1 - at, 3));
}

export type RollOptions = {
    from?: number;
    duration?: number;
    format?: (value: number) => string;
    /** Each time the shown text changes. */
    onStep?: (value: number) => void;
};

/**
 * Count an element's text up (or down) to `to`. Returns a way to stop it,
 * which leaves the final value shown.
 */
export function roll(el: Target, to: number, options: RollOptions = {}) {
    const format = options.format ?? ((value) => String(Math.round(value)));
    const duration = options.duration ?? 700;
    const from = options.from ?? 0;
    const finish = () => {
        if (el) el.textContent = format(to);
    };
    if (
        !el ||
        duration <= 0 ||
        from === to ||
        reducedMotion() ||
        typeof requestAnimationFrame !== "function"
    ) {
        finish();
        return finish;
    }
    let frame = 0;
    let shown = format(from);
    let begun = 0;
    el.textContent = shown;
    const step = (now: number) => {
        begun ||= now;
        const t = (now - begun) / duration;
        if (t >= 1) {
            finish();
            if (shown !== format(to)) options.onStep?.(to);
            return;
        }
        const value = rollValue(from, to, t);
        const text = format(value);
        if (text !== shown) {
            shown = text;
            el.textContent = text;
            options.onStep?.(value);
        }
        frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
        cancelAnimationFrame(frame);
        finish();
    };
}

export type BindOptions = {
    format?: (value: number) => string;
    /** How far the text jumps when the value grows; 0 for none. */
    pop?: number;
    onRise?: (value: number, before: number) => void;
    onFall?: (value: number, before: number) => void;
};

/**
 * Bind a number to an element. Call the returned function with the value
 * as often as you like (every frame is fine): the text changes only when
 * the value does, and a rise answers with a pop and `onRise`. The first
 * value arrives quietly.
 */
export function bindNumber(el: Target, options: BindOptions = {}) {
    const format = options.format ?? String;
    const punch = options.pop ?? 1.35;
    let last: number | null = null;
    return (value: number) => {
        if (value === last) return;
        const before = last;
        last = value;
        if (el) el.textContent = format(value);
        if (before === null) return;
        if (value > before) {
            if (punch) pop(el, { scale: punch });
            options.onRise?.(value, before);
        } else options.onFall?.(value, before);
    };
}

/**
 * Bind a share (0 to 1) to a CSS variable on an element, for a bar, a ring
 * or a dial the game's own CSS draws from it:
 * `stroke-dashoffset: calc(100 * (1 - var(--value)))`.
 */
export function meter(el: Target, { property = "--value" } = {}) {
    let last = Number.NaN;
    return (share: number) => {
        const value = Math.max(0, Math.min(1, Number(share) || 0));
        if (Math.abs(value - last) < 0.0005) return;
        last = value;
        (el as HTMLElement | null)?.style?.setProperty(
            property,
            value.toFixed(4)
        );
    };
}

/**
 * Put an element in a named state (`data-state="low"`), written only when
 * it changes so the CSS that draws the state starts once. True when it
 * changed.
 */
export function setState(el: Target, state: string, attribute = "data-state") {
    if (!el || el.getAttribute(attribute) === state) return false;
    el.setAttribute(attribute, state);
    return true;
}

/** A point of the window, in CSS pixels. */
export type Point = { x: number; y: number };

/** The middle of an element; null when it is not laid out. */
function middle(at: Element | Point): Point | null {
    if (!("getBoundingClientRect" in at)) return at;
    const box = at.getBoundingClientRect();
    if (!box.width && !box.height) return null;
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

export type BurstOptions = {
    count?: number;
    colors?: string[];
    /** How far the pieces fly, in pixels. */
    distance?: number;
    /** The size of a piece, in pixels. */
    size?: number;
    duration?: number;
    /** `spark` is a four-pointed star. */
    shape?: "dot" | "spark" | "square";
    /** How much the pieces rise before they fall, in pixels. */
    lift?: number;
};

const SPARK =
    "polygon(50% 0, 62% 38%, 100% 50%, 62% 62%, 50% 100%, 38% 62%, 0 50%, 38% 38%)";

function burstLayer(): HTMLElement {
    const found = document.querySelector<HTMLElement>("[data-juice-layer]");
    if (found) return found;
    const layer = document.createElement("div");
    layer.setAttribute("data-juice-layer", "");
    layer.setAttribute("aria-hidden", "true");
    layer.style.cssText =
        "position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:2147483000";
    document.body.append(layer);
    return layer;
}

/**
 * Something good happened here: pieces fly out of an element (or a point
 * of the window) and are gone. Nothing is left in the page.
 */
export function burst(
    at: Element | Point | null | undefined,
    options: BurstOptions = {}
) {
    if (!at || typeof document === "undefined" || reducedMotion()) return;
    const {
        count = 10,
        colors = ["#ffffff"],
        distance = 56,
        size = 8,
        duration = 640,
        shape = "dot",
        lift = 14,
    } = options;
    const origin = middle(at);
    if (!origin) return;
    const layer = burstLayer();
    const turn = Math.random() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
        const piece = document.createElement("i");
        const angle = turn + (i / count) * Math.PI * 2 + Math.random() * 0.5;
        const reach = distance * (0.55 + Math.random() * 0.6);
        const px = size * (0.6 + Math.random() * 0.8);
        const dx = Math.cos(angle) * reach;
        const dy = Math.sin(angle) * reach - lift;
        piece.style.cssText = `position:absolute;left:${
            origin.x - px / 2
        }px;top:${
            origin.y - px / 2
        }px;width:${px}px;height:${px}px;background:${
            colors[i % colors.length]
        };will-change:transform,opacity;${
            shape === "dot"
                ? "border-radius:50%"
                : shape === "spark"
                ? `clip-path:${SPARK}`
                : "border-radius:2px"
        }`;
        layer.append(piece);
        if (typeof piece.animate !== "function") {
            piece.remove();
            continue;
        }
        const flight = piece.animate(
            [
                { transform: "translate(0, 0) scale(0.4)", opacity: 1 },
                {
                    transform: `translate(${dx}px, ${dy}px) scale(1)`,
                    opacity: 1,
                    offset: 0.55,
                },
                {
                    transform: `translate(${dx * 1.12}px, ${
                        dy * 1.12 + lift * 1.6
                    }px) scale(0)`,
                    opacity: 0,
                },
            ],
            {
                duration: duration * (0.8 + Math.random() * 0.4),
                easing: "cubic-bezier(0.15, 0.8, 0.3, 1)",
            }
        );
        const done = () => piece.remove();
        flight.onfinish = done;
        flight.oncancel = done;
    }
}

/**
 * The points of a bowed path from `from` to `to`: `arc` is how far it
 * bows, as a share of the distance (negative bows the other way).
 */
export function arcPoints(from: Point, to: Point, arc = 0.3, steps = 12) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    // The bow's peak: off the middle, at a right angle to the way there.
    const peak = {
        x: from.x + dx / 2 + dy * arc,
        y: from.y + dy / 2 - dx * arc,
    };
    const points: Point[] = [];
    for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const a = (1 - t) * (1 - t);
        const b = 2 * (1 - t) * t;
        const c = t * t;
        points.push({
            x: a * from.x + b * peak.x + c * to.x,
            y: a * from.y + b * peak.y + c * to.y,
        });
    }
    return points;
}

export type FlyOptions = {
    /** What flies. A small glowing dot of `color` when none is given. */
    node?: HTMLElement;
    color?: string;
    size?: number;
    duration?: number;
    /** How far the path bows, as a share of the distance. */
    arc?: number;
};

/**
 * Something won in the world flies to its counter: from an element or a
 * point of the window to another. Resolves when it lands, so the counter
 * changes on arrival; at once where nothing can fly (less motion asked
 * for, nothing to fly to).
 *
 *     await fly(whereItWasCaught, counterIcon);
 *     setCount(value);
 */
export function fly(
    from: Element | Point | null | undefined,
    to: Element | Point | null | undefined,
    options: FlyOptions = {}
): Promise<void> {
    const start = from && middle(from);
    const end = to && middle(to);
    if (!start || !end || typeof document === "undefined" || reducedMotion())
        return Promise.resolve();
    const {
        color = "#ffffff",
        size = 14,
        duration = 460,
        arc = 0.28,
    } = options;
    const node = options.node ?? document.createElement("i");
    if (!options.node)
        node.style.cssText = `width:${size}px;height:${size}px;border-radius:50%;background:${color};box-shadow:0 0 ${size}px ${
            size / 3
        }px ${color}`;
    node.style.position = "absolute";
    node.style.left = "0";
    node.style.top = "0";
    node.style.willChange = "transform";
    burstLayer().append(node);
    if (typeof node.animate !== "function") {
        node.remove();
        return Promise.resolve();
    }
    const half = (options.node ? node.offsetWidth : size) / 2;
    const points = arcPoints(start, end, arc);
    const flight = node.animate(
        points.map((point, index) => ({
            transform: `translate(${point.x - half}px, ${
                point.y - half
            }px) scale(${
                index === 0 ? 0.6 : 1 - (index / points.length) * 0.35
            })`,
        })),
        // Slow off the mark, fast into the counter.
        { duration, easing: "cubic-bezier(0.5, 0, 0.9, 0.6)" }
    );
    return flight.finished.then(
        () => node.remove(),
        () => node.remove()
    );
}

/**
 * Give the game's own CSS the kit's springs: `--juice-pop`, `--juice-enter`,
 * `--juice-bounce` and `--juice-settle` (easings) and `--juice-pop-ms` and
 * so on (their durations), on `root`. A hover or a press drawn in CSS then
 * moves like everything these helpers move:
 * `transition: scale var(--juice-pop-ms) var(--juice-pop)`.
 */
export function installSprings(
    root: Target = globalThis.document?.documentElement
) {
    const style = (root as HTMLElement | null | undefined)?.style;
    if (!style) return;
    for (const name of Object.keys(SPRINGS) as SpringName[]) {
        const { easing, duration } = springEasing(name);
        style.setProperty(`--juice-${name}`, easing);
        style.setProperty(`--juice-${name}-ms`, `${duration}ms`);
    }
}
