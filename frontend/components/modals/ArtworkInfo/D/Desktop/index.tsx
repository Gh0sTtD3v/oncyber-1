import styled, { createGlobalStyle, css } from "styled-components";
import { baseTokens as base } from "@styles/tokens";
import React, { useEffect, useRef } from "react";
import IconImg from "@ui/components/IconImg";
import { brandFoundation } from "@styles/brand";
import { experienceControl } from "@features/content-host/experienceChrome";
import { ArtworkMarketplace } from "../components/ArtworkMarketplace";
import { ArtworkHistory } from "../components/ArtworkHistory";
import { ArtworkDescription } from "./ArtworkDescription";
import { ShareButton } from "../components/ShareButton";
import { Ownership } from "../components/Ownership";
import { ArtworkInfoProps } from "../../types";
import { useArtworkInfo } from "../ArtworkContext";
import {
    ArtworkCreditAction,
    ArtworkCreditFacts,
} from "../components/ArtworkCredit";
import { artworkCredit } from "@components/_3DExhibit-v2/three/factory/border/galleryFrame";

export function ArtworkInfoDesktop({
    toggle,
}: Pick<ArtworkInfoProps, "toggle"> & Partial<ArtworkInfoProps>) {
    const ref = useRef<HTMLDivElement>(null);
    const closeRef = useRef<HTMLButtonElement>(null);
    const { marketplace, asset } = useArtworkInfo();
    const credit = artworkCredit(asset);
    useEffect(() => {
        const previous = document.activeElement as HTMLElement;
        // On touch, focusing the close button draws its ring on every open;
        // the panel takes focus instead, so Escape and screen readers work.
        const touch = window.matchMedia?.("(pointer: coarse)").matches;
        (touch ? ref.current : closeRef.current)?.focus({
            preventScroll: true,
        });
        return () => {
            if (previous?.isConnected) previous.focus({ preventScroll: true });
        };
    }, []);

    return (
        <Container
            ref={ref}
            data-artwork-details
            tabIndex={-1}
            role="region"
            aria-label="Artwork details"
            onKeyDown={(event) => {
                if (event.key !== "Escape") return;
                event.preventDefault();
                event.stopPropagation();
                toggle(false);
            }}
            onClick={(event) => {
                if (event.target === ref.current) toggle(false);
            }}
        >
            <HideWorldControls />
            <ArriveKeyframes />
            <TopBar>
                <ShareButton />
                <Control
                    ref={closeRef}
                    type="button"
                    aria-label="Close artwork details"
                    title="Close"
                    onClick={() => toggle(false)}
                >
                    <IconImg className="img" name="x" size={18} />
                </Control>
            </TopBar>
            <Details
                onClick={(event) => {
                    if (event.target === event.currentTarget) toggle(false);
                }}
            >
                <div className="left">
                    <ArtworkDescription />
                    <Ownership />
                </div>
                {!marketplace && credit && (
                    <>
                        <div className="center">
                            <ArtworkCreditFacts credit={credit} />
                        </div>
                        <div className="right credit-action">
                            <ArtworkCreditAction credit={credit} />
                        </div>
                    </>
                )}
                {marketplace && (
                    <>
                        <div className="center">
                            <ArtworkMarketplace />
                        </div>
                        <div className="right">
                            <ArtworkHistory className="history-fade" />
                        </div>
                    </>
                )}
            </Details>
        </Container>
    );
}

const Container = styled.div`
    ${brandFoundation}
    --artwork-summary-title-size: 16px;
    --artwork-summary-title-leading: 22px;
    --artwork-summary-description-size: 13px;
    --artwork-summary-description-leading: 20px;
    position: fixed;
    inset: 0;
    z-index: 1000000000;
    isolation: isolate;
    box-sizing: border-box;
    height: 100dvh;
    padding: max(16px, env(safe-area-inset-top))
        max(16px, env(safe-area-inset-right))
        max(20px, env(safe-area-inset-bottom))
        max(16px, env(safe-area-inset-left));
    color: var(--oc-ink);
    font-family: var(--oc-font);
    display: flex;
    flex-direction: column;
    gap: 16px;
    outline: none;

    /* A U-shaped shade protects the metadata even when the world is bright:
       dark along the bottom and up the lower sides, light over the artwork
       in the middle, and nothing above it. */
    &::before {
        content: "";
        position: fixed;
        inset: 0;
        z-index: -1;
        pointer-events: none;
        background: linear-gradient(
                180deg,
                rgba(4, 5, 7, 0) 70%,
                rgba(4, 5, 7, 0.7) 100%
            ),
            radial-gradient(
                ellipse 62% 78% at 50% 34%,
                rgba(4, 5, 7, 0) 50%,
                rgba(4, 5, 7, 0.55) 80%,
                rgba(4, 5, 7, 0.9) 100%
            );
        -webkit-mask-image: linear-gradient(
            to bottom,
            transparent 28%,
            #000 60%
        );
        mask-image: linear-gradient(to bottom, transparent 28%, #000 60%);
    }

    /* On a phone the details take the lower half over a world that may be
       bright: the shade starts higher and is darker under the text. */
    @media (max-width: 700px) {
        &::before {
            background: linear-gradient(
                180deg,
                rgba(4, 5, 7, 0) 0%,
                rgba(4, 5, 7, 0.6) 45%,
                rgba(4, 5, 7, 0.88) 100%
            );
            -webkit-mask-image: linear-gradient(
                to bottom,
                transparent 30%,
                #000 62%
            );
            mask-image: linear-gradient(to bottom, transparent 30%, #000 62%);
        }
    }
`;

// The details overlay is transparent around the artwork. Hide the normal HUD
// while it is mounted so its buttons cannot show or receive focus underneath.
const HideWorldControls = createGlobalStyle`
    [data-experience-chrome],
    .chat-container,
    [data-world-tips],
    .mobile-joystick,
    .jump-btn {
        display: none !important;
    }
`;

/**
 * How the screen's parts arrive once the camera has reached the work: the
 * dock panels' rise and fade (lobby/lobbyPanelStyles.ts), one column after
 * another.
 */
const STAGGER_MS = 50;
const arrive = (order: number) => css`
    animation: artwork-details-arrive ${base.motion.enter + 80}ms
        ${base.motion.ease} ${order * STAGGER_MS}ms both;
    @media (prefers-reduced-motion: reduce) {
        animation-name: artwork-details-fade;
    }
`;

/**
 * The history arrives a row at a time, from the newest at the bottom up,
 * once its column has started. Rows past the first few, which sit under the
 * fade at the top, share the last delay so a long history doesn't trickle.
 */
const HISTORY_ROW_MS = 55;
const HISTORY_ROWS_STAGGERED = 8;
/** The row count from which the history fades out at the top. */
const HISTORY_FADE_FROM_ROW = 6;
const historyRows = () => css`
    & > * {
        ${arrive(2)}
        animation-delay: ${2 * STAGGER_MS +
        HISTORY_ROWS_STAGGERED * HISTORY_ROW_MS}ms;
    }
    ${Array.from(
        { length: HISTORY_ROWS_STAGGERED },
        (_, i) => `
    & > :nth-child(${i + 1}) {
        animation-delay: ${2 * STAGGER_MS + i * HISTORY_ROW_MS}ms;
    }`
    ).join("")}
`;

const ArriveKeyframes = createGlobalStyle`
    @keyframes artwork-details-arrive {
        from {
            opacity: 0;
            translate: 0 10px;
        }
        to {
            opacity: 1;
            translate: 0 0;
        }
    }
    @keyframes artwork-details-fade {
        from {
            opacity: 0;
        }
    }
`;

const Details = styled.div`
    min-height: 0;
    flex: 1;
    display: grid;
    /* The side columns match, so the middle (price and buttons) sits on the
       screen's centre line. */
    grid-template-columns: minmax(0, 420px) minmax(0, 1fr) minmax(0, 420px);
    align-items: end;
    align-content: safe end;
    gap: clamp(24px, 2.5vw, 48px);
    padding: 0 8px 4px;
    overflow-y: auto;
    overscroll-behavior: contain;

    & > .left {
        ${arrive(0)}
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 16px;
    }

    .left .d-artwork-ownership > div {
        --min-item-width: 0px;
        --max-item-width: 100%;
        width: 100%;
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
    }
    .left .column,
    .left .li-desc {
        min-width: 0;
    }
    .left .li-card {
        width: 100%;
    }
    .left .li-link,
    .left .li-label {
        max-width: 100%;
    }

    & > .center {
        ${arrive(1)}
        min-width: 0;
        width: 100%;
        max-width: 420px;
        justify-self: center;
    }
    .center .artwork-order-info {
        flex-direction: column;
        align-items: center;
        gap: 12px;
    }
    .center .price-info {
        align-items: center;
    }
    .center .artwork-order-actions {
        justify-content: center;
        flex-wrap: wrap;
        gap: 10px;
    }

    & > .right {
        ${arrive(2)}
        min-width: 0;
        width: 100%;
        max-width: 320px;
        justify-self: end;
    }
    .history-fade {
        flex-direction: column-reverse;
        padding-right: 0;
        width: 100%;
        min-width: 0;
        max-height: min(460px, 52dvh);
        overflow-y: auto;
        scrollbar-width: thin;
        ${historyRows()}
    }
    /* Only a long history fades out at the top; a few rows show in full. */
    .history-fade:has(> :nth-child(${HISTORY_FADE_FROM_ROW})):not(:hover) {
        mask-image: linear-gradient(to bottom, transparent, #000 16%);
    }

    @media (max-width: 1100px) {
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        & > .right:not(.credit-action) {
            display: none;
        }
        & > .right.credit-action {
            grid-column: 1 / -1;
        }
    }

    @media (max-width: 700px) {
        --artwork-summary-title-size: 14px;
        --artwork-summary-title-leading: 20px;
        --artwork-summary-description-size: 12px;
        --artwork-summary-description-leading: 18px;
        padding: 0;
        grid-template-columns: minmax(0, 1fr);
        align-content: safe end;
        gap: 20px;
        overflow-y: auto;

        & > .center {
            max-width: none;
        }
        .center .artwork-order-info {
            flex-direction: column;
            align-items: center;
            gap: 12px;
        }
        .center .price-info,
        .center .price-info .label {
            align-items: center;
            text-align: center;
        }
        .center .artwork-order-actions {
            flex: none;
            width: 100%;
            justify-content: center;
            flex-wrap: wrap;
            gap: 10px;
        }
        .center .artwork-order-actions > a,
        .center .artwork-order-actions > button {
            flex: 1 1 0;
            max-width: 220px;
            justify-content: center;
        }
        /* A work with Studio details: its facts and website centre too. */
        & > .right.credit-action > * {
            justify-content: center;
        }
    }

    /* A phone on its side: summary on the left, price and buttons on the
       right, both on the bottom line. */
    @media (max-height: 500px) and (orientation: landscape) {
        grid-template-columns: minmax(0, 1fr) minmax(0, 340px);
        align-items: end;
        & > .center {
            justify-self: end;
        }
        & > .right.credit-action {
            grid-column: auto;
        }
        .center .artwork-order-info {
            flex-direction: column;
            align-items: flex-end;
            gap: 10px;
        }
        .center .price-info,
        .center .price-info .label {
            align-items: flex-end;
            text-align: right;
        }
        .center .artwork-order-actions {
            flex: none;
            justify-content: flex-end;
        }
    }

    @media (pointer: coarse) {
        .artwork-order-actions > a,
        .artwork-order-actions > button,
        .artwork-credit-action a {
            height: 44px;
        }
    }
`;

const TopBar = styled.div`
    ${arrive(1)}
    position: relative;
    z-index: 1;
    flex-shrink: 0;
    align-self: flex-end;
    display: flex;
    gap: 8px;
`;

const Control = styled.button`
    ${experienceControl}
    padding: 0;
    @media (pointer: coarse) {
        width: 44px;
        height: 44px;
    }
    & .img {
        filter: invert(1);
    }
`;
