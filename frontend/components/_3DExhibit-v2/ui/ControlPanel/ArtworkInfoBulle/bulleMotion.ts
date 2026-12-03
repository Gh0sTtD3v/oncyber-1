import { useEffect, useState } from "react";
import { css } from "styled-components";
import { baseTokens as base } from "@styles/tokens";

/**
 * How the artwork bubble comes and goes, in the same motion as the dock
 * panels and the artwork details (a short rise and fade on the shared ease).
 * The bubble rises into place, then its parts follow one after another; a
 * new artwork swaps the parts in place; leaving, it sinks and fades.
 */
export const BULLE_MOTION = {
    /** The bubble's own rise. */
    enterMs: base.motion.enter + 80,
    risePx: 10,
    /** Its parts, each a little after the one before. */
    partMs: base.motion.enter,
    partStaggerMs: 45,
    partFirstDelayMs: 30,
    /** Going: quicker than coming, so a glance away clears the screen. */
    leaveMs: base.motion.standard,
    ease: base.motion.ease,
} as const;

const M = BULLE_MOTION;

/**
 * The bubble's container. `data-leaving` plays the exit. Parts are the
 * children of `.bulle-content`; key that element by artwork so a new
 * artwork replays them without moving the bubble.
 */
export const bulleMotion = css`
    transform-origin: 50% 100%;
    animation: artwork-bulle-in ${M.enterMs}ms ${M.ease} both;

    &[data-leaving] {
        pointer-events: none;
        animation: artwork-bulle-out ${M.leaveMs}ms ${M.ease} both;
    }

    .bulle-content > * {
        animation: artwork-bulle-part ${M.partMs}ms ${M.ease} both;
    }
    ${[1, 2, 3, 4, 5, 6].map(
        (n) => css`
            .bulle-content > *:nth-child(${n}) {
                animation-delay: ${M.partFirstDelayMs +
                (n - 1) * M.partStaggerMs}ms;
            }
        `
    )}

    @keyframes artwork-bulle-in {
        from {
            opacity: 0;
            translate: 0 ${M.risePx}px;
            scale: 0.97;
        }
        to {
            opacity: 1;
            translate: 0 0;
            scale: 1;
        }
    }
    @keyframes artwork-bulle-part {
        from {
            opacity: 0;
            translate: 0 4px;
        }
        to {
            opacity: 1;
            translate: 0 0;
        }
    }
    @keyframes artwork-bulle-out {
        from {
            opacity: 1;
            translate: 0 0;
            scale: 1;
        }
        to {
            opacity: 0;
            translate: 0 6px;
            scale: 0.98;
        }
    }

    @media (prefers-reduced-motion: reduce) {
        &,
        .bulle-content > * {
            animation-name: artwork-bulle-fade;
        }
        &[data-leaving] {
            animation-name: artwork-bulle-fade-out;
        }
        @keyframes artwork-bulle-fade {
            from {
                opacity: 0;
            }
        }
        @keyframes artwork-bulle-fade-out {
            to {
                opacity: 0;
            }
        }
    }
`;

/**
 * Keeps the last artwork for as long as the bubble takes to leave, so it
 * can fade out instead of vanishing. A new artwork cancels the exit.
 */
export function useLeavingArtwork(artwork: any, leaveMs = M.leaveMs) {
    const [held, setHeld] = useState<any>(artwork);
    useEffect(() => {
        if (artwork) {
            setHeld(artwork);
            return;
        }
        const gone = setTimeout(() => setHeld(null), leaveMs);
        return () => clearTimeout(gone);
    }, [artwork, leaveMs]);
    const current = artwork || held;
    return { artwork: current, leaving: !artwork && !!current };
}
