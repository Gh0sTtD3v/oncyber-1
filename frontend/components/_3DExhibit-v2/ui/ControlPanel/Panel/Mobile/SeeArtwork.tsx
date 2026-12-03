import React from "react";
import styled from "styled-components";
import { motion } from "framer-motion";
import { useCyberTranslation } from "@components/context/I18nContext";
import { useWorld } from "@components/_3DExhibit-v2/hooks/useWorld";
import { artworkTitle } from "@components/modals/ArtworkInfo/artworkTitle";
import IconImg from "@ui/components/IconImg";
import { brandFoundation } from "@styles/brand";
import { gameGlass } from "@styles/brand/game";
import { baseTokens as base, gameTokens } from "@styles/tokens";
import { usePanel } from "../../context/PanelProvider";
import useArtworkInfoBulle from "../../ArtworkInfoBulle/useArtworkInfoBulle";

const game = gameTokens;
const info = game.info;

/** The label's rise, the dock panels' own (lobby/lobbyPanelStyles.ts). */
const ARRIVE = {
    duration: base.motion.enter / 1000,
    ease: [0.2, 0.8, 0.2, 1],
};

/**
 * The artwork you look at, on a phone: the desktop bubble's glass, just
 * under the header. A tap opens its details the way E does on desktop
 * (the camera flies to the work); a mintable work opens its mint sheet.
 */
export default function SeeArtwork({ artwork, exhibit, toggleArtworkInfo }) {
    const { t } = useCyberTranslation();
    const { setIsMobileArtworkInfoOpened } = usePanel();
    const world = useWorld();

    const { assetType, assetIcon, creator, moreDetails, hasDetails, title } =
        useArtworkInfoBulle({ artwork, exhibit, toggleArtworkInfo });

    const art = world.current
        ?.getArtworks()
        .find((a) => a.userData.id === artwork?.id);

    const opens =
        !!artwork?.mintable ||
        !!art?.infoAction ||
        assetType === "Nft" ||
        hasDetails;

    const open = () => {
        if (!opens) return;
        if (artwork?.mintable) {
            setIsMobileArtworkInfoOpened(true);
            return;
        }
        void moreDetails();
    };

    const name = title || artworkTitle(artwork);
    const maker =
        creator && (assetType === "Nft" || assetType === "Upload")
            ? `${assetType === "Upload" ? t`ADDED_BY` : t`CREATOR`}: ${creator}`
            : assetType === "Youtube"
            ? artwork?.collection?.name
            : null;

    return (
        <Row>
            <Label
                key="see-artwork"
                type="button"
                className="see-artwork"
                data-opens={opens || undefined}
                aria-label={opens ? `${name}, ${t`FOR_DETAILS`}` : name}
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={ARRIVE}
                onClick={open}
            >
                <img src={assetIcon} className="icon" alt="" />
                <span className="text">
                    <span className="name">{name}</span>
                    {maker && <span className="maker">{maker}</span>}
                </span>
                {opens && (
                    <IconImg
                        className="more"
                        mode="light"
                        name="chevron-right"
                        size={16}
                    />
                )}
            </Label>
        </Row>
    );
}

/* A full-width row centres the label: framer-motion writes its own
   transform, so the label itself can't be centred with one. */
const Row = styled.div`
    position: fixed;
    /* Under the header's controls row (22px from the top, 44px tall). */
    top: calc(max(22px, env(safe-area-inset-top)) + 52px);
    left: 0;
    right: 0;
    z-index: 10011;
    display: flex;
    justify-content: center;
    padding: 0 16px;
    pointer-events: none;
`;

const Label = styled(motion.button)`
    ${brandFoundation}
    ${gameGlass}
    pointer-events: auto;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    max-width: min(${info.wideWidth}px, 100%);
    height: ${info.height}px;
    padding: 0 12px 0 10px;
    border: 0;
    border-radius: ${game.radius.line}px;
    font: inherit;
    text-align: left;
    -webkit-tap-highlight-color: transparent;

    &[data-opens] {
        cursor: pointer;
    }
    &[data-opens]:active {
        filter: brightness(1.25);
    }
    &:focus-visible {
        outline: ${base.focus.width}px solid ${game.color.ink};
        outline-offset: ${base.focus.offset}px;
    }

    .icon {
        flex-shrink: 0;
        /* Height only, as in the desktop bubble: the badges aren't square. */
        width: auto;
        max-width: 32px;
        height: 24px;
        object-fit: contain;
        opacity: 0.85;
    }
    .text {
        display: flex;
        flex-direction: column;
        min-width: 0;
    }
    .name,
    .maker {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .name {
        font-size: ${info.titleSize}px;
        font-weight: ${info.titleWeight};
        line-height: 17px;
    }
    .maker {
        color: ${game.color.dim};
        font-size: ${info.whoSize + 1}px;
        font-weight: ${info.whoWeight};
        line-height: 14px;
    }
    .more {
        flex-shrink: 0;
        margin-left: 2px;
        opacity: 0.7;
    }
`;
