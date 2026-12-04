import { useCyberTranslation } from "@components/context/I18nContext";
import { UserContext } from "@components/context/UserContext";
import { useWorld } from "@components/_3DExhibit-v2/hooks/useWorld";
import { IS_MOBILE } from "@components/_3DExhibit-v2/three/constants";
import { Divider } from "@ui/components/Divider";
import IconImg from "@ui/components/IconImg";
import { useContext, useEffect } from "react";
import styled, { css } from "styled-components";
import { brandFoundation } from "@styles/brand";
import { gameGlass } from "@styles/brand/game";
import { gameTokens } from "@styles/tokens";
import { Key } from "../shared/Key";
import MintArtworkInfoBulle from "../shared/MintArtworkInfoBulle";
import useArtworkInfoBulle from "../useArtworkInfoBulle";
import { bulleMotion } from "../bulleMotion";

const game = gameTokens;
const info = game.info;

export default function BasicArtworkInfoBulle({
    artwork,
    exhibit,
    toggleArtworkInfo,
    isPlaying,
    showArtworkInfo,
    leaving = false,
}) {
    const { user } = useContext(UserContext);
    const world = useWorld();

    const { t } = useCyberTranslation();

    const {
        assetType,
        assetIcon,
        creator,
        owner,
        moreDetails,
        hasDetails,
        title,
    } = useArtworkInfoBulle({
        exhibit,
        artwork,
        toggleArtworkInfo,
    });

    let content;

    if (artwork?.mintable) {
        content = (
            <MintArtworkInfoBulle moreDetails={moreDetails} artwork={artwork} />
        );
    } else if (assetType === "Nft" || assetType === "Upload") {
        content = (
            <div className="bulle-content" key={artwork?.id}>
                <img src={assetIcon} className="asset-icon" alt="" />
                <div className="artwork">
                    <p
                        className="artwork-name"
                        style={{ wordBreak: "break-word" }}
                    >
                        {title ||
                            artwork?.name ||
                            artwork?.collection?.name +
                                ` #${artwork?.token_id}`}
                    </p>

                    <OwnerWrapper>
                        {creator ? (
                            <span
                                className={`artwork-creator ${
                                    !owner || owner === "NullAddress"
                                        ? "full"
                                        : ""
                                }`}
                                style={{ wordBreak: "break-all" }}
                            >
                                <span className={`secondary`}>
                                    {" "}
                                    {assetType != "Upload"
                                        ? t`CREATOR`
                                        : t`ADDED_BY`}
                                    :{" "}
                                </span>{" "}
                                {creator}
                            </span>
                        ) : null}

                        {owner && owner != "NullAddress" ? (
                            <>
                                {creator ? (
                                    <Divider
                                        style={{
                                            margin: "0 6px",
                                            height: 10,
                                            background: game.color.rule,
                                        }}
                                        direction="vertical"
                                    />
                                ) : null}

                                <span className={`${!creator ? "full" : ""}`}>
                                    <span className={`ownerLabel `}>
                                        {t`OWNER`}:{" "}
                                    </span>
                                    {owner}
                                </span>
                            </>
                        ) : null}
                    </OwnerWrapper>
                </div>

                {
                    // Uploads show more only when Studio gave them details.
                    (assetType != "Upload" || hasDetails) && (
                        <>
                            <Divider
                                style={{
                                    margin: "0 12px",
                                    height: 14,
                                    background: game.color.rule,
                                }}
                                direction="vertical"
                            />

                            <Button
                                id="info-button"
                                aria-label={t`FOR_DETAILS`}
                                hasBorder={true}
                                data-artwork=""
                                onClick={(e) => toggleArtworkInfo(true)}
                            >
                                {IS_MOBILE ? (
                                    <IconImg
                                        mode="light"
                                        name="icon_tap"
                                        size={18}
                                    />
                                ) : (
                                    <Key>E</Key>
                                )}
                                {IS_MOBILE ? (
                                    <span>{t`FOR_DETAILS`}</span>
                                ) : null}
                            </Button>
                        </>
                    )
                }
            </div>
        );
    } else if (assetType === "Youtube" || assetType === "Website") {
        content = (
            <div className="bulle-content" key={artwork?.id}>
                <img src={assetIcon} className="asset-icon" alt="" />
                <div className="artwork">
                    <p
                        className="artwork-name"
                        style={{ wordBreak: "break-word" }}
                    >
                        {artwork?.name}
                    </p>

                    {assetType === "Youtube" ? (
                        <YoutubeOwnerWrapper>
                            <span className="secondary">By</span>{" "}
                            <span className="secondary-content">
                                {artwork.collection?.name}
                            </span>
                        </YoutubeOwnerWrapper>
                    ) : (
                        <YoutubeOwnerWrapper>
                            <span className="secondary-content">
                                {artwork.description}
                            </span>
                        </YoutubeOwnerWrapper>
                    )}
                </div>

                <Divider
                    style={{
                        margin: "0 12px",
                        height: 14,
                        background: game.color.rule,
                    }}
                    direction="vertical"
                />

                <Button
                    id="youtube-button"
                    hasBorder={false}
                    onClick={moreDetails}
                >
                    <Key>Esc</Key>
                    <span>{t`TO_CONTROL`}</span>
                </Button>
            </div>
        );
    } else {
        content = null;
    }

    return (
        <Container
            style={
                artwork?.mintable ? { height: "auto", padding: 12 } : undefined
            }
            isMobile={IS_MOBILE}
            data-leaving={leaving || undefined}
            className={
                !artwork || !isPlaying || showArtworkInfo || content == null
                    ? "hide artwork-info-bulle-container basic"
                    : "artwork-info-bulle-container basic"
            }
        >
            {content}
        </Container>
    );
}

const Container = styled.div<{
    isMobile: boolean;
}>`
    ${brandFoundation}
    ${gameGlass}
    ${bulleMotion}
    box-sizing: border-box;
    height: ${info.height}px;
    width: ${info.wideWidth}px;
    padding: 0 ${info.padX}px;
    border-radius: ${game.radius.line}px;
    display: flex;
    align-items: center;

    p {
        margin: 0;
        font-size: ${info.titleSize}px;
        font-weight: ${info.titleWeight};
        line-height: 17px;
    }

    & > div {
        display: flex;
        flex: 1;
        min-width: 0;
        align-items: center;
        justify-content: space-between;
    }

    .asset-icon {
        height: 24px;
        flex-shrink: 0;
        margin-right: 8px;
        opacity: 0.85;
    }

    .artwork {
        width: 8em;
        flex: 1;
        min-width: 0;
    }

    .artwork-name {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
`;

const Button = styled.button<{ hasBorder: boolean; isMultiplayer?: boolean }>`
    color: ${game.color.ink} !important;
    background: none;
    border: none;
    padding: 0;
    display: inline-flex;
    gap: 6px;
    align-items: center;
    white-space: nowrap;
    font: inherit;
    cursor: pointer;

    & > span {
        color: ${game.color.dim};
        font-size: ${info.metaSize}px;
        font-weight: ${info.metaWeight};
    }
`;

const OwnerWrapper = styled.div`
    display: flex;
    align-items: center;
    margin-top: 1px;

    & > span {
        font-size: ${info.whoSize}px;
        font-weight: ${info.whoWeight};
        line-height: 14px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: ${game.color.dim};
        max-width: 50%;

        &.full {
            width: 100%;
            max-width: 100%;
        }
    }

    /* "Creator:" and "Owner:" sit back behind the names. */
    .secondary,
    .ownerLabel {
        opacity: 0.7;
    }
`;

const YoutubeOwnerWrapper = styled.div`
    font-size: ${info.metaSize}px;
    font-weight: ${info.metaWeight};
    line-height: 14px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: ${game.color.dim};
    margin-top: 1px;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    width: 100%;

    .secondary-content {
        text-overflow: ellipsis;
        width: 100%;
        overflow: hidden;
    }
`;
