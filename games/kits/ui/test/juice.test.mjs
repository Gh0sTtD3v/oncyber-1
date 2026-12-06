import assert from "node:assert/strict";
import { test } from "node:test";
import {
    SPRINGS,
    animate,
    arcPoints,
    bindNumber,
    burst,
    enter,
    fly,
    leave,
    meter,
    pop,
    reducedMotion,
    roll,
    rollValue,
    setState,
    shake,
    springEasing,
    springSamples,
} from "../src/juice.ts";

/** An element as far as these helpers go: text, a style, attributes. */
function element() {
    const attributes = new Map();
    const properties = new Map();
    return {
        textContent: "",
        style: {
            setProperty: (name, value) => properties.set(name, value),
        },
        properties,
        getAttribute: (name) => attributes.get(name) ?? null,
        setAttribute: (name, value) => attributes.set(name, String(value)),
    };
}

test("a spring starts at 0, ends at 1 and takes a time an interface can spend", () => {
    for (const [name, spring] of Object.entries(SPRINGS)) {
        const { values, duration } = springSamples(spring);
        assert.equal(values[0], 0, name);
        assert.equal(values.at(-1), 1, name);
        assert.ok(duration >= 150 && duration <= 1500, `${name} ${duration}`);
        assert.equal(
            duration,
            Math.round(((values.length - 1) * 1000) / 60),
            name
        );
    }
});

test("each named spring moves as it says", () => {
    const peak = (name) => Math.max(...springSamples(SPRINGS[name]).values);
    // A pop overshoots once, a little; a reward bounces; a big thing doesn't.
    assert.ok(peak("pop") > 1.03 && peak("pop") < 1.15, String(peak("pop")));
    assert.ok(peak("bounce") > 1.2, String(peak("bounce")));
    assert.ok(peak("enter") < peak("pop"));
    assert.ok(peak("settle") <= 1.01, String(peak("settle")));
    assert.ok(
        springSamples(SPRINGS.pop).duration <
            springSamples(SPRINGS.bounce).duration
    );
});

test("a spring that never rests is cut off, and still ends at 1", () => {
    const { values, duration } = springSamples({
        stiffness: 400,
        damping: 0.1,
    });
    assert.equal(values.at(-1), 1);
    assert.ok(duration <= 3100, String(duration));
});

test("a spring is a sampled CSS curve where the browser draws one", () => {
    const sampled = springEasing("pop", true);
    assert.match(sampled.easing, /^linear\(0, [\d., ]+, 1\)$/);
    assert.equal(sampled.duration, springSamples(SPRINGS.pop).duration);
    // An older browser gets one overshoot, or none, and no tail to wait for.
    const plain = springEasing("pop", false);
    assert.equal(plain.easing, "cubic-bezier(0.34, 1.56, 0.64, 1)");
    assert.ok(plain.duration < sampled.duration);
    assert.equal(
        springEasing("settle", false).easing,
        "cubic-bezier(0.22, 1, 0.36, 1)"
    );
    // A spring of the game's own works like a named one.
    assert.match(
        springEasing({ stiffness: 200, damping: 30 }, true).easing,
        /^linear\(/
    );
});

test("a count runs fast, then slow, and lands on its value", () => {
    assert.equal(rollValue(0, 10, 0), 0);
    assert.equal(rollValue(0, 10, 1), 10);
    assert.equal(rollValue(0, 10, 2), 10);
    assert.equal(rollValue(4, 4, 0.5), 4);
    assert.ok(rollValue(0, 10, 0.5) > 5, "ahead of a straight line");
    assert.ok(rollValue(0, 10, 0.25) < rollValue(0, 10, 0.5));
    assert.equal(rollValue(10, 0, 1), 0);
});

test("a path bows off the straight line and ends where it should", () => {
    const from = { x: 0, y: 100 };
    const to = { x: 200, y: 100 };
    const points = arcPoints(from, to, 0.25, 8);
    assert.equal(points.length, 9);
    assert.deepEqual(points[0], from);
    assert.deepEqual(points.at(-1), to);
    // Going right, a positive bow lifts the path (y grows downwards).
    assert.ok(points[4].y < 100, String(points[4].y));
    assert.equal(points[4].x, 100);
    assert.ok(arcPoints(from, to, -0.25, 8)[4].y > 100);
    assert.equal(arcPoints(from, to, 0, 8)[4].y, 100);
});

test("a bound number writes only on change and answers a rise", () => {
    const el = element();
    const seen = [];
    const show = bindNumber(el, {
        format: (value) => `${value} caught`,
        onRise: (value, before) => seen.push(["rise", value, before]),
        onFall: (value, before) => seen.push(["fall", value, before]),
    });
    show(0);
    assert.equal(el.textContent, "0 caught");
    assert.deepEqual(seen, [], "the first value arrives quietly");
    el.textContent = "untouched";
    show(0);
    assert.equal(el.textContent, "untouched", "no change, no write");
    show(2);
    show(2);
    show(0);
    assert.equal(el.textContent, "0 caught");
    assert.deepEqual(seen, [
        ["rise", 2, 0],
        ["fall", 0, 2],
    ]);
    // No element: the values still flow.
    assert.doesNotThrow(() => bindNumber(null)(3));
});

test("a meter keeps a share between 0 and 1 in a CSS variable", () => {
    const el = element();
    const set = meter(el);
    set(0.5);
    assert.equal(el.properties.get("--value"), "0.5000");
    set(0.50001);
    assert.equal(el.properties.size, 1, "a change too small to see");
    set(3);
    assert.equal(el.properties.get("--value"), "1.0000");
    set(-1);
    assert.equal(el.properties.get("--value"), "0.0000");
    set(Number.NaN);
    assert.equal(el.properties.get("--value"), "0.0000");
    const named = element();
    meter(named, { property: "--health" })(0.25);
    assert.equal(named.properties.get("--health"), "0.2500");
    assert.doesNotThrow(() => meter(null)(1));
});

test("a state is written once, when it changes", () => {
    const el = element();
    assert.equal(setState(el, "low"), true);
    assert.equal(el.getAttribute("data-state"), "low");
    assert.equal(setState(el, "low"), false);
    assert.equal(setState(el, "last"), true);
    assert.equal(setState(el, "on", "data-light"), true);
    assert.equal(el.getAttribute("data-light"), "on");
    assert.equal(setState(null, "low"), false);
});

/** An element that keeps what it was asked to animate. */
function mover() {
    const motions = [];
    const el = {
        ...element(),
        animate(frames, options) {
            const motion = {
                frames,
                options,
                cancelled: false,
                cancel() {
                    this.cancelled = true;
                },
                finished: Promise.resolve(),
            };
            motions.push(motion);
            return motion;
        },
    };
    return { el, motions };
}

/** Run `body` in a page where every element rests as `style` says. */
async function resting(style, body) {
    const before = globalThis.getComputedStyle;
    globalThis.getComputedStyle = () => style;
    try {
        await body();
    } finally {
        globalThis.getComputedStyle = before;
    }
}

test("a motion is added to where the element rests, and ends there", async () => {
    // A box centred with its own `translate`, a little larger while focused.
    await resting({ translate: "-50% 0px", scale: "1.02" }, async () => {
        const { el, motions } = mover();
        enter(el, { distance: 10 });
        const [fade, arrival] = motions;
        // Only the far end is named: the browser ends on the box's own style.
        assert.deepEqual(fade.frames, [{ offset: 0, opacity: 0 }]);
        assert.deepEqual(arrival.frames, [
            {
                offset: 0,
                translate: "calc(-50% + 0px) calc(0px + 10px)",
                scale: "0.9588 0.9588",
            },
        ]);

        pop(el, { scale: 1.5 });
        assert.equal(arrival.cancelled, true, "a new motion ends the last");
        assert.deepEqual(motions[2].frames, [
            { offset: 0, scale: "1.53 1.53" },
        ]);

        shake(el, { distance: 8 });
        assert.deepEqual(
            motions[3].frames.map((frame) => [frame.offset, frame.translate]),
            [
                [0.2, "calc(-50% + -8px) calc(0px + 0px)"],
                [0.4, "calc(-50% + 8px) calc(0px + 0px)"],
                [0.6, "calc(-50% + -4px) calc(0px + 0px)"],
                [0.8, "calc(-50% + 4px) calc(0px + 0px)"],
            ]
        );

        await leave(el, { to: "above" });
        const going = motions[4];
        assert.deepEqual(going.frames, [
            {
                offset: 1,
                opacity: 0,
                translate: "calc(-50% + 0px) calc(0px + -14px)",
                scale: "0.9894 0.9894",
            },
        ]);
        assert.equal(going.options.fill, "forwards");
        assert.equal(going.cancelled, true, "handed back once it is gone");
    });
});

test("where an element rests is read as the browser writes it", async () => {
    const first = async (style) => {
        const { el, motions } = mover();
        await resting(style, () => enter(el, { from: "left", distance: 6 }));
        return motions[1].frames[0];
    };
    // No place of its own.
    assert.deepEqual(await first({ translate: "none", scale: "none" }), {
        offset: 0,
        translate: "calc(0px + -6px) calc(0px + 0px)",
        scale: "0.94 0.94",
    });
    // One value is x; a space inside calc() is not a break; x and y scales.
    assert.deepEqual(
        await first({ translate: "calc(-50% + 4px) 10px", scale: "2 0.5" }),
        {
            offset: 0,
            translate: "calc(calc(-50% + 4px) + -6px) calc(10px + 0px)",
            scale: "1.88 0.47",
        }
    );
    assert.equal(
        (await first({ translate: "-50%" })).translate,
        "calc(-50% + -6px) calc(0px + 0px)"
    );
});

test("where nothing can move, every helper ends where it should", async () => {
    // Node has no document, no animation and no frame clock.
    assert.equal(reducedMotion(), false);
    const el = element();
    assert.equal(animate(el, { opacity: [0, 1] }), null);
    assert.equal(animate(null, { opacity: [0, 1] }), null);
    assert.equal(pop(el), null);
    await leave(el);
    await fly({ x: 0, y: 0 }, { x: 10, y: 10 });
    await fly(null, null);
    assert.doesNotThrow(() => burst({ x: 0, y: 0 }));
    const stop = roll(el, 12, { format: (value) => `${Math.round(value)}!` });
    assert.equal(el.textContent, "12!", "the count is simply shown");
    assert.doesNotThrow(stop);
    assert.doesNotThrow(() => roll(null, 3));
});

test("a visitor who asked for less motion gets none", async () => {
    const before = globalThis.matchMedia;
    globalThis.matchMedia = (query) => ({
        matches: query.includes("prefers-reduced-motion"),
    });
    try {
        assert.equal(reducedMotion(), true);
        let animated = 0;
        const el = { ...element(), animate: () => animated++ };
        assert.equal(animate(el, { opacity: [0, 1] }), null);
        assert.equal(pop(el), null);
        await leave(el);
        assert.equal(animated, 0);
    } finally {
        globalThis.matchMedia = before;
    }
});
