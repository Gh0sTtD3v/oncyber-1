/**
 * Shared base for every Oncyber surface. Landing, lobby and studio each build
 * their own set on top of these values. See docs/brand/tokens.md.
 */
export const baseTokens = {
    font: {
        sans: '"Oncyber Sans", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif',
        mono: '"Oncyber Mono", "SpaceMono Fallback", "SFMono-Regular", monospace',
        /**
         * Oncyber Sans is Allo (SIL OFL, in the repo, docs/fonts.md): one
         * variable file for every upright weight (100-900, optical size
         * follows the font size), and true obliques for the italic weights
         * we use. globals.css declares the faces once for the whole app.
         */
        files: {
            sans: "/fonts/Allo/Allo-Variable.woff2",
            italic: "/fonts/Allo/Allo-Oblique.woff2",
            mediumItalic: "/fonts/Allo/Allo-MediumOblique.woff2",
            boldItalic: "/fonts/Allo/Allo-BoldOblique.woff2",
            mono: "/fonts/SpaceMono/SpaceMono-Regular.woff2",
        },
        size: { micro: 10, xs: 11, sm: 12, md: 13, body: 14 },
        weight: { regular: 400, medium: 500, bold: 700 },
    },
    color: {
        white: "#fff",
        black: "#000",
        ink: "#f3f3f1",
        secondary: "#c2c2bd",
        muted: "#93938e",
        /** Light surface and its ink: paper cards and solid white actions. */
        paper: "#fafaf8",
        paperInk: "#20201e",
        /** Behind a framed game or world until it draws. */
        frame: "#0b0d12",
        /**
         * The cover over a framed game or world while it loads: the same
         * colour, a breath short of opaque. A browser slows a frame from
         * another origin to a couple of frames a second while something
         * opaque covers it all, and a game or world loads by frames
         * (features/worlds/worldFrames.ts has the measurement).
         */
        frameCover: "#0b0d12fc",
        accent: "#2567ff",
        accentStart: "#3975ff",
        accentEnd: "#1854e8",
        accentGlow: "#2567ff26",
        /**
         * Create accent; with the lobby green and action blue it reads as RGB.
         * Also the red lens of the "Jump in" 3D glasses, so the two always match.
         */
        accentCreate: "#ff3b3b",
        /** Blue lens of the "Jump in" 3D glasses. */
        anaglyphBlue: "#2f8bff",
        selectionStart: "#38efce",
        selectionEnd: "#ceef00",
        /** White hairlines on dark surfaces, by strength. */
        line: {
            faint: "#ffffff0a",
            subtle: "#ffffff12",
            soft: "#ffffff18",
            default: "#ffffff24",
            strong: "#ffffff2e",
            hover: "#ffffff66",
            selected: "#ffffff99",
        },
    },
    radius: { inset: 8, control: 12, card: 16, panel: 24 },
    motion: {
        fast: 120,
        standard: 180,
        enter: 220,
        ease: "cubic-bezier(0.2, 0.8, 0.2, 1)",
    },
    focus: { width: 2, offset: 2, offsetLoose: 3 },
    breakpoint: { phone: 550, compact: 700 },
} as const;

export type BaseTokens = typeof baseTokens;
