// @ts-check

/**
 * The menu a visitor opens in VR without a controller's menu button: look
 * down and a button appears below you; point at it (with a controller, or
 * with your head on a headset that has none) and click, or keep looking at
 * it, and the menu opens in front of you. From there: leave VR, or close it.
 *
 * Every choice can be made by looking alone (`VR_MENU.DWELL`), so a visitor
 * whose headset has no button at all can still get out of VR.
 *
 * Pure: the owner (vrcontrols/index.js) measures the head's pitch and what
 * the pointer is over, sends `frame` and `select` events, and acts on the
 * phase: draws the button or the menu, ends the session on `exit`.
 *
 * @typedef {'hidden' | 'icon' | 'open' | 'exit'} VRMenuPhase
 * @typedef {null | 'icon' | 'exit' | 'close'} VRMenuTarget
 * @typedef {{ phase: VRMenuPhase, hover: VRMenuTarget, dwell: number }} VRMenuState
 * @typedef {{ type: 'frame', pitch: number, hover: VRMenuTarget, dt: number }
 *   | { type: 'select', hover: VRMenuTarget }} VRMenuEvent
 */

const DEGREE = Math.PI / 180

export const VR_MENU = {
    /** Looking this far down (radians, below the horizon) shows the button. */
    SHOW_PITCH: -40 * DEGREE,
    /** Looking back above this hides it again (unless it is pointed at). */
    HIDE_PITCH: -25 * DEGREE,
    /** Seconds of looking at a target that count as a click. */
    DWELL: 1.5,
}

/** @type { VRMenuState } */
export const VR_MENU_START = Object.freeze({ phase: 'hidden', hover: null, dwell: 0 })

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
    if (state.phase === 'icon' && target === 'icon') return { phase: 'open', hover: null, dwell: 0 }
    if (state.phase === 'open' && target === 'exit') return { phase: 'exit', hover: null, dwell: 0 }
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

    if (state.phase === 'hidden') {
        return event.pitch <= VR_MENU.SHOW_PITCH ? { phase: 'icon', hover: null, dwell: 0 } : state
    }

    if (state.phase === 'icon' && hover === null && event.pitch > VR_MENU.HIDE_PITCH) {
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
