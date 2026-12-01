import { baseTokens as base } from "./base";

/**
 * The game interface over a world: world-script HUD lines, key prompts,
 * toasts and the big-moment banner, and later the games kit. Small,
 * warm soft glass that lets the world stay the colourful part; keys are
 * white discs. Type is Plus Jakarta Sans, self-hosted as
 * "Oncyber Game Sans" (styles/globals.css).
 */
export const gameTokens = {
    font: {
        sans: `"Oncyber Game Sans", ${base.font.sans}`,
        size: { line: 13, key: 11 },
        weight: { line: 650, key: 800, banner: 800 },
    },
    color: {
        ink: "#ffffff",
        keyFill: "#ffffff",
        keyInk: "#1b1b1a",
    },
    glass: {
        tint: "rgba(40, 36, 32, 0.36)",
        blur: "blur(16px) saturate(1.5)",
        edge: "inset 0 0 0 1px #ffffff29, inset 0 1px 0 #ffffff38",
        shadow: "0 4px 14px #00000024",
        textShadow: "0 1px 2px #0000002e",
    },
    banner: {
        size: "clamp(34px, 5.6vw, 60px)",
        textShadow: "0 2px 18px #00000052, 0 1px 2px #00000040",
    },
    radius: { line: 12, key: 10 },
    key: { size: 20 },
    motion: {
        lineIn: "220ms cubic-bezier(0.2, 0.9, 0.3, 1.15)",
        bannerIn: "420ms cubic-bezier(0.2, 0.9, 0.25, 1.2)",
    },
} as const;
