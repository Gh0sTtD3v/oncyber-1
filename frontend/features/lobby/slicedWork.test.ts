import {
    finishInSlices,
    finishNow,
    SlicedWorkTimeout,
    withDeadline,
    type SlicedWork,
} from "./slicedWork";

function* steps(limit: number, cost: number, clock: { t: number }) {
    for (let i = 0; i < limit; i++) {
        clock.t += cost;
        yield;
    }
    return limit;
}

it("finishes synchronously without pausing", () => {
    const clock = { t: 0 };
    expect(finishNow(steps(5, 1, clock) as SlicedWork<number>)).toBe(5);
    expect(clock.t).toBe(5);
});

it("pauses once a slice uses its allowance", async () => {
    const clock = { t: 0 };
    const pause = jest.fn(async () => {});
    await expect(
        finishInSlices(steps(8, 3, clock), pause, () => clock.t)
    ).resolves.toBe(8);
    // Every 3 ms checkpoint yields to the visible animation.
    expect(pause).toHaveBeenCalledTimes(8);
});

it("never grows loading slices when rendering is slow", async () => {
    const clock = { t: 0 };
    const slices: number[] = [];
    let sliceStart = 0;
    // Each pause resumes on the next 40 ms frame boundary (a 25 Hz display).
    const pause = jest.fn(async () => {
        slices.push(clock.t - sliceStart);
        clock.t = Math.ceil((clock.t + 1) / 40) * 40;
        sliceStart = clock.t;
    });
    await finishInSlices(steps(200, 1, clock), pause, () => clock.t);
    expect(slices[0]).toBe(3);
    expect(Math.max(...slices)).toBe(3);
    expect(slices.slice(2).every((ms) => ms === 3)).toBe(true);
});

it("finishes before its deadline as it would without one", async () => {
    const clock = { t: 0 };
    await expect(
        finishInSlices(
            steps(8, 3, clock),
            async () => {},
            () => clock.t,
            100
        )
    ).resolves.toBe(8);
});

it("abandons work still running past its deadline", async () => {
    const clock = { t: 0 };
    let closed = false;
    function* endless() {
        try {
            for (;;) {
                clock.t += 1;
                yield;
            }
        } finally {
            closed = true;
        }
    }
    const pause = jest.fn(async () => {
        clock.t += 13; // the rest of a 16 ms frame
    });
    await expect(
        finishInSlices(endless() as SlicedWork<void>, pause, () => clock.t, 50)
    ).rejects.toBeInstanceOf(SlicedWorkTimeout);
    // Stopped at the first checkpoint past the deadline, generator closed.
    expect(clock.t).toBeGreaterThanOrEqual(50);
    expect(clock.t).toBeLessThan(50 + 16);
    expect(closed).toBe(true);
});

it("passes work through before its deadline", () => {
    const clock = { t: 0 };
    expect(
        finishNow(withDeadline(steps(5, 1, clock), 100, () => clock.t))
    ).toBe(5);
});

it("abandons delegated work past its deadline", () => {
    const clock = { t: 0 };
    let closed = false;
    function* endless() {
        try {
            for (;;) {
                clock.t += 10;
                yield;
            }
        } finally {
            closed = true;
        }
    }
    expect(() =>
        finishNow(
            withDeadline(endless() as SlicedWork<void>, 35, () => clock.t)
        )
    ).toThrow(SlicedWorkTimeout);
    expect(clock.t).toBe(40);
    expect(closed).toBe(true);
});
