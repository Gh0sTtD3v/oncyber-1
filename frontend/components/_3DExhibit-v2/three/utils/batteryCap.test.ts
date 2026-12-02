import { isLowBatteryCap } from "./batteryCap";

test("only unplugged and at 20% or less", () => {
    expect(isLowBatteryCap(null)).toBe(false);
    expect(isLowBatteryCap({ charging: false, level: 0.12 })).toBe(true);
    expect(isLowBatteryCap({ charging: true, level: 0.12 })).toBe(false);
    expect(isLowBatteryCap({ charging: false, level: 0.5 })).toBe(false);
});
