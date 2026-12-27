jest.mock("@components/_3DExhibit-v2/three/constants", () => ({
    MINIMUM_MIX_RATIO: 2 / 9,
}));


import { GUIDE_GHOST_SCALE, scaledAvatarValue } from "./guideGhostSize";

const height = (value: number, min: number) => min + (1 - min) * value;

test("the guide stands at Studio's Size 63", () => {
    expect(GUIDE_GHOST_SCALE).toBeCloseTo(63 / 50);
});

test("makes a player avatar the asked number of times as tall", () => {
    const min = 2 / 9;
    const value = scaledAvatarValue(0.517, 1.26, min);
    expect(height(value, min) / height(0.517, min)).toBeCloseTo(1.26);
});

test("a factor of 1 keeps the size", () => {
    expect(scaledAvatarValue(0.4, 1, 0.2)).toBeCloseTo(0.4);
});
