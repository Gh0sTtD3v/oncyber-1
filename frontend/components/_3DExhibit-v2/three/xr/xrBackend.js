// @ts-check

/**
 * Which renderer backend a VR visit can use, and the session it asks for.
 * Kept pure (no renderer, no navigator) so it can be tested.
 *
 * three's XRManager draws a WebGPU-backed session only when the browser has
 * the WebXR/WebGPU binding (`XRGPUBinding`) and the session was started with
 * the `webgpu` feature; otherwise `setSession` throws. Headset browsers that
 * have WebGPU but not the binding would pick WebGPU at load and then fail
 * at "enter VR", so they render on the WebGL2 backend from the start, as the
 * old build did.
 */

/** Headset browsers, where a visit is meant to end up in VR. */
const HEADSET_BROWSER = /OculusBrowser|Mobile VR|Pico|Wolvic/i;

/**
 * @param {{ userAgent?: string, hasGPUBinding?: boolean }} options
 * @returns {boolean} whether the renderer should start on WebGL2
 */
export function forceWebGLForXR({ userAgent = "", hasGPUBinding = false } = {}) {
    return HEADSET_BROWSER.test(userAgent) && !hasGPUBinding;
}

/**
 * Whether an immersive session can be drawn by this backend.
 *
 * @param {{ isWebGPUBackend?: boolean, hasGPUBinding?: boolean }} options
 */
export function canPresentXR({ isWebGPUBackend = false, hasGPUBinding = false } = {}) {
    return !isWebGPUBackend || hasGPUBinding;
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
        optionalFeatures: ["local-floor", "bounded-floor", "hand-tracking", "layers"],
    };
    if (isWebGPUBackend) init.requiredFeatures = ["webgpu"];
    return init;
}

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
 * from scratch instead of finding XR on with no session behind it.
 *
 * @param {{
 *   xr: any,
 *   request: () => Promise<any>,
 *   makeControllers?: () => void,
 *   onSession?: (session: any) => void,
 * }} options
 * @returns {Promise<any>} the session, presenting
 */
export async function startXRSession({ xr, request, makeControllers, onSession }) {
    let session = null
    try {
        session = await request()
        onSession?.(session)
        makeControllers?.()
        await xr.setSession(session)
        return session
    } catch (error) {
        xr.enabled = false
        try {
            await session?.end?.()
        } catch {
            // Already ended.
        }
        throw error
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
    return enabled === true && presenting !== true
}
