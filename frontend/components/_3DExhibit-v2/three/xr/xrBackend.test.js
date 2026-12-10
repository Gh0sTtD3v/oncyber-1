import {
    canPresentXR,
    forceWebGLForXR,
    postProcessingOn,
    setRenderLoop,
    startXRSession,
    XR_FOVEATION,
    XR_SCALE,
    xrDrawing,
    xrSessionInit,
} from "./xrBackend";

const QUEST =
    "Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/40.0 Chrome/140.0 Mobile VR Safari/537.36";
// A Quest 2 browser that has WebGPU and the WebXR/WebGPU binding.
const QUEST_2_WEBGPU =
    "Mozilla/5.0 (X11; Linux x86_64; Quest 2) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/157.0.0.22.15.1116689667 Chrome/157.0.8103.38 VR Safari/537.36";
const DESKTOP =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";

describe("forceWebGLForXR", () => {
    it("starts headset browsers on WebGL2", () => {
        expect(forceWebGLForXR({ userAgent: QUEST })).toBe(true);
    });

    it("starts on WebGL2 also where the headset has WebGPU and its XR binding", () => {
        // A WebGPU device three made at load cannot be handed to a session.
        expect(forceWebGLForXR({ userAgent: QUEST_2_WEBGPU })).toBe(true);
    });

    it("leaves desktop browsers alone", () => {
        expect(forceWebGLForXR({ userAgent: DESKTOP })).toBe(false);
    });
});

describe("canPresentXR", () => {
    it("always presents on WebGL2", () => {
        expect(canPresentXR({ isWebGPUBackend: false })).toBe(true);
    });

    it("never presents on WebGPU", () => {
        expect(canPresentXR({ isWebGPUBackend: true })).toBe(false);
    });
});

describe("xrSessionInit", () => {
    it("asks for the webgpu feature only on WebGPU", () => {
        expect(
            xrSessionInit({ isWebGPUBackend: false }).requiredFeatures
        ).toBeUndefined();
        expect(
            xrSessionInit({ isWebGPUBackend: true }).requiredFeatures
        ).toEqual(["webgpu"]);
    });

    it("keeps the optional features the old build asked for", () => {
        expect(xrSessionInit().optionalFeatures).toEqual([
            "local-floor",
            "bounded-floor",
            "hand-tracking",
            "layers",
        ]);
    });
});

describe("setRenderLoop", () => {
    const loop = () => {};

    it("uses the renderer's loop outside VR", () => {
        const renderer = {
            xr: { isPresenting: false, _currentAnimationLoop: null },
            setAnimationLoop: jest.fn(),
        };
        setRenderLoop(renderer, loop);
        expect(renderer.setAnimationLoop).toHaveBeenCalledWith(loop);
        expect(renderer.xr._currentAnimationLoop).toBeNull();
    });

    it("hands the loop to the XR manager while presenting", () => {
        const renderer = {
            xr: { isPresenting: true, _currentAnimationLoop: null },
            setAnimationLoop: jest.fn(),
        };
        setRenderLoop(renderer, loop);
        expect(renderer.setAnimationLoop).not.toHaveBeenCalled();
        expect(renderer.xr._currentAnimationLoop).toBe(loop);
        setRenderLoop(renderer, null);
        expect(renderer.xr._currentAnimationLoop).toBeNull();
    });
});

describe("startXRSession", () => {
    const setup = ({
        refuse = null,
        failHandOver = null,
        endWhileStarting = false,
    } = {}) => {
        const calls = [];
        const session = new EventTarget();
        session.end = jest.fn(async () => {
            calls.push("end");
            session.dispatchEvent(new Event("end"));
        });
        const xr = {
            enabled: true,
            setSession: jest.fn(async () => {
                calls.push("setSession");
                if (endWhileStarting) session.dispatchEvent(new Event("end"));
                if (failHandOver) throw failHandOver;
            }),
        };
        const options = {
            xr,
            request: jest.fn(async () => {
                calls.push("request");
                if (refuse) throw refuse;
                return session;
            }),
            makeControllers: jest.fn(() => calls.push("makeControllers")),
            onSession: jest.fn(() => calls.push("onSession")),
            onEnd: jest.fn(() => calls.push("onEnd")),
        };
        return { calls, session, xr, options };
    };

    it("makes the controllers before three gets the session", async () => {
        // Controllers made after setSession miss the session's first
        // inputsourceschange and never connect: no thumbsticks in VR.
        const { calls, session, xr, options } = setup();
        await expect(startXRSession(options)).resolves.toBe(session);
        expect(calls).toEqual([
            "request",
            "onSession",
            "makeControllers",
            "setSession",
        ]);
        expect(xr.setSession).toHaveBeenCalledWith(session);
        expect(xr.enabled).toBe(true);
    });

    it("turns XR off again when the browser refuses the session", async () => {
        const refused = new Error("NotAllowedError");
        const { xr, options } = setup({ refuse: refused });
        await expect(startXRSession(options)).rejects.toBe(refused);
        expect(xr.setSession).not.toHaveBeenCalled();
        expect(xr.enabled).toBe(false);
    });

    it("ends a granted session that three could not take", async () => {
        const failed = new Error("setSession failed");
        const { calls, session, xr, options } = setup({ failHandOver: failed });
        await expect(startXRSession(options)).rejects.toBe(failed);
        expect(session.end).toHaveBeenCalled();
        expect(calls[calls.length - 1]).toBe("end");
        expect(xr.enabled).toBe(false);
        // A failed start is not an exit from VR.
        expect(options.onEnd).not.toHaveBeenCalled();
    });

    it("fails when the headset ends the session while it is starting", async () => {
        const { xr, options } = setup({ endWhileStarting: true });
        await expect(startXRSession(options)).rejects.toThrow(
            /ended the VR session while it was starting/
        );
        expect(xr.enabled).toBe(false);
        expect(options.onEnd).not.toHaveBeenCalled();
    });

    it("reports the end of a session that started, once", async () => {
        const { session, options } = setup();
        await startXRSession(options);
        expect(options.onEnd).not.toHaveBeenCalled();
        await session.end();
        session.dispatchEvent(new Event("end"));
        expect(options.onEnd).toHaveBeenCalledTimes(1);
    });
});

describe("postProcessingOn", () => {
    it("runs a space's effects in the browser", () => {
        expect(postProcessingOn({ enabled: true, presenting: false })).toBe(
            true
        );
    });

    it("draws straight to the eyes in VR", () => {
        expect(postProcessingOn({ enabled: true, presenting: true })).toBe(
            false
        );
    });

    it("stays off where the space has none", () => {
        expect(postProcessingOn({ enabled: false })).toBe(false);
        expect(postProcessingOn()).toBe(false);
    });
});

describe("xrDrawing", () => {
    it("draws the edges less coarsely than three does, sharper than the headset asks", () => {
        expect(xrDrawing({ search: "" })).toEqual({
            foveation: XR_FOVEATION,
            scale: XR_SCALE,
        });
        expect(XR_FOVEATION).toBeLessThan(1);
        expect(XR_SCALE).toBeGreaterThan(1);
    });

    it("takes values to try from the address", () => {
        expect(xrDrawing({ search: "?vrFoveation=0&vrScale=1.3" })).toEqual({
            foveation: 0,
            scale: 1.3,
        });
    });

    it("keeps the default for anything out of range or not a number", () => {
        expect(xrDrawing({ search: "?vrFoveation=2&vrScale=abc" })).toEqual({
            foveation: XR_FOVEATION,
            scale: XR_SCALE,
        });
        expect(xrDrawing({ search: "?vrFoveation=&vrScale=9" })).toEqual({
            foveation: XR_FOVEATION,
            scale: XR_SCALE,
        });
    });
});
