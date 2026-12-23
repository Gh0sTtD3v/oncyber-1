import {
    createResolutionGovernor,
    createSharpenGate,
    defaultQuality,
    MAX_FRAME_GAP_MS,
    ARRIVAL_GRACE_MS,
    DESKTOP_ARRIVAL_GRACE_MS,
    arrivalGraceMs,
} from "./frameBudget";

const feed = (gate, frameMs, count) => {
    let verdict;
    for (let i = 0; i < count; i++) verdict = gate.observe(frameMs);
    return verdict;
};

describe("sharpen gate", () => {
    test.each([
        ["60 fps", 16.7, "good"],
        ["50 fps", 20, "good"],
        ["40 fps", 25, "poor"],
    ])("%s after settling is %s", (_label, frameMs, expected) => {
        const gate = createSharpenGate({ settleMs: 1000, windowMs: 2000 });
        // Settling: no verdict before 1 s of frames plus a 2 s window.
        expect(feed(gate, frameMs, Math.floor(2900 / frameMs))).toBe("wait");
        expect(feed(gate, frameMs, 200)).toBe(expected);
    });

    test("settling frames do not count, however slow", () => {
        const gate = createSharpenGate({ settleMs: 1000, windowMs: 1000 });
        feed(gate, 200, 5); // shader compiles, first artworks
        expect(feed(gate, 16, 70)).toBe("good");
    });

    test("too many long frames is poor even with a good average", () => {
        const gate = createSharpenGate({ settleMs: 0, windowMs: 1000 });
        let verdict;
        for (let i = 0; i < 100 && verdict !== "poor"; i++)
            verdict = gate.observe(i % 10 === 0 ? 60 : 10);
        expect(verdict).toBe("poor");
    });

    test("pauses and hidden-tab gaps are not frames", () => {
        const gate = createSharpenGate({ settleMs: 0, windowMs: 1000 });
        expect(feed(gate, MAX_FRAME_GAP_MS + 1, 50)).toBe("wait");
        expect(feed(gate, 0, 50)).toBe("wait");
        expect(feed(gate, 16, 70)).toBe("good");
    });

    test("decides once", () => {
        const gate = createSharpenGate({ settleMs: 0, windowMs: 100 });
        expect(feed(gate, 30, 10)).toBe("poor");
        expect(feed(gate, 10, 100)).toBe("poor");
        expect(gate.verdict).toBe("poor");
    });
});

describe("default quality", () => {
    test.each([
        [{ isMobile: true, gpuTier: "low" }, "medium"],
        [{ isMobile: false, gpuTier: "low" }, "medium"],
        [{ isMobile: false, gpuTier: "mid" }, "high"],
        [{ isMobile: false, gpuTier: "high" }, "high"],
    ])("%j starts at %s", (device, expected) => {
        expect(defaultQuality(device)).toBe(expected);
    });
});

describe("resolution governor", () => {
    // Feeds whole windows of one frame time; returns every change.
    const run = (governor, frameMs, windows, windowMs = 2000) => {
        const changes = [];
        const frames = Math.ceil(windowMs / frameMs);
        for (let w = 0; w < windows; w++)
            for (let i = 0; i < frames; i++) {
                const scale = governor.observe(frameMs);
                if (scale != null) changes.push(scale);
            }
        return changes;
    };

    test("a steady 60 fps never changes anything", () => {
        expect(run(createResolutionGovernor({ graceMs: 0 }), 16.7, 30)).toEqual(
            []
        );
    });

    test("a browser's steady 30 fps cap on low battery is not slow", () => {
        const capped = createResolutionGovernor({
            graceMs: 0,
            browserCapped: () => true,
        });
        expect(run(capped, 33.4, 6)).toEqual([]);
        expect(run(capped, 36, 6)).toEqual([]);
        // Plugged in, the same frames are a slow device.
        const plugged = createResolutionGovernor({ graceMs: 0 });
        expect(run(plugged, 34, 2)).toEqual([0.9]);
        // Slower than the cap still counts while capped.
        expect(
            run(
                createResolutionGovernor({
                    graceMs: 0,
                    browserCapped: () => true,
                }),
                45,
                2
            )
        ).toEqual([0.9]);
    });

    test("one slow window is not enough (a hitch, an artwork upload)", () => {
        const governor = createResolutionGovernor({ graceMs: 0 });
        expect(run(governor, 40, 1)).toEqual([]);
        expect(run(governor, 16.7, 1)).toEqual([]);
        expect(run(governor, 40, 1)).toEqual([]);
        expect(governor.scale).toBe(1);
    });

    test("sustained slow frames step down, measuring each new size", () => {
        const governor = createResolutionGovernor({ graceMs: 0 });
        // Two slow windows, a step; one ignored window; two more, a step.
        expect(run(governor, 40, 2)).toEqual([0.9]);
        expect(run(governor, 40, 1)).toEqual([]);
        expect(run(governor, 40, 2)).toEqual([0.8]);
    });

    test("never below LOW's size: 0.6 of HIGH, 0.75 of MEDIUM", () => {
        const high = createResolutionGovernor({ graceMs: 0, quality: "high" });
        expect(run(high, 50, 60)).toEqual([0.9, 0.8, 0.7, 0.6]);
        const medium = createResolutionGovernor({
            graceMs: 0,
            quality: "medium",
        });
        // 0.8 x 0.75 = 0.6, the LOW multiplier.
        expect(run(medium, 50, 60)).toEqual([0.9, 0.8, 0.75]);
        const low = createResolutionGovernor({ graceMs: 0, quality: "low" });
        expect(run(low, 50, 60)).toEqual([]);
    });

    test("recovers only after long, clearly fast stretches", () => {
        const governor = createResolutionGovernor({ graceMs: 0 });
        run(governor, 40, 2);
        expect(governor.scale).toBe(0.9);
        // 60 Hz frames are never "clearly fast": it stays down.
        expect(run(governor, 16.7, 20)).toEqual([]);
        // 120 Hz frames for five windows (after the ignored one) step up.
        expect(run(governor, 8, 6)).toEqual([1]);
    });

    test("under a 60 fps cap, holding 60 recovers the full size", () => {
        const governor = createResolutionGovernor({ graceMs: 0, capFps: 60 });
        // A slow arrival steps down twice.
        expect(run(governor, 40, 5)).toEqual([0.9, 0.8]);
        // Capped frames can never be 8 ms: holding the cap is fast.
        expect(run(governor, 16.7, 13)).toEqual([0.9, 1]);
    });

    test("a step up that turns slow again is not retried", () => {
        const governor = createResolutionGovernor({ graceMs: 0, capFps: 60 });
        run(governor, 40, 2);
        expect(run(governor, 16.7, 6)).toEqual([1]);
        // The full size is too heavy: back down, and it stays there.
        expect(run(governor, 40, 3)).toEqual([0.9]);
        expect(run(governor, 16.7, 30)).toEqual([]);
        expect(governor.scale).toBe(0.9);
    });

    test("a cap slower than the budget is not a slow device", () => {
        const governor = createResolutionGovernor({ graceMs: 0, capFps: 30 });
        expect(run(governor, 33.4, 20)).toEqual([]);
        expect(run(governor, 60, 2)).toEqual([0.9]);
    });

    test("pauses and stalls are not frames", () => {
        const governor = createResolutionGovernor({ graceMs: 0 });
        expect(run(governor, MAX_FRAME_GAP_MS + 1, 10)).toEqual([]);
        expect(governor.scale).toBe(1);
    });
});

describe("arrival", () => {
    test("frames in the first seconds are not counted: arrival is slow on any device", () => {
        const governor = createResolutionGovernor();
        // Six seconds of 20 fps, as a framed world gets under the page's
        // cover, then 60 fps.
        const steps = [];
        for (let i = 0; i < 120; i++) {
            const scale = governor.observe(50);
            if (scale != null) steps.push(scale);
        }
        for (let i = 0; i < 600; i++) {
            const scale = governor.observe(16.7);
            if (scale != null) steps.push(scale);
        }
        expect(steps).toEqual([]);
    });

    test("after them, a slow device still steps down", () => {
        const governor = createResolutionGovernor();
        const steps = [];
        for (let i = 0; i < 400; i++) {
            const scale = governor.observe(50);
            if (scale != null) steps.push(scale);
        }
        expect(steps.length).toBeGreaterThan(0);
    });
});

describe("arrivalGraceMs", () => {
    test("desktops wait longer than phones before judging frames", () => {
        expect(arrivalGraceMs({ isMobile: true })).toBe(ARRIVAL_GRACE_MS);
        expect(arrivalGraceMs()).toBe(DESKTOP_ARRIVAL_GRACE_MS);
        expect(DESKTOP_ARRIVAL_GRACE_MS).toBeGreaterThan(ARRIVAL_GRACE_MS);
    });

    test("a slow first 10 s on desktop does not lower the resolution", () => {
        const governor = createResolutionGovernor({
            graceMs: arrivalGraceMs(),
        });
        const changes = [];
        // 10 s at 20 fps (a cold start), then a steady 60 fps.
        for (let t = 0; t < 10000; t += 50) {
            const scale = governor.observe(50);
            if (scale != null) changes.push(scale);
        }
        for (let t = 0; t < 20000; t += 16.7) {
            const scale = governor.observe(16.7);
            if (scale != null) changes.push(scale);
        }
        expect(changes).toEqual([]);
        expect(governor.scale).toBe(1);
    });

    test("the same start on a phone still steps down", () => {
        const governor = createResolutionGovernor({
            graceMs: arrivalGraceMs({ isMobile: true }),
        });
        for (let t = 0; t < 12000; t += 50) governor.observe(50);
        expect(governor.scale).toBeLessThan(1);
    });
});
