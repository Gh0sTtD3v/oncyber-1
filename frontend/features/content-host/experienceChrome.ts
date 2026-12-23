import { css } from "styled-components";
import { baseTokens as base, lobbyTokens as lobby } from "@styles/tokens";

/** Only collapse actions while chat and controls share the tablet row. */
export const nativeCompactControlsQuery =
    "(min-width: 681px) and (max-width: 1100px)";

export const nativePhoneControlsQuery = "(max-width: 680px)";

/** A phone's top-bar gutters, the same in the lobby and in spaces. */
export const phoneHeaderLeft = `max(${lobby.header.phoneGutter}px, env(safe-area-inset-left, 0px))`;
export const phoneHeaderRight = `max(${lobby.header.phoneGutter}px, env(safe-area-inset-right, 0px))`;

/** A phone held sideways: wider than the phone layout, but short. */
export const nativePhoneLandscapeQuery =
    "(orientation: landscape) and (max-height: 500px)";

/** Where the chat composer sits above the bottom edge (its bottom). */
export const nativeChatBottom =
    "max(20px, calc(env(safe-area-inset-bottom) + 8px))";

/**
 * Just above the dock, where an open panel, a notice and a game's result
 * sit (their bottom): never on the dock's buttons.
 */
export const aboveDockBottom =
    "max(82px, calc(env(safe-area-inset-bottom) + 74px))";

/**
 * A dock button on a phone held upright: six share the width between the
 * gutters, each up to the phone size.
 */
export const phoneDockButtonSize = `min(
    ${lobby.control.dockPhoneMax}px,
    calc(
        (
                100vw - max(16px, env(safe-area-inset-left)) -
                    max(16px, env(safe-area-inset-right)) - 5 *
                    ${lobby.control.dockPhoneGap}px
            ) / 6
    )
)`;

/** Align the phone composer and toolbar with the same safe-area gutters. */
export const nativePhoneRow = css`
    left: max(16px, env(safe-area-inset-left));
    right: max(16px, env(safe-area-inset-right));
    width: auto;
    max-width: none;
`;

/** Native chat shares the dock baseline, including the inline phone composer. */
export const nativeChatPlacement = css`
    position: fixed;
    left: max(24px, env(safe-area-inset-left));
    bottom: max(20px, calc(env(safe-area-inset-bottom) + 8px));
    width: ${lobby.chat.width}px;
    max-width: calc(50vw - 180px);
    z-index: 10000;
    @media ${nativeCompactControlsQuery} {
        max-width: calc(
            100vw - max(24px, env(safe-area-inset-left)) -
                max(24px, env(safe-area-inset-right)) - 208px
        );
    }
    @media (max-width: 680px) {
        ${nativePhoneRow}
        bottom: max(20px, calc(env(safe-area-inset-bottom) + 8px));
    }
    /* Sideways, the joystick sits right above the composer (Joystick.tsx). */
    @media ${nativePhoneLandscapeQuery} {
        width: ${lobby.chat.phoneLandscapeWidth}px;
        max-width: none;
    }
`;

/** The shared lobby and every visitor runtime use the same control material. */
export const experienceControl = css`
    width: ${lobby.control.size}px;
    height: ${lobby.control.size}px;
    display: grid;
    place-items: center;
    color: ${lobby.color.controlInk};
    border: 1px solid ${lobby.control.border};
    border-radius: ${lobby.control.radius}px;
    background: ${lobby.control.background};
    transition: background ${base.motion.standard}ms ease,
        border-color ${base.motion.standard}ms ease;
    cursor: pointer;
    flex-shrink: 0;
    &:hover:not(:disabled) {
        background: ${lobby.control.hover};
    }
    &:focus-visible {
        outline: ${base.focus.width}px solid ${lobby.color.controlInk};
        outline-offset: ${base.focus.offsetLoose}px;
    }
    &[aria-pressed="true"],
    &[aria-expanded="true"] {
        background: ${lobby.control.pressed};
        border-color: ${lobby.control.pressedBorder};
    }
    &:disabled {
        opacity: 0.42;
        cursor: default;
    }
    @media (max-width: 680px) {
        width: ${lobby.control.touchSize}px;
        height: ${lobby.control.touchSize}px;
    }
    @media (prefers-reduced-motion: reduce) {
        transition: none;
    }
`;

/** A dock button: the same control, as a circle. */
export const experienceDockControl = css`
    ${experienceControl}
    border-radius: ${lobby.control.dockRadius};
    @media (max-width: 680px) {
        width: ${lobby.control.dockTouchSize}px;
        height: ${lobby.control.dockTouchSize}px;
    }
`;

/**
 * The label over a dock button, in the button's own material so the two
 * read as one thing.
 */
export const experienceDockLabel = css`
    padding: 5px 10px;
    border: 1px solid ${lobby.control.border};
    border-radius: 999px;
    background: ${lobby.control.background};
    color: ${lobby.color.controlInk};
    font-size: ${base.font.size.sm}px;
    line-height: 16px;
    text-shadow: ${lobby.glass.textShadow};
    white-space: nowrap;
    pointer-events: none;
`;

/**
 * A chat fixed to the bottom rises above a phone's keyboard on a glide
 * (utils/browser/keyboardLift), instead of the page jolting to show it.
 */
export const keyboardLiftTransition =
    "translate 240ms cubic-bezier(0.2, 0.8, 0.2, 1)";
export const keyboardLift = css`
    @media (pointer: coarse) {
        translate: 0 calc(-1 * var(--keyboard-lift, 0px));
        transition: ${keyboardLiftTransition};
        @media (prefers-reduced-motion: reduce) {
            transition: none;
        }
    }
`;
