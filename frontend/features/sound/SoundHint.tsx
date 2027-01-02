import { useSyncExternalStore } from "react";
import styled from "styled-components";
import { gameTokens } from "@styles/tokens";
import { aboveDockBottom } from "@features/content-host/experienceChrome";
import { soundHintState, subscribeSoundHint } from "./soundHintStore";

/**
 * "Mute Sound [M]" over the world, in the look of the artwork prompt (a
 * key disc and a title on a soft halo, no panel). Centered above the dock,
 * clear of the pointer hint. Touch screens have no M key: nothing shows.
 */
export default function SoundHint() {
    const state = useSyncExternalStore(
        subscribeSoundHint,
        soundHintState,
        () => null
    );
    if (!state) return null;
    const title =
        state.kind === "hint"
            ? "Mute Sound"
            : state.muted
            ? "Sound off"
            : "Sound on";
    return (
        <Prompt
            role="status"
            data-sound-hint={state.kind}
            data-game-overlay="sound-hint"
            data-game-overlay-edge="bottom"
        >
            <span className="key" aria-hidden="true">
                M
            </span>
            <span className="title">{title}</span>
            {state.kind === "hint" && (
                <span className="sr">Press M to turn the sound off.</span>
            )}
        </Prompt>
    );
}

const P = gameTokens.prompt;

const Prompt = styled.div`
    position: fixed;
    z-index: 5;
    left: 50%;
    bottom: calc(${aboveDockBottom} + 56px);
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: ${P.gap}px;
    padding: 6px 10px;
    color: ${gameTokens.color.ink};
    font-family: ${gameTokens.font.sans};
    text-shadow: ${P.textShadow};
    pointer-events: none;
    user-select: none;
    &::before {
        content: "";
        position: absolute;
        inset: -14px -24px;
        z-index: -1;
        background: ${P.halo};
    }
    .key {
        flex: 0 0 auto;
        display: grid;
        place-items: center;
        box-sizing: border-box;
        width: ${P.keySize}px;
        height: ${P.keySize}px;
        border-radius: 50%;
        background: ${P.keyFill};
        box-shadow: inset 0 0 0 1.5px ${P.keyRing}, ${P.keyShadow};
        font-size: ${gameTokens.font.size.line}px;
        font-weight: ${gameTokens.font.weight.key};
        line-height: 1;
        text-shadow: none;
    }
    .title {
        white-space: nowrap;
        font-size: ${P.titleSize}px;
        font-weight: ${P.titleWeight};
        letter-spacing: 0.01em;
        line-height: 1.2;
    }
    .sr {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
    }
    @media (hover: none) and (pointer: coarse) {
        display: none;
    }
`;
