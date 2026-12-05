import { css } from "styled-components";
import { lobbyTokens as lobby } from "@styles/tokens";

// The chat is open where the wrapper says so (a space) or where the shell
// inside it does (ExperienceShell folds a game's chat itself).
const chatOpen = "&[data-phone-chat-open], &:has(> [data-phone-chat-open])";
const chatClosed =
    "&:not([data-phone-chat-open]):not(:has(> [data-phone-chat-open]))";
const whenOpen = (inner: string) =>
    chatOpen
        .split(", ")
        .map((outer) => `${outer} ${inner}`)
        .join(", ");

/**
 * The dock on a phone, for every page that shows one over a world: a space
 * (NativeExperienceChrome) and a game (GamePage). Centred at touch size;
 * held upright it spans the screen and its buttons share it. A page that
 * folds its chat into the dock marks its wrapper `data-phone-chat-open`
 * while the chat is open (or ExperienceShell, folding the chat itself,
 * marks its own root), and the dock steps aside at its own size.
 *
 * Put it in a wrapper around ExperienceShell (`display: contents`).
 */
export const phoneDockStyles = css`
    @media (max-width: 680px) {
        .experience-dock {
            left: 50%;
            right: auto;
            width: max-content;
            max-width: calc(100vw - 32px);
            transform: translateX(-50%);
            display: flex;
            justify-content: center;
            gap: 8px;
            pointer-events: none;
            transition: left 240ms cubic-bezier(0.2, 0.8, 0.2, 1),
                transform 240ms cubic-bezier(0.2, 0.8, 0.2, 1);
        }
        .experience-dock-item {
            flex: 0 0 ${lobby.control.dockTouchSize}px;
            pointer-events: auto;
            transition: opacity 160ms ease, transform 200ms ease, visibility 0s;
        }
        .experience-dock-item[aria-hidden="true"] {
            opacity: 0;
            visibility: hidden;
            pointer-events: none;
            transform: translateX(12px) scale(0.94);
            transition: opacity 120ms ease, transform 200ms ease,
                visibility 0s 120ms;
        }
        .experience-dock-item > button {
            width: ${lobby.control.dockTouchSize}px;
            height: ${lobby.control.dockTouchSize}px;
        }
        ${whenOpen(".experience-dock")} {
            left: max(16px, env(safe-area-inset-left));
            transform: none;
            justify-content: flex-start;
        }
        .experience-badge {
            right: 2px;
            bottom: -6px;
        }
        .experience-tooltip {
            display: none;
        }
    }
    /* A phone held upright: the dock spans the screen between its gutters
       and its buttons grow to share it. With the chat open the dock steps
       aside at its own size, as before. */
    @media (max-width: 680px) and (orientation: portrait) {
        ${chatClosed} .experience-dock {
            width: calc(
                100vw - 32px - env(safe-area-inset-left) -
                    env(safe-area-inset-right)
            );
            max-width: none;
            gap: ${lobby.control.dockPhoneGap}px;
        }
        ${chatClosed} .experience-dock-item {
            flex: 1 1 0;
            min-width: 0;
            display: flex;
            justify-content: center;
        }
        ${chatClosed} .experience-dock-item > button {
            width: 100%;
            height: auto;
            max-width: ${lobby.control.dockPhoneMax}px;
            aspect-ratio: 1;
        }
        ${chatClosed}
        .experience-dock-item
            > button
            .experience-icon {
            /* The icon sets its box inline; the mask size is a percentage. */
            width: ${lobby.control.dockPhoneIcon}px !important;
            height: ${lobby.control.dockPhoneIcon}px !important;
        }
    }
    @media (max-width: 360px) {
        .experience-dock {
            gap: 4px;
        }
        ${chatClosed} .experience-dock {
            gap: 8px;
        }
        ${whenOpen(".experience-dock")} {
            gap: 8px;
        }
    }
    @media (prefers-reduced-motion: reduce) {
        .experience-dock,
        .experience-dock-item,
        .experience-dock-item[aria-hidden="true"] {
            transition: none;
        }
    }
`;
