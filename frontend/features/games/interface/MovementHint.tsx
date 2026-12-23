import { useSyncExternalStore } from "react";
import styled, { keyframes } from "styled-components";
import { gameKey } from "@styles/brand/game";
import { baseTokens as base, gameTokens as game } from "@styles/tokens";
import {
    aboveDockBottom,
    nativeChatBottom,
} from "@features/content-host/experienceChrome";
import { gamePauseHeld, subscribeGamePause } from "../contract/gamePause";

export type MovementMode = "walk" | "flight";

/** A completed walk never dismisses the first flight lesson, or vice versa. */
export function movementHints(
    gameId: string,
    visitor: string | null,
    display: (mode: MovementMode | null) => void
) {
    const completed = new Set<MovementMode>();
    let active: MovementMode | null = null;
    const key = (mode: MovementMode) =>
        JSON.stringify(["oncyber:movement", gameId, visitor, mode]);

    function show(mode: MovementMode | null, moved = false) {
        if (mode !== active) {
            active = mode;
            if (mode) {
                try {
                    if (localStorage.getItem(key(mode))) completed.add(mode);
                } catch {
                    // Private browsing can leave only this visit's memory.
                }
            }
            display(mode && !completed.has(mode) ? mode : null);
        }
        if (
            !mode ||
            !moved ||
            completed.has(mode) ||
            gamePauseHeld() ||
            document.hidden
        )
            return;
        completed.add(mode);
        try {
            localStorage.setItem(key(mode), "1");
        } catch {
            // The visit still remembers it.
        }
        display(null);
    }

    return {
        show,
        // The avatar kit encodes a walk and a run in the local player's pose.
        // Idle, jumping, looking around and a moving ride are not walking.
        walkPose() {
            if (active === "walk" && !completed.has(active)) show("walk", true);
        },
    };
}

const letters = ["W", "A", "S", "D"];
const arrows = ["↑", "←", "↓", "→"];

export function MovementHint({ mode }: { mode: MovementMode }) {
    const paused = useSyncExternalStore(
        subscribeGamePause,
        gamePauseHeld,
        () => false
    );
    if (paused) return null;
    const walking = mode === "walk";
    return (
        <Hint
            data-game-overlay="movement"
            data-game-overlay-edge="right"
            role="note"
            aria-label={
                walking
                    ? "Move with WASD or the arrow keys."
                    : "Move this way with WASD. Use the up and down arrows to change altitude."
            }
        >
            <div aria-hidden="true">
                {!walking && "Move this way"}
                <div className="keys">
                    {letters.map((letter, i) => (
                        <kbd key={letter}>
                            {walking ? (
                                <>
                                    <span>{letter}</span>
                                    <span>{arrows[i]}</span>
                                </>
                            ) : (
                                letter
                            )}
                        </kbd>
                    ))}
                </div>
            </div>
            {!walking && (
                <div aria-hidden="true">
                    Up / Down
                    <div className="height">
                        <kbd>↑</kbd>
                        <kbd>↓</kbd>
                    </div>
                </div>
            )}
        </Hint>
    );
}

// Cross-fade the legends in place. The keycaps never flash or shift.
const swap = keyframes`
    0%, 45%, 100% { opacity: 1; }
    50%, 95% { opacity: 0; }
`;

const Hint = styled.div`
    position: fixed;
    bottom: ${nativeChatBottom};
    right: max(${game.edge}px, env(safe-area-inset-right));
    display: flex;
    gap: 20px;
    color: ${game.color.ink};
    font: ${game.font.weight.line} ${game.font.size.line}px / 1.4
        ${game.font.sans};
    text-shadow: ${game.prompt.textShadow};
    text-align: center;
    user-select: none;
    pointer-events: none;
    &::before {
        content: "";
        position: absolute;
        inset: -32px -44px;
        background: ${game.prompt.halo};
        z-index: -1;
    }
    .keys,
    .height {
        display: grid;
        justify-content: center;
        gap: 4px;
        margin-top: 8px;
    }
    .keys {
        grid-template-columns: repeat(3, auto);
    }
    .keys kbd:first-child {
        grid-column: 2;
    }
    .keys kbd:nth-child(2) {
        grid-column: 1;
    }
    kbd {
        ${gameKey}
        width: 30px;
        height: 30px;
        padding: 0;
        border-radius: ${base.radius.inset}px;
        box-shadow: ${game.prompt.keyShadow};
        font-size: ${base.font.size.body}px;
    }
    kbd span {
        grid-area: 1 / 1;
        animation: ${swap} 4s linear infinite;
    }
    kbd span + span {
        animation-delay: -2s;
    }
    .height kbd,
    kbd span + span {
        font-size: ${game.prompt.iconSize}px;
    }
    @media (max-width: 980px) {
        bottom: ${aboveDockBottom};
    }
    @media (prefers-reduced-motion: reduce) {
        kbd span {
            animation: none;
        }
        .keys kbd:has(span) {
            width: 42px;
            display: flex;
            gap: 4px;
            justify-content: center;
        }
    }
`;
