import { baseTokens as base } from "./base";

/**
 * The game interface over a world: world-script HUD lines, key prompts,
 * toasts and the big-moment banner, and later the games kit. Small,
 * warm soft glass that lets the world stay the colourful part; keys are
 * white discs. Type is the brand's own (Aeonik, with its open
 * fallback) at the weights the brand ships: regular and medium.
 */
export const gameTokens = {
    font: {
        sans: base.font.sans,
        size: { line: 13, key: 11 },
        weight: {
            line: base.font.weight.medium,
            key: base.font.weight.medium,
            banner: base.font.weight.medium,
        },
    },
    color: {
        ink: "#ffffff",
        keyFill: "#ffffff",
        keyInk: "#1b1b1a",
        /** Second line on glass: who made it, what a key does. */
        dim: "#ffffffa6",
        /** Hairline between parts of one pill. */
        rule: "#ffffff29",
    },
    glass: {
        tint: "rgba(38, 36, 34, 0.36)",
        blur: "blur(16px) saturate(1.5)",
        // Without the blur (phones, or a world that has lowered its
        // resolution to keep up), a denser tint keeps the text legible.
        solidTint: "rgba(38, 36, 34, 0.66)",
        edge: "inset 0 0 0 1px #ffffff29, inset 0 1px 0 #ffffff38",
        shadow: "0 4px 14px #00000024",
        textShadow: "0 1px 2px #0000002e",
    },
    banner: {
        size: "clamp(34px, 5.6vw, 60px)",
        textShadow: "0 2px 18px #00000052, 0 1px 2px #00000040",
    },
    radius: { line: 12, key: 10 },
    /**
     * A pill that names what you are looking at (an artwork's title and
     * who made it, with the key that opens it): the HUD's glass, as tall
     * as the dock's buttons so the bottom row lines up.
     */
    info: {
        height: 40,
        /** Helper width, when the title and maker share one line. */
        width: 340,
        /** Wide-screen width, title over maker. */
        wideWidth: 320,
        padX: 14,
        titleSize: 13,
        /** Quiet: a caption for what you look at, not a panel. */
        titleWeight: base.font.weight.medium,
        metaSize: 11,
        metaWeight: base.font.weight.medium,
        /** Who made it and who holds it: smaller and quieter than the title. */
        whoSize: 10,
        whoWeight: base.font.weight.regular,
    },
    /**
     * A prompt sitting straight on the world, beside the thing it acts on
     * (an artwork's bottom-right): a detailed key disc, an icon, a title.
     * No panel; a soft dark halo behind keeps it readable on any wall.
     */
    prompt: {
        keySize: 26,
        keyFill: "#1b1b1ad9",
        keyRing: "#ffffffeb",
        keyShadow: "0 1px 6px #00000073",
        iconSize: 18,
        titleSize: 14,
        titleWeight: base.font.weight.medium,
        titleWidth: 240,
        gap: 8,
        halo: "radial-gradient(closest-side, #00000052, #00000000)",
        textShadow: "0 1px 3px #000000a6, 0 0 12px #00000066",
        iconShadow: "drop-shadow(0 1px 2px #00000080)",
        /** Fades in and out, never pops. */
        fadeMs: 220,
        /** Stays this long after the look leaves the artwork. */
        lingerMs: 260,
        /** Drifts this far down as it fades out. */
        slidePx: 4,
        /** Share of the way to its new spot it moves each frame. */
        follow: 0.25,
    },
    /** Side margin of HUD corners: the same line the chat and dock sit on
     *  (content-host/experienceChrome.ts). */
    edge: 24,
    key: { size: 20 },
    motion: {
        lineIn: "220ms cubic-bezier(0.2, 0.9, 0.3, 1.15)",
        bannerIn: "420ms cubic-bezier(0.2, 0.9, 0.25, 1.2)",
    },
} as const;
