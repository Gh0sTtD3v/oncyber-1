import {
    FOLLOW_CAMERA_DISTANCE,
    followCameraDistanceFrom,
} from "./followCameraDistance";

test("the follow camera sits 15% closer by default", () => {
    expect(FOLLOW_CAMERA_DISTANCE).toBe(0.85);
    expect(followCameraDistanceFrom(undefined)).toBe(0.85);
    expect(followCameraDistanceFrom("?lobby=1")).toBe(0.85);
});

test("?camdist= tunes the distance within a sane range", () => {
    expect(followCameraDistanceFrom("?camdist=0.7")).toBe(0.7);
    expect(followCameraDistanceFrom("?camdist=1")).toBe(1);
    expect(followCameraDistanceFrom("?camdist=0.1")).toBe(0.4);
    expect(followCameraDistanceFrom("?camdist=3")).toBe(1.2);
    expect(followCameraDistanceFrom("?camdist=abc")).toBe(0.85);
    expect(followCameraDistanceFrom("?camdist=")).toBe(0.85);
});
