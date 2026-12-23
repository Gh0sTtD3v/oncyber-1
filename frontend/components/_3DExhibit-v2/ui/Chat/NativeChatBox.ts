import styled, { css } from "styled-components";
import { brandFoundation } from "@styles/brand";
import { lobbyTokens } from "@styles/tokens";
import { conversationStyles } from "@features/lobby/conversationStyles";
import {
    keyboardLift,
    keyboardLiftTransition,
    nativeChatPlacement,
} from "@features/content-host/experienceChrome";

/**
 * Where a space's chat sits and how it looks. Its own file so the page
 * around a framed world can draw the same box while the world travels
 * (features/worlds/TravelChrome) without loading the engine.
 */
export const NativeChatBox = styled.div<{ $hidden: boolean }>`
    ${brandFoundation}
    ${conversationStyles}
    ${nativeChatPlacement}
    ${keyboardLift}
    color: ${lobbyTokens.color.controlInk};
    pointer-events: auto;
    /* The lobby's party chat is open in this spot. */
    html[data-party-chat-open] & {
        visibility: hidden;
    }
    ${({ $hidden }) =>
        $hidden &&
        css`
            visibility: hidden;
        `}
    .lobby-chat {
        max-height: 50vh;
        display: flex;
        flex-direction: column;
        justify-content: flex-end;
    }
    button {
        color: inherit;
        cursor: pointer;
        font-family: inherit;
    }
    button:disabled {
        cursor: default;
        opacity: 0.45;
    }
    button:focus-visible {
        outline: 2px solid ${lobbyTokens.color.controlInk};
        outline-offset: 3px;
    }
    @media (max-width: 680px) {
        transition: opacity 180ms ease,
            transform 240ms cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0s,
            ${keyboardLiftTransition};
        &:not([data-phone-chat-open]) {
            opacity: 0;
            visibility: hidden;
            pointer-events: none;
            transform: translateX(12px);
            transition: opacity 120ms ease, transform 180ms ease,
                visibility 0s 120ms, ${keyboardLiftTransition};
        }
        @media (prefers-reduced-motion: reduce) {
            &,
            &:not([data-phone-chat-open]) {
                transition: none;
            }
        }
        .chat-composer {
            margin-left: 104px;
            width: calc(100% - 104px);
        }
    }
    .native-chat-notice {
        margin: 0 0 6px;
        font-size: 11px;
    }
`;
