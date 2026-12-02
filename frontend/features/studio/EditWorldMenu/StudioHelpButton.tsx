import styled from "styled-components";
import { studioTokens as studio } from "@styles/tokens";
import { tx } from "@components/context/I18nContext";

/** Where Studio's "?" button sends people: the Oncyber community Discord. */
export const STUDIO_HELP_URL = "https://discord.gg/YTpSRnB65U";

/**
 * A round "?" in Studio's bottom-right corner that opens our Discord in a
 * new tab, for questions about building a space.
 */
export function StudioHelpButton() {
    return (
        <Help
            href={STUDIO_HELP_URL}
            target="_blank"
            rel="noopener noreferrer"
            title={tx("Help on Discord")}
            aria-label={tx("Help on Discord")}
        >
            <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                focusable="false"
            >
                <circle cx="12" cy="12" r="9.5" />
                <path d="M9.3 9.2a2.75 2.75 0 0 1 5.35.9c0 1.85-2.65 2.4-2.65 4" />
                <circle cx="12" cy="17.25" r="0.6" fill="currentColor" />
            </svg>
        </Help>
    );
}

/* The size and surface of the map view switch beside it. */
const Help = styled.a`
    position: fixed;
    right: 16px;
    bottom: 16px;
    z-index: 1000;

    @media (min-width: 601px) {
        body:has(.has-details) & {
            right: calc(16px + min(340px, 100vw - 12px) + 12px);
        }
    }

    box-sizing: border-box;
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border: 1px solid var(--studio-line, ${studio.color.line});
    border-radius: 50%;
    background: var(--studio-inset, ${studio.color.inset});
    box-shadow: var(--panel-shadow);
    color: var(--studio-muted, ${studio.color.muted});
    transition: color 150ms ease, background-color 150ms ease;

    &:hover {
        color: var(--studio-ink, ${studio.color.ink});
        background: var(--studio-hover, ${studio.color.hover});
    }

    &:focus-visible {
        outline: ${studio.focus.width}px solid
            var(--studio-ink, ${studio.color.ink});
        outline-offset: ${studio.focus.offset}px;
    }

    /* Phones: under the map view switch, clear of the bottom sheets. */
    @media (max-width: 600px) {
        top: 220px;
        right: 12px;
        bottom: auto;
        z-index: 1;
        /* At least a 44 px touch target. */
        width: 44px;
        height: 44px;
    }
`;
