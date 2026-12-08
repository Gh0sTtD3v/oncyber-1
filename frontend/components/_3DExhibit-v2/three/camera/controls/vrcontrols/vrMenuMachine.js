// @ts-check

/**
 * The menu a visitor opens in VR on a headset without controllers (the head
 * or a tracked hand aims): keep looking down, without a big move, for `VR_MENU.HOLD` seconds
 * and a button appears below you; look at it and click, or keep looking at
 * it, and the menu opens in front of you. From there: leave VR, or close it.
 * With a controller in hand the button never appears (the controller and
 * the headset have their own menus), so looking down at the floor stays
 * free.
 *
 * Every choice can be made by looking alone (`VR_MENU.DWELL`), so a visitor
 * whose headset has no button at all can still get out of VR.
 *
 * Pure: the owner (vrcontrols/index.js) measures where the head looks and
 * what the pointer is over, sends `frame` and `select` events, and acts on
 * the phase: draws the button or the menu, ends the session on `exit`.
 *
 * @typedef {'hidden' | 'icon' | 'open' | 'exit'} VRMenuPhase
 * @typedef {null | 'icon' | 'exit' | 'close'} VRMenuTarget
 * @typedef {{ x: number, y: number, z: number }} Direction
 * @typedef {{
 *   phase: VRMenuPhase,
 *   hover: VRMenuTarget,
 *   dwell: number,
 *   held: number,
 *   anchor: Direction | null,
 * }} VRMenuState - `held`: seconds looked down steadily, around `anchor`
 * @typedef {{
 *   type: 'frame',
 *   pitch: number,
 *   look: Direction,
 *   noController: boolean,
 *   hover: VRMenuTarget,
 *   dt: number,
 * } | { type: 'select', hover: VRMenuTarget }} VRMenuEvent - `look`: the
 *   head's forward direction (unit); `noController`: no controller in hand
 */

const DEGREE = Math.PI / 180

export const VR_MENU = {
    /** Looking this far down (radians, below the horizon) shows the button. */
    SHOW_PITCH: -40 * DEGREE,
    /** Looking back above this hides it again (unless it is pointed at). */
    HIDE_PITCH: -25 * DEGREE,
    /** Seconds of looking down, without a big move, that show the button. */
    HOLD: 1.5,
    /** A move bigger than this (radians) from where the look settled starts the count again. */
    STEADY: 15 * DEGREE,
    /** Seconds of looking at a target that count as a click. */
    DWELL: 1.5,
}

/** @type { VRMenuState } */
export const VR_MENU_START = Object.freeze({ phase: 'hidden', hover: null, dwell: 0, held: 0, anchor: null })

/** @param { VRMenuPhase } phase @returns { VRMenuState } */
const at = (phase) => ({ phase, hover: null, dwell: 0, held: 0, anchor: null })

/** @param { Direction } a @param { Direction } b */
function angleBetween(a, b) {
    return Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z)))
}

/**
 * Hidden: counts how long the head has looked down steadily.
 *
 * @param { VRMenuState } state
 * @param { Extract<VRMenuEvent, { type: 'frame' }> } event
 * @returns { VRMenuState }
 */
function holdLook(state, event) {
    if (!event.noController || event.pitch > VR_MENU.SHOW_PITCH) {
        return state.anchor === null && state.held === 0 ? state : VR_MENU_START
    }
    if (state.anchor === null || angleBetween(state.anchor, event.look) > VR_MENU.STEADY) {
        const { x, y, z } = event.look
        return { ...state, held: 0, anchor: { x, y, z } }
    }
    const held = state.held + event.dt
    return held >= VR_MENU.HOLD ? at('icon') : { ...state, held }
}

/** What can be pointed at in each phase. */
const TARGETS = {
    hidden: [],
    icon: ['icon'],
    open: ['exit', 'close'],
    exit: [],
}

/**
 * @param { VRMenuState } state
 * @param { VRMenuTarget } target
 * @returns { VRMenuState }
 */
function choose(state, target) {
    if (state.phase === 'icon' && target === 'icon') return at('open')
    if (state.phase === 'open' && target === 'exit') return at('exit')
    if (state.phase === 'open' && target === 'close') return VR_MENU_START
    return state
}

/**
 * @param { VRMenuState } state
 * @param { VRMenuEvent } event
 * @returns { VRMenuState } the same object when nothing changes
 */
export function transitionVRMenu(state, event) {
    if (state.phase === 'exit') return state

    /** @type { VRMenuTarget } */
    const hover = TARGETS[state.phase].includes(event.hover) ? event.hover : null

    if (event.type === 'select') {
        if (hover !== null) return choose(state, hover)
        // A click anywhere else closes an open menu.
        return state.phase === 'open' ? VR_MENU_START : state
    }

    if (state.phase === 'hidden') return holdLook(state, event)

    // The button goes when a controller is picked up, or when the visitor
    // looks back up without looking at it.
    if (state.phase === 'icon' && (!event.noController || (hover === null && event.pitch > VR_MENU.HIDE_PITCH))) {
        return VR_MENU_START
    }

    // The frame the head lands on a target counts towards it.
    const dwell = hover === null ? 0 : (hover === state.hover ? state.dwell : 0) + event.dt

    if (hover !== null && dwell >= VR_MENU.DWELL) return choose(state, hover)

    if (hover === state.hover && dwell === state.dwell) return state

    return { ...state, hover, dwell }
}

/**
 * Whether a click starting now is the menu's, not the world's (no teleport,
 * no artwork click): over the button, or anywhere while the menu is open.
 *
 * @param { VRMenuState } state
 * @param { VRMenuTarget } hover
 */
export function menuTakesSelect(state, hover) {
    return state.phase === 'open' || (state.phase === 'icon' && hover === 'icon')
}
