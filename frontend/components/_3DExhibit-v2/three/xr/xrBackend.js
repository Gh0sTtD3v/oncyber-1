// @ts-check

/**
 * Which renderer backend a VR visit can use, and the session it asks for.
 * Kept pure (no renderer, no navigator) so it can be tested.
 *
 * Headset browsers render on the WebGL2 backend from the start, as the old
 * build did, whether or not they have WebGPU. A WebGPU-backed session needs
 * the WebXR/WebGPU binding (`XRGPUBinding`) and a GPU device made for XR,
 * and three asks for such a device only if XR is already on when the
 * renderer starts, which it is not until "enter VR". Quest browsers from
 * Chrome 156 have the binding, so they picked WebGPU and then could not
 * enter VR ("WebGPU device must be created by an XR compatible adapter", or
 * "session configuration is not supported").
 */

/** Headset browsers, where a visit is meant to end up in VR. */
const HEADSET_BROWSER = /OculusBrowser|Mobile VR|Pico|Wolvic/i;

/**
 * @param {{ userAgent?: string }} options
 * @returns {boolean} whether the renderer should start on WebGL2
 */
export function forceWebGLForXR({ userAgent = "" } = {}) {
    return HEADSET_BROWSER.test(userAgent);
}

/**
 * Whether an immersive session can be drawn by this backend: only WebGL2.
 * three makes its WebGPU device for XR only if XR is on when the renderer
 * starts, which it never is here, so a WebGPU-backed page cannot present
 * even where the browser has the WebXR/WebGPU binding.
 *
 * @param {{ isWebGPUBackend?: boolean }} options
 */
export function canPresentXR({ isWebGPUBackend = false } = {}) {
    return !isWebGPUBackend;
}

/**
 * The `requestSession('immersive-vr', ...)` options for this backend.
 *
 * @param {{ isWebGPUBackend?: boolean }} options
 * @returns {XRSessionInit}
 */
export function xrSessionInit({ isWebGPUBackend = false } = {}) {
    /** @type {XRSessionInit} */
    const init = {
        optionalFeatures: [
            "local-floor",
            "bounded-floor",
            "hand-tracking",
            "layers",
        ],
    };
    if (isWebGPUBackend) init.requiredFeatures = ["webgpu"];
    return init;
}

/**
 * How sharp the headset's picture is: three's fixed foveation (0 to 1: how
 * coarse the edges of each eye's view are drawn; three starts at 1, the
 * coarsest, which shows as blocky, jagged edges on a Quest 2) and the
 * framebuffer scale (1: the headset's recommended size, which on a Quest 2
 * is 1440 by 1584 an eye, under its 1832 by 1920 screen: thin edges such as
 * frames and bars then shimmer whatever the antialiasing). Both can be set
 * from the page's address, `?vrFoveation=0.2&vrScale=1.2`, to try values on
 * a headset; anything out of range keeps the default.
 *
 * @param {{ search?: string }} options - `location.search`
 * @returns {{ foveation: number, scale: number }}
 */
export function xrDrawing({ search = "" } = {}) {
    const params = new URLSearchParams(search);
    const read = (name, fallback, min, max) => {
        const text = params.get(name);
        const value = text === null || text.trim() === "" ? NaN : Number(text);
        return value >= min && value <= max ? value : fallback;
    };
    return {
        foveation: read("vrFoveation", XR_FOVEATION, 0, 1),
        scale: read("vrScale", XR_SCALE, 0.5, 2),
    };
}

/** The default foveation: edges a little coarser than the centre, not blocky. */
export const XR_FOVEATION = 0.5;

/** The default framebuffer scale: about a Quest 2's own screen. */
export const XR_SCALE = 1.25;

/**
 * Asks for an immersive session and hands it to three's XR manager, the
 * app's controllers made in between.
 *
 * three gives each input source to a controller when the session reports it
 * (`inputsourceschange`, which a headset fires as the session starts for the
 * controllers already in hand), and only to controller objects that exist at
 * that moment. One made later never connects: no thumbstick, no buttons, a
 * visitor who cannot move. So `makeControllers` runs before `setSession`.
 *
 * If the request or the hand-over fails, the XR manager is switched off again
 * (and a session already granted is ended), so the next "enter VR" starts
 * from scratch instead of finding XR on with no session behind it. A session
 * the headset ends before the hand-over is done counts as a failure too.
 *
 * `onEnd` is called when a session that started ends (the visitor left VR),
 * never for one that failed to start: that one is the caller's failure to
 * undo, not an exit from VR.
 *
 * @param {{
 *   xr: any,
 *   request: () => Promise<any>,
 *   makeControllers?: () => void,
 *   onSession?: (session: any) => void,
 *   onEnd?: () => void,
 * }} options
 * @returns {Promise<any>} the session, presenting
 */
export async function startXRSession({
    xr,
    request,
    makeControllers,
    onSession,
    onEnd,
}) {
    let session = null;
    let started = false;
    let endedWhileStarting = false;
    const ended = () => {
        session?.removeEventListener?.("end", ended);
        if (started) onEnd?.();
        else endedWhileStarting = true;
    };
    try {
        session = await request();
        session.addEventListener?.("end", ended);
        onSession?.(session);
        makeControllers?.();
        await xr.setSession(session);
        if (endedWhileStarting)
            throw new Error(
                "The headset ended the VR session while it was starting"
            );
        started = true;
        return session;
    } catch (error) {
        xr.enabled = false;
        try {
            await session?.end?.();
        } catch {
            // Already ended.
        }
        throw error;
    }
}

/**
 * Sets the per-frame callback, also while a VR session is presenting.
 *
 * During a session three's XRManager owns the renderer's animation loop: it
 * updates the head pose and the per-eye cameras, then calls the app's loop.
 * `renderer.setAnimationLoop()` called after the session started replaces
 * that frame handler, so the eye cameras are never set up, nothing but the
 * clear color is drawn, and the headset shows black. While presenting, the
 * callback goes to the XRManager instead, which calls it after its own work.
 *
 * @param {any} renderer
 * @param {null | ((time?: number, frame?: any) => void)} callback
 */
export function setRenderLoop(renderer, callback) {
    const xr = renderer?.xr;
    if (xr?.isPresenting === true && "_currentAnimationLoop" in xr) {
        xr._currentAnimationLoop = callback;
        return;
    }
    renderer.setAnimationLoop(callback);
}

/**
 * Whether this frame goes through the space's post-processing (bloom, colour
 * tables, ...). Not while a headset is presenting: the effects draw the scene
 * into a target of their own with the flat camera and then a full-screen
 * pass, which three would draw with the eyes' cameras (on the WebGL2 backend
 * it throws), so the headset got no picture at all. In VR the scene is drawn
 * straight to each eye, without the effects.
 *
 * @param {{ enabled?: boolean, presenting?: boolean }} options
 */
export function postProcessingOn({ enabled = false, presenting = false } = {}) {
    return enabled === true && presenting !== true;
}
