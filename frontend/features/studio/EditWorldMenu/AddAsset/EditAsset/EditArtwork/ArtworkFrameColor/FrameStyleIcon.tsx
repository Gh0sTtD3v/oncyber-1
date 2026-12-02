import type { PickedStyle } from "./frameEditorMachine";

/**
 * A small drawing of each frame style, in the line style of the Studio
 * asset dock icons (24 px grid, 2 px round strokes, currentColor).
 */
const glyphs: Record<PickedStyle, JSX.Element> = {
    // The art alone: a landscape with no edge around it.
    none: (
        <>
            <path d="m3 18 5.5-6 4 4 2.5-2.5L21 19" />
            <circle cx="16" cy="7" r="2" />
        </>
    ),
    // One thin border right against the art.
    flat: (
        <>
            <rect x="3" y="3" width="18" height="18" rx="1" />
            <path d="m7 16 3-3.5 2.5 2.5 1.5-1.5L17 16" strokeWidth="1.5" />
        </>
    ),
    // A moulding with a wide mat around a smaller picture.
    gallery: (
        <>
            <rect x="3" y="3" width="18" height="18" rx="1" />
            <rect x="8" y="8" width="8" height="8" strokeWidth="1.5" />
        </>
    ),
    // A carved frame: wide band, ornaments at the corners and sides.
    lobby: (
        <>
            <rect x="4.5" y="4.5" width="15" height="15" />
            <rect x="8.5" y="8.5" width="7" height="7" strokeWidth="1.5" />
            <g fill="currentColor" stroke="none">
                <circle cx="4.5" cy="4.5" r="2.25" />
                <circle cx="19.5" cy="4.5" r="2.25" />
                <circle cx="4.5" cy="19.5" r="2.25" />
                <circle cx="19.5" cy="19.5" r="2.25" />
                <circle cx="12" cy="4.5" r="1.5" />
                <circle cx="12" cy="19.5" r="1.5" />
                <circle cx="4.5" cy="12" r="1.5" />
                <circle cx="19.5" cy="12" r="1.5" />
            </g>
        </>
    ),
    // A deep box seen at an angle.
    shadowbox: (
        <>
            <path d="M3 8h13v13H3Z" />
            <path d="M3 8l5-5h13v13l-5 5M16 8l5-5" />
            <rect x="6.5" y="11.5" width="6" height="6" strokeWidth="1.5" />
        </>
    ),
    // A hairline metal edge with a glint.
    metal: (
        <>
            <rect
                x="3"
                y="5"
                width="16"
                height="16"
                rx="0.5"
                strokeWidth="1.5"
            />
            <rect x="6.5" y="8.5" width="9" height="9" strokeWidth="1.5" />
            <path d="M20 1.5v5M17.5 4h5" strokeWidth="1.5" />
        </>
    ),
};

export function FrameStyleIcon({
    style,
    size = 22,
}: {
    style: PickedStyle;
    size?: number;
}) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
        >
            {glyphs[style]}
        </svg>
    );
}
