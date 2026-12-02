import { useEffect, useRef } from "react";
import { Box3, Vector3 } from "three";
import styled from "styled-components";
import Camera from "@3/three/camera";
import { useWorld } from "@components/_3DExhibit-v2/hooks/useWorld";
import { gameTokens } from "@styles/tokens";
import useArtworkInfoBulle from "../useArtworkInfoBulle";
import { placeLabel, screenRect } from "./placeLabel";

/**
 * The artwork prompt in the world: beside the artwork's bottom-right
 * corner, the E key, the info icon and the title, straight on the world
 * with a soft halo behind. It follows the artwork on screen every frame;
 * E (useArtworkInfoBulle) or a click opens the details.
 */
export default function InWorldArtworkInfoBulle({
    artwork,
    exhibit,
    toggleArtworkInfo,
    isPlaying,
    showArtworkInfo,
}) {
    const world = useWorld();
    const { assetType, moreDetails } = useArtworkInfoBulle({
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
        let face: any = null;
        let local = false;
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
                // The picture's own face, in its own space: not what hangs
                // with it (a stand, a collider reaching the floor), and not a
                // world-aligned box, whose depth projects below the frame.
                face = art?.mesh || art?.raycastMesh || art || null;
                const geometry = face?.geometry;
                if (geometry) {
                    if (!geometry.boundingBox) geometry.computeBoundingBox();
                    box.copy(geometry.boundingBox);
                    local = true;
                } else if (face) {
                    box.setFromObject(face);
                    local = false;
                }
            }
            if (!art || box.isEmpty()) {
                el.style.opacity = "0";
                return;
            }
            for (let i = 0; i < 8; i++) {
                corner.set(
                    i & 1 ? box.max.x : box.min.x,
                    i & 2 ? box.max.y : box.min.y,
                    i & 4 ? box.max.z : box.min.z
                );
                if (local) corner.applyMatrix4(face.matrixWorld);
                corner.project(camera);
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
    // Only an NFT has details to open; anything else shows just its title.
    const details = assetType === "Nft";
    if (!title) return null;

    return (
        <Prompt
            ref={ref}
            className="artwork-info-bulle-container in-world"
            data-action={details || undefined}
            onClick={details ? () => moreDetails() : undefined}
            title={title}
        >
            {details && (
                <span className="key" aria-hidden="true">
                    E
                </span>
            )}
            <svg
                className="info"
                viewBox="0 0 24 24"
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
            >
                <circle cx="12" cy="12" r="10" />
                <path d="M12 16v-4M12 8h.01" />
            </svg>
            <span className="title">{title}</span>
        </Prompt>
    );
}

const P = gameTokens.prompt;

const Prompt = styled.div`
    position: fixed;
    left: 0;
    top: 0;
    z-index: 5;
    display: flex;
    align-items: center;
    gap: ${P.gap}px;
    padding: 6px 10px;
    color: ${gameTokens.color.ink};
    font-family: ${gameTokens.font.sans};
    text-shadow: ${P.textShadow};
    opacity: 0;
    pointer-events: none;
    transition: opacity 160ms ease;
    will-change: transform;
    &[data-action] {
        pointer-events: auto;
        cursor: pointer;
    }
    /* The soft dark halo behind the line, with no edge. */
    &::before {
        content: "";
        position: absolute;
        inset: -14px -24px;
        z-index: -1;
        background: ${P.halo};
        pointer-events: none;
    }
    .key {
        flex: 0 0 auto;
        display: grid;
        place-items: center;
        box-sizing: border-box;
        width: ${P.keySize}px;
        height: ${P.keySize}px;
        border-radius: 50%;
        background: ${P.keyFill};
        box-shadow: inset 0 0 0 1.5px ${P.keyRing}, ${P.keyShadow};
        font-size: ${gameTokens.font.size.line}px;
        font-weight: ${gameTokens.font.weight.key};
        line-height: 1;
        text-shadow: none;
    }
    .info {
        flex: 0 0 auto;
        width: ${P.iconSize}px;
        height: ${P.iconSize}px;
        filter: ${P.iconShadow};
    }
    .title {
        max-width: ${P.titleWidth}px;
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
        font-size: ${P.titleSize}px;
        font-weight: ${P.titleWeight};
        letter-spacing: 0.01em;
        line-height: 1.2;
    }
    @media (prefers-reduced-motion: reduce) {
        transition: none;
    }
`;
