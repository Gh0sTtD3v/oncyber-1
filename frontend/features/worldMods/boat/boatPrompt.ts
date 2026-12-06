import { baseTokens as base, lobbyTokens } from "@styles/tokens";

export type BoatPromptState = "hidden" | "board" | "driving";

/**
 * The boat's one control on the page: a pill at the bottom of the screen
 * that says how to take the helm or leave it, and does so when pressed (the
 * only way on a touch screen). Plain DOM, since world code runs outside the
 * React tree.
 */
export function createBoatPrompt(onPress: () => void) {
    const touch =
        typeof matchMedia === "function" &&
        matchMedia("(pointer: coarse)").matches;
    const glass = lobbyTokens.glass;
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.gameOverlay = "boat-prompt";
    Object.assign(button.style, {
        position: "fixed",
        zIndex: "5",
        left: "50%",
        // one row above the engine's own hints ("Click to look around")
        bottom: "max(130px, calc(env(safe-area-inset-bottom) + 122px))",
        transform: "translateX(-50%)",
        width: "max-content",
        maxWidth: "calc(100% - 32px)",
        minHeight: touch ? "44px" : "36px",
        boxSizing: "border-box",
        padding: "10px 16px",
        border: "0",
        borderRadius: "999px",
        color: base.color.white,
        background: glass.tint,
        boxShadow: `inset 0 0 0 1px ${base.color.line.default}, ${glass.shadow}`,
        textShadow: glass.textShadow,
        font: "inherit",
        fontSize: "12px",
        lineHeight: "16px",
        textAlign: "center",
        cursor: "pointer",
        display: "none",
    } satisfies Partial<CSSStyleDeclaration>);
    button.addEventListener("click", (event) => {
        event.preventDefault();
        // keep the keyboard on the world, not on this button
        button.blur();
        onPress();
    });

    const key = (label: string) => {
        const kbd = document.createElement("kbd");
        kbd.textContent = label;
        Object.assign(kbd.style, {
            margin: "0 3px",
            padding: "0 4px",
            border: "1px solid #ffffff30",
            borderRadius: "4px",
            font: `11px/16px ${base.font.mono}`,
        });
        return kbd;
    };
    const fill = (...parts: (string | HTMLElement)[]) => {
        button.replaceChildren(...parts);
    };

    let state: BoatPromptState = "hidden";
    return {
        element: button,
        set(next: BoatPromptState) {
            if (next === state) return;
            state = next;
            if (next === "hidden") {
                button.style.display = "none";
                return;
            }
            if (!button.isConnected) document.body.appendChild(button);
            button.style.display = "block";
            if (next === "board") {
                button.setAttribute("aria-label", "Drive the boat");
                if (touch) fill("Drive the boat");
                else fill("Press ", key("G"), " to drive the boat");
            } else {
                button.setAttribute("aria-label", "Leave the boat");
                if (touch) fill("Leave the boat");
                else
                    fill(
                        key("W"),
                        key("A"),
                        key("S"),
                        key("D"),
                        " steer · ",
                        key("Shift"),
                        " boost · ",
                        key("G"),
                        " leave"
                    );
            }
        },
        dispose() {
            button.remove();
        },
    };
}
