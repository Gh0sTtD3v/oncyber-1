import {
    DEFAULT_SAMPLES,
    DEFAULT_SHUTTER,
    isCameraCut,
    motionBlurOptions,
    pageMotionBlurOptions,
    quaternionAngle,
    tileSize,
} from "./settings";

describe("motionBlurOptions", () => {
    test("on unless the page turns it off", () => {
        expect(motionBlurOptions("").enabled).toBe(true);
        expect(motionBlurOptions("?motionblur=0").enabled).toBe(false);
        expect(motionBlurOptions("?motionblur=").enabled).toBe(false);
        for (const on of ["1", "on", "true", "YES"])
            expect(motionBlurOptions(`?motionblur=${on}`).enabled).toBe(true);
    });

    test("shutter and samples default, and stay in range", () => {
        expect(motionBlurOptions("?motionblur=1")).toEqual({
            enabled: true,
            shutter: DEFAULT_SHUTTER,
            samples: DEFAULT_SAMPLES,
            edges: 1,
            move: 1,
        });
        expect(motionBlurOptions("?mbmove=9").move).toBe(4);
        expect(motionBlurOptions("?mbedges=0").edges).toBe(0);
        expect(motionBlurOptions("?mbshutter=0.25").shutter).toBe(0.25);
        expect(motionBlurOptions("?mbshutter=4").shutter).toBe(1);
        expect(motionBlurOptions("?mbshutter=abc").shutter).toBe(
            DEFAULT_SHUTTER
        );
        expect(motionBlurOptions("?mbsamples=2").samples).toBe(4);
        expect(motionBlurOptions("?mbsamples=100").samples).toBe(32);
        expect(motionBlurOptions("?mbsamples=8.6").samples).toBe(9);
    });
});

describe("pageMotionBlurOptions", () => {
    const page = (search: string, reduce: boolean) => {
        (globalThis as { window?: unknown }).window = {
            location: { search },
            matchMedia: () => ({ matches: reduce }),
        };
        return pageMotionBlurOptions();
    };
    afterEach(() => {
        delete (globalThis as { window?: unknown }).window;
    });

    test("off for visitors who ask for reduced motion", () => {
        expect(page("", false).enabled).toBe(true);
        expect(page("", true).enabled).toBe(false);
    });

    test("the address can still ask for it", () => {
        expect(page("?motionblur=1", true).enabled).toBe(true);
    });
});

test("tiles are the longest blur: 3% of the height", () => {
    expect(tileSize(1080)).toBe(33);
    expect(tileSize(2160)).toBe(65);
    expect(tileSize(10)).toBe(4);
});

describe("isCameraCut", () => {
    const still = { x: 0, y: 0, z: 0, w: 1 };
    // 90 degrees about Y
    const turned = { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 };
    const at = (x: number, quaternion = still, time = 1) => ({
        position: { x, y: 0, z: 0 },
        quaternion,
        time,
    });

    test("walking and turning is motion", () => {
        expect(isCameraCut(at(0), at(0.1, still, 1.016))).toBe(false);
        const small = {
            x: 0,
            y: Math.sin(0.05),
            z: 0,
            w: Math.cos(0.05),
        };
        expect(isCameraCut(at(0), at(0, small, 1.016))).toBe(false);
    });

    test("teleports, big turns and pauses are cuts", () => {
        expect(isCameraCut(at(0), at(5, still, 1.016))).toBe(true);
        expect(isCameraCut(at(0), at(0, turned, 1.016))).toBe(true);
        expect(isCameraCut(at(0), at(0, still, 2))).toBe(true);
        expect(isCameraCut(at(0, still, -Infinity), at(0))).toBe(true);
    });

    test("quaternionAngle", () => {
        expect(quaternionAngle(still, still)).toBe(0);
        expect(quaternionAngle(still, turned)).toBeCloseTo(Math.PI / 2);
    });
});
