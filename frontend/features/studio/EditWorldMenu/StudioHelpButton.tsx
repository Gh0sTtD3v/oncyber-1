import styled from "styled-components";
import { tx } from "@components/context/I18nContext";
import ExperienceControlIcon from "@ui/components/ExperienceControlIcon";

/** Where Studio's "?" button sends people: the Oncyber community Discord. */
export const STUDIO_HELP_URL = "https://discord.gg/YTpSRnB65U";

/**
 * The About page's orbit mark with a "?" inside, in Studio's bottom-right
 * corner. The orbit is the button's edge, so there is no round border
 * behind it; it opens our Discord in a new tab, for
 * questions about building a space.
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
            <ExperienceControlIcon name="help" size={36} />
        </Help>
    );
}

/* The size of the map view switch beside it. */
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
    border-radius: 50%;
    color: var(--studio-ink, #f3f3f1);
    /* Bare like the About page's mark; the shadow keeps it readable over a
       bright scene. */
    filter: drop-shadow(0 1px 3px rgb(0 0 0 / 0.55));
    opacity: 0.86;
    transition: opacity 150ms ease, transform 150ms ease;

    &:hover {
        opacity: 1;
        transform: scale(1.06);
    }

    &:focus-visible {
        opacity: 1;
        outline: 2px solid var(--studio-focus, #5b8cff);
        outline-offset: 2px;
    }

    @media (prefers-reduced-motion: reduce) {
        transition: none;
        &:hover {
            transform: none;
        }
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
