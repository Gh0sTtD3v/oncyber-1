// @ts-check

/**
 * What aims in VR: the ray that picks the floor to move to, artworks and the
 * VR menu.
 *
 * A controller or a hand points with its own ray. A headset without either
 * (head pointing, clicked with a button on the headset) reports a `gaze`
 * input source, or a transient one only while the button is held, or none
 * at all; there the head aims. Its clicks arrive as `select` on whichever
 * input source the browser made, so every controller slot listens for them.
 */

/** Input sources that carry a ray of their own (WebXR targetRayMode). */
const POINTING = new Set(['tracked-pointer', 'transient-pointer'])

/**
 * @param { any } controller - a three XR controller (target-ray group)
 */
export function pointsByItself(controller) {
    return controller?.userData?.connected === true && POINTING.has(controller.userData.targetRayMode)
}

/**
 * Whether a controller is in hand: a connected input source with its own
 * ray that is not a tracked hand. A headset whose controllers are put down
 * reports hands (or nothing), and is used as one without controllers: the
 * look-down menu and the volume buttons as a click.
 *
 * @param { any[] } controllers - three XR controllers (target-ray groups)
 */
export function holdsController(controllers) {
    return controllers.some((controller) => pointsByItself(controller) && controller.userData.hand !== true)
}

/**
 * The object whose world matrix aims (its -Z axis): the controller that
 * clicked last if it still points, else the first one that points, else the
 * head.
 *
 * @template T
 * @param {{ controllers: any[], last?: any, head: T }} options
 * @returns { any }
 */
export function choosePointer({ controllers, last = null, head }) {
    const pointing = controllers.filter(pointsByItself)
    if (last && pointing.includes(last)) return last
    return pointing[0] ?? head
}

/** Metres: the farthest floor a click moves to. */
export const TELEPORT_REACH = 20

/** The least upward slant (normal's y) of a floor a click moves to: about 45 degrees. */
const WALKABLE = 0.7

/**
 * Where a click moves to, from what the pointer's ray hit in the world's
 * collision mesh: a floor within reach, not a wall, a ceiling or an artwork.
 *
 * @template P
 * @param {{ distance: number, position: P, normalY: number } | null | undefined} hit
 * @returns { P | null }
 */
export function floorTarget(hit) {
    if (!hit || hit.distance > TELEPORT_REACH || hit.normalY < WALKABLE) return null
    return hit.position
}
