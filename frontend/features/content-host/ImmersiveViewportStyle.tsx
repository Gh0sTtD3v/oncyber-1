import { createGlobalStyle } from "styled-components";
import { gameTokens } from "@styles/tokens";

/*
 * Over a world (the lobby and every space) Oncyber's own interface speaks
 * the game interface's type: the brand faces are pointed at Plus Jakarta
 * Sans while this style is mounted, so the header, dock, chat, panels and
 * the game HUD read as one layer. The landing grid and the docs keep the
 * brand faces. Declared after the brand's own @font-face rules, so these
 * win for the same family and weight.
 */
const worldFaces = ["Oncyber Sans", "Aeonik"]
    .map((family) =>
        gameTokens.font.files
            .map(
                (file) => `
    @font-face {
        font-family: "${family}";
        font-weight: 300 800;
        font-style: normal;
        font-display: swap;
        src: url("${file.url}") format("woff2");
        unicode-range: ${file.range};
    }`
            )
            .join("")
    )
    .join("");

/** Keep wheel/touch overscroll on the world instead of exposing the document. */
const ImmersiveViewportStyle = createGlobalStyle`
    ${worldFaces}
    html,
    body {
        overflow: hidden;
        overscroll-behavior: none;
        background-color: #050607;
    }
`;

export default ImmersiveViewportStyle;
