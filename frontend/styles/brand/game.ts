import { css } from "styled-components";
import { gameTokens as game, lobbyTokens as lobby } from "@styles/tokens";

/**
 * Pieces of the interface over a world, shared by Oncyber's own controls
 * and the game HUD: a key drawn as a white disc (a wide key is a pill),
 * and the soft-glass card that holds rows of keys.
 */
export const gameKey = css`
    display: inline-grid;
    place-items: center;
    box-sizing: border-box;
    min-width: ${game.key.size}px;
    height: ${game.key.size}px;
    padding: 0 7px;
    border-radius: ${game.radius.key}px;
    background: ${game.color.keyFill};
    color: ${game.color.keyInk};
    font-family: ${game.font.sans};
    font-size: ${game.font.size.key}px;
    font-weight: ${game.font.weight.key};
    line-height: 1;
    text-shadow: none;
    text-transform: none;
`;

/**
 * The soft glass behind a HUD pill or a prompt over the world: a light warm
 * tint with a blur. Blur samples the live canvas every frame, so where
 * frames are scarce (touch devices, or the engine has lowered its
 * resolution: three/utils/leanUi.ts) a denser flat tint stands in.
 */
export const gameGlass = css`
    background: ${game.glass.tint};
    backdrop-filter: ${game.glass.blur};
    -webkit-backdrop-filter: ${game.glass.blur};
    box-shadow: ${game.glass.edge}, ${game.glass.shadow};
    color: ${game.color.ink};
    font-family: ${game.font.sans};
    text-shadow: ${game.glass.textShadow};
    @media (pointer: coarse) {
        background: ${game.glass.solidTint};
        backdrop-filter: none;
        -webkit-backdrop-filter: none;
    }
    html[data-lean-ui] & {
        background: ${game.glass.solidTint};
        backdrop-filter: none;
        -webkit-backdrop-filter: none;
    }
`;

export const gameCard = css`
    border-radius: ${game.radius.line + 4}px;
    background: ${lobby.glass.tint};
    box-shadow: ${game.glass.edge}, ${game.glass.shadow};
    color: ${game.color.ink};
    font-family: ${game.font.sans};
    text-shadow: ${game.glass.textShadow};
`;
