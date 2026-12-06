/** @jest-environment node */
import { HARBOUR_SWELL, maxWaveHeight, waveHeight, type Wave } from "./waves";

test("one wave is a sine travelling along its direction", () => {
    const wave: Wave = { angle: 0, length: 20, amplitude: 0.5, speed: 4 };
    expect(waveHeight([wave], 0, 0, 0)).toBeCloseTo(0, 6);
    expect(waveHeight([wave], 5, 0, 0)).toBeCloseTo(0.5, 6); // crest
    expect(waveHeight([wave], 5, 123, 0)).toBeCloseTo(0.5, 6); // same along z
    // one second later the crest has moved 4 units along +x
    expect(waveHeight([wave], 9, 0, 1)).toBeCloseTo(0.5, 6);
});

test("the harbour swell stays within its amplitudes and is calm enough", () => {
    const peak = maxWaveHeight(HARBOUR_SWELL);
    expect(peak).toBeLessThan(0.6);
    for (let i = 0; i < 500; i++) {
        const height = waveHeight(HARBOUR_SWELL, i * 3.7, -i * 1.3, i * 0.21);
        expect(Math.abs(height)).toBeLessThanOrEqual(peak + 1e-9);
    }
});
