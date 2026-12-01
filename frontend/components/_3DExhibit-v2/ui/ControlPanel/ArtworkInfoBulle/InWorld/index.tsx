import { useEffect, useRef } from "react";
import { Box3, Vector3 } from "three";
import styled from "styled-components";
import Camera from "@3/three/camera";
import { useCyberTranslation } from "@components/context/I18nContext";
import { useWorld } from "@components/_3DExhibit-v2/hooks/useWorld";
import { gameCard, gameKey } from "@styles/brand/game";
import { gameTokens } from "@styles/tokens";
import useArtworkInfoBulle from "../useArtworkInfoBulle";
import { placeLabel, screenRect, shortDescription } from "./placeLabel";

/**
 * The artwork label in the world: a small soft-glass card beside the
 * artwork's bottom-right corner, like a gallery label, with the title,
 * the artist, a line of description and the key that opens the details.
 * It follows the artwork on screen every frame.
 */
export default function InWorldArtworkInfoBulle({
    artwork,
    exhibit,
    toggleArtworkInfo,
    isPlaying,
    showArtworkInfo,
}) {
    const world = useWorld();
    const { t } = useCyberTranslation();
    const { assetType, creator, moreDetails } = useArtworkInfoBulle({
        exhibit,
        artwork,
        toggleArtworkInfo,
    });
    const ref = useRef<HTMLDivElement>(null);
    const shown = !!artwork && isPlaying && !showArtworkInfo;

    useEffect(() => {
        if (!shown) return;
        const box = new Box3();
        const corner = new Vector3();
        const corners = Array.from({ length: 8 }, () => ({
            x: 0,
            y: 0,
            z: 0,
        }));
        let art: any = null;
        let frame = 0;
        let raf = 0;
        const tick = () => {
            raf = requestAnimationFrame(tick);
            const el = ref.current;
            const camera = (Camera as any).current;
            if (!el || !camera) return;
            // The artwork's box, found again now and then (it may load late).
            if (!art || frame++ % 30 === 0) {
                art = world.current
                    ?.getArtworks?.()
                    ?.find((a: any) => a.userData?.id === artwork?.id);
                if (art) box.setFromObject(art.raycastMesh || art);
            }
            if (!art || box.isEmpty()) {
                el.style.opacity = "0";
                return;
            }
            for (let i = 0; i < 8; i++) {
                corner
                    .set(
                        i & 1 ? box.max.x : box.min.x,
                        i & 2 ? box.max.y : box.min.y,
                        i & 4 ? box.max.z : box.min.z
                    )
                    .project(camera);
                corners[i].x = corner.x;
                corners[i].y = corner.y;
                corners[i].z = corner.z;
            }
            const view = {
                width: window.innerWidth,
                height: window.innerHeight,
            };
            const rect = screenRect(corners, view);
            if (!rect) {
                el.style.opacity = "0";
                return;
            }
            const at = placeLabel(
                rect,
                { width: el.offsetWidth, height: el.offsetHeight },
                view
            );
            el.style.transform = `translate3d(${at.x}px, ${at.y}px, 0)`;
            el.style.opacity = "1";
        };
        tick();
        return () => cancelAnimationFrame(raf);
    }, [shown, artwork?.id, world]);

    if (!shown) return null;
    const title =
        artwork?.name ||
        (artwork?.collection?.name
            ? `${artwork.collection.name} #${artwork.token_id}`
            : "");
    const byline =
        assetType === "Youtube" ? artwork?.collection?.name : creator || "";
    const description = shortDescription(artwork?.description);
    const details = assetType === "Nft";
    if (!title && !byline && !description) return null;

    return (
        <Label ref={ref} className="artwork-info-bulle-container in-world">
            {title && <p className="title">{title}</p>}
            {byline && <p className="byline">{byline}</p>}
            {description && <p className="description">{description}</p>}
            {details && (
                <button
                    type="button"
                    className="action"
                    data-artwork=""
                    onClick={() => moreDetails()}
                >
                    <span className="key">E</span>
                    <span>{t`FOR_DETAILS`}</span>
                </button>
            )}
        </Label>
    );
}

const L = gameTokens.artLabel;

const Label = styled.div`
    ${gameCard}
    position: fixed;
    left: 0;
    top: 0;
    z-index: 5;
    box-sizing: border-box;
    width: max-content;
    max-width: ${L.width}px;
    padding: ${L.padding};
    opacity: 0;
    pointer-events: none;
    transition: opacity 160ms ease;
    will-change: transform;
    p {
        margin: 0;
        overflow-wrap: anywhere;
    }
    .title {
        font-size: ${L.title}px;
        font-weight: ${gameTokens.font.weight.key};
        line-height: 1.3;
    }
    .byline,
    .description {
        font-size: ${L.meta}px;
        font-weight: ${gameTokens.font.weight.line};
        line-height: 1.4;
        opacity: ${L.metaOpacity};
    }
    .byline {
        margin-top: 1px;
    }
    .description {
        margin-top: 6px;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
    }
    .action {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        margin-top: 8px;
        padding: 0;
        border: 0;
        background: none;
        color: inherit;
        font: inherit;
        font-size: ${gameTokens.font.size.line}px;
        font-weight: ${gameTokens.font.weight.line};
        text-transform: capitalize;
        cursor: pointer;
        pointer-events: auto;
    }
    .key {
        ${gameKey}
    }
    @media (prefers-reduced-motion: reduce) {
        transition: none;
    }
`;
