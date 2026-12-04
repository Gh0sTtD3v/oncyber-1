import { useCyberTranslation } from "@components/context/I18nContext";
import { IS_MOBILE } from "@components/_3DExhibit-v2/three/constants";
import { Divider } from "@ui/components/Divider";
import styled from "styled-components";
import { brandFoundation } from "@styles/brand";
import { gameGlass } from "@styles/brand/game";
import { gameTokens } from "@styles/tokens";
import { Key } from "../shared/Key";
import MintArtworkInfoBulle from "../shared/MintArtworkInfoBulle";
import useArtworkInfoBulle from "../useArtworkInfoBulle";
import { bulleMotion } from "../bulleMotion";

const game = gameTokens;
const info = game.info;

export default function HelperArtworkInfoBulle({
    artwork,
    exhibit,
    toggleArtworkInfo,
    isPlaying,
    showArtworkInfo,
    selectedMode,
    leaving = false,
}) {
    const { assetType, creator, owner, moreDetails, hasDetails } =
        useArtworkInfoBulle({
            exhibit,
            artwork,
            toggleArtworkInfo,
        });

    const { t } = useCyberTranslation();

    const isIframe = assetType === "Youtube" || assetType === "Website";

    if (assetType === "Text") {
        return null;
    }

    if (artwork?.mintable) {
        return (
            <Container
                className="artwork-info-bulle-container helper"
                data-leaving={leaving || undefined}
                style={{ padding: 12 }}
            >
                <MintArtworkInfoBulle
                    moreDetails={moreDetails}
                    artwork={artwork}
                />
            </Container>
        );
    }

    return (
        <Container
            className="artwork-info-bulle-container helper"
            data-leaving={leaving || undefined}
        >
            {/* Keyed by artwork: a new one replays its parts in place. */}
            <div className="bulle-content" key={artwork?.id}>
                <TitleContainer>
                    <TitleWrapper>
                        {assetType === "Youtube" ? (
                            <img
                                src="/v2/icons/youtube.svg"
                                style={{ height: "8px", marginRight: 4 }}
                            />
                        ) : null}

                        {artwork?.name ||
                            artwork?.collection?.name +
                                ` #${artwork?.token_id}`}
                    </TitleWrapper>

                    <CreatorWrapper style={{ marginLeft: 6 }}>
                        {assetType === "Nft" ? (
                            creator ? (
                                <span>
                                    {t`BY`} {creator}
                                </span>
                            ) : owner ? (
                                <span>
                                    {t`OWNER_BY`} {owner}
                                </span>
                            ) : null
                        ) : null}

                        {assetType === "Youtube" ? (
                            <span>
                                <span className="secondary">{t`BY`}</span>{" "}
                                {artwork.collection?.name}
                            </span>
                        ) : assetType === "Upload" ? (
                            <span>{t`CREATOR` + ": " + creator}</span>
                        ) : (
                            <span>{artwork?.description}</span>
                        )}
                    </CreatorWrapper>
                </TitleContainer>

                <TipWrapper>
                    {assetType === "Nft" || hasDetails ? (
                        IS_MOBILE ? (
                            <button
                                type="button"
                                onClick={moreDetails}
                            >{t`TAP_FOR_DETAILS`}</button>
                        ) : (
                            <button
                                type="button"
                                aria-label={t`FOR_DETAILS`}
                                onClick={moreDetails}
                            >
                                <Divider
                                    style={{
                                        margin: "0 8px",
                                        height: 14,
                                        background: game.color.rule,
                                    }}
                                    direction="vertical"
                                />
                                <Key>E</Key>
                            </button>
                        )
                    ) : isIframe && !IS_MOBILE ? (
                        <div>
                            <Key style={{ marginRight: 6 }}>Esc</Key>
                            <span>{t`TO_CONTROL`}</span>
                        </div>
                    ) : null}
                </TipWrapper>
            </div>
        </Container>
    );
}

const Container = styled.div`
    ${brandFoundation}
    ${gameGlass}
    ${bulleMotion}
    box-sizing: border-box;
    width: ${info.width}px;
    min-height: ${info.height}px;
    border-radius: ${game.radius.line}px;
    display: flex;
    align-items: center;
    font-size: ${info.titleSize}px;
    font-weight: ${info.titleWeight};
    line-height: 20px;
    justify-content: space-between;
    padding: 0 ${info.padX}px;

    /* Its parts lay out as the bubble's own. */
    .bulle-content {
        display: contents;
    }
`;

const TitleContainer = styled.div`
    display: flex;
    align-items: baseline;
    flex: 1;
    min-width: 0;
`;

const TitleWrapper = styled.div`
    max-width: 100%;
    display: inline-block;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
`;

const CreatorWrapper = styled.div`
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 96px;
    flex-shrink: 0;
    display: inline-block;
    color: ${game.color.dim};
    font-size: ${info.metaSize}px;
    font-weight: ${info.metaWeight};
`;

const TipWrapper = styled.div`
    display: flex;
    align-items: center;
    flex-shrink: 0;

    & > button {
        background: none;
        border: none;
        color: inherit;
        font: inherit;
        padding: 0;
        cursor: pointer;
    }

    & span {
        color: ${game.color.dim};
        font-size: ${info.metaSize}px;
        font-weight: ${info.metaWeight};
    }

    & > div,
    & > button {
        width: fit-content;
        min-width: fit-content;
        display: flex;
        align-items: center;
    }
`;
