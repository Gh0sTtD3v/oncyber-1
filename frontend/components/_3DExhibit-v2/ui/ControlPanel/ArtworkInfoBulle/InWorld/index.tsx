import { useEffect, useRef, useState } from "react";
import { Box3, Vector3 } from "three";
import styled from "styled-components";
import ExperienceControlIcon from "@ui/components/ExperienceControlIcon";
import { useWorld } from "@components/_3DExhibit-v2/hooks/useWorld";
import { gameTokens } from "@styles/tokens";
import { Mode, usePanel } from "../../context/PanelProvider";
import useArtworkInfoBulle from "../useArtworkInfoBulle";
import {
    CAPTION_HIDE_ANGLE,
    captionTurn,
    isFlat,
    placeCaption,
    placeLabel,
    reachAlong,
    screenRect,
    type ScreenRect,
} from "./placeLabel";

const DEG = 180 / Math.PI;

const IN_WORLD_PROMPT =
    typeof window !== "undefined" &&
    /[?&]artprompt=1\b/.test(window.location.search);

/**
 * Whether an artwork gets this prompt: on desktop and mid widths outside
 * the virtual tour; an artwork to mint keeps its bubble with the mint
 * button, phones theirs, and trigger zones and streams show none.
 */
export function usesInWorldPrompt(
    artwork: any,
    bulle: string,
    mode: Mode
): boolean {
    // Set aside for now (Rayan, 2026-12-02): the old bubble stays unless a
    // visitor asks for this one with ?artprompt=1.
    if (!IN_WORLD_PROMPT) return false;
    if (!artwork || artwork.mintable) return false;
    if (
        artwork.mime_type === "cyber/triggerzone" ||
        artwork.mime_type === "cyber/globalstream"
    )
        return false;
    return (
        (bulle === "basic" || bulle === "helper") && mode !== Mode.VIRTUAL_TOUR
    );
}

/**
 * Keeps the prompt of the artwork being looked at, and the last one for a
 * moment after the look leaves it, so it fades instead of vanishing (and
 * a glance that slips off for a frame doesn't make it blink).
 */
export function InWorldArtworkPrompt(props: {
    artwork: any;
    exhibit: any;
    toggleArtworkInfo: any;
    isPlaying: boolean;
    showArtworkInfo: boolean;
}) {
    const { activeArtworkInfoBulle, selectedMode } = usePanel();
    const artwork = usesInWorldPrompt(
        props.artwork,
        activeArtworkInfoBulle,
        selectedMode
    )
        ? props.artwork
        : null;
    const [held, setHeld] = useState<any>(artwork);
    const [leaving, setLeaving] = useState(false);
    useEffect(() => {
        if (artwork) {
            setHeld(artwork);
            setLeaving(false);
            return;
        }
        const linger = setTimeout(() => setLeaving(true), P.lingerMs);
        const gone = setTimeout(
            () => setHeld(null),
            P.lingerMs + P.fadeMs + 40
        );
        return () => {
            clearTimeout(linger);
            clearTimeout(gone);
        };
    }, [artwork]);
    if (!held) return null;
    return (
        <InWorldArtworkInfoBulle
            key={held.id}
            {...props}
            artwork={held}
            leaving={leaving}
        />
    );
}

/**
 * The artwork prompt in the world: the E key, the info icon and the
 * title, straight on the world with a soft halo behind. A picture's sits
 * just under its bottom-left, on the wall with it, tilted toward you by
 * at most a few degrees; a 3D artwork's sits beside its
 * bottom-right. It keeps clear of your own avatar, follows the artwork
 * every frame, and E (useArtworkInfoBulle) or a click opens the details.
 */
export default function InWorldArtworkInfoBulle({
    artwork,
    exhibit,
    toggleArtworkInfo,
    isPlaying,
    showArtworkInfo,
    leaving = false,
}) {
    const world = useWorld();
    const { assetType, moreDetails } = useArtworkInfoBulle({
        exhibit,
        artwork,
        toggleArtworkInfo,
    });
    const ref = useRef<HTMLDivElement>(null);
    const leavingRef = useRef(leaving);
    leavingRef.current = leaving;
    const shown = !!artwork && isPlaying && !showArtworkInfo;

    useEffect(() => {
        if (!shown) return;
        // A flat artwork: its face's corners, in its own space. A 3D one:
        // the box of what is drawn of it, seen as a card facing the camera
        // at its centre (a box's own corners project far past a statue's
        // feet).
        const box = new Box3();
        const part = new Box3();
        const centre = new Vector3();
        const half = new Vector3();
        const right = new Vector3();
        const up = new Vector3();
        const corner = new Vector3();
        const normal = new Vector3();
        const corners = Array.from({ length: 8 }, () => ({
            x: 0,
            y: 0,
            z: 0,
        }));
        let art: any = null;
        let face: any = null;
        let frame = 0;
        let raf = 0;
        let stopped = false;
        // The engine's camera and players are loaded here, not imported at
        // the top: a static import from this panel made the page start the
        // engine from its camera module, which then ran into its own
        // circular imports before it was ready ("Cannot access ... before
        // initialization") and left every space loading forever.
        let Camera: any = null;
        let Players: any = null;
        // Where it is drawn, eased toward where it should be.
        let at: { x: number; y: number } | null = null;
        const measure = () => {
            art = world.current
                ?.getArtworks?.()
                ?.find((a: any) => a.userData?.id === artwork?.id);
            face = null;
            box.makeEmpty();
            if (!art) return;
            const media = art.mesh;
            const geometry = media?.geometry;
            if (geometry) {
                if (!geometry.boundingBox) geometry.computeBoundingBox();
                geometry.boundingBox.getSize(half);
                if (isFlat(half)) {
                    face = media;
                    box.copy(geometry.boundingBox);
                    return;
                }
            }
            art.updateMatrixWorld?.();
            art.traverseVisible?.((object: any) => {
                if (!object.isMesh || object === art.raycastMesh) return;
                const g = object.geometry;
                if (!g) return;
                if (!g.boundingBox) g.computeBoundingBox();
                part.copy(g.boundingBox).applyMatrix4(object.matrixWorld);
                box.union(part);
            });
        };
        const project = (point: Vector3, i: number) => {
            point.project(Camera.current as any);
            corners[i].x = point.x;
            corners[i].y = point.y;
            corners[i].z = point.z;
        };
        // A camera-facing card around a world box, as two corners.
        const card = (around: Box3, camera: any) => {
            around.getCenter(centre);
            around.getSize(half).multiplyScalar(0.5);
            right.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
            up.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
            const across = reachAlong(half, right);
            const tall = reachAlong(half, up);
            for (let i = 0; i < 2; i++) {
                const s = i ? 1 : -1;
                corner
                    .copy(centre)
                    .addScaledVector(right, s * across)
                    .addScaledVector(up, -s * tall);
                project(corner, i);
            }
        };
        const avatarBox = new Box3();
        const avatarPoint = new Vector3();
        // Your own avatar on screen, in third person; null in first.
        const avatarRect = (
            camera: any,
            view: { width: number; height: number }
        ): ScreenRect | null => {
            const main: any = (Players as any).main;
            const p = main?.position;
            if (!p || main.visible === false) return null;
            const scale = main.modelScale || 1;
            avatarPoint.set(p.x, p.y, p.z);
            if (avatarPoint.distanceTo(camera.position) < 0.9 * scale)
                return null;
            avatarBox.min.set(p.x - 0.35 * scale, p.y, p.z - 0.35 * scale);
            avatarBox.max.set(
                p.x + 0.35 * scale,
                p.y + 1.85 * scale,
                p.z + 0.35 * scale
            );
            card(avatarBox, camera);
            return screenRect(corners.slice(0, 2), view);
        };
        const hide = (el: HTMLDivElement) => {
            el.style.opacity = "0";
        };
        const tick = () => {
            raf = requestAnimationFrame(tick);
            const el = ref.current;
            const camera = (Camera as any).current;
            if (!el || !camera) return;
            // Found again now and then: an artwork may finish loading late.
            if (!art || frame++ % 30 === 0) measure();
            if (!art || box.isEmpty()) return hide(el);
            const view = {
                width: window.innerWidth,
                height: window.innerHeight,
            };
            const label = { width: el.offsetWidth, height: el.offsetHeight };
            let target: { x: number; y: number };
            let turnY = 0;
            let turnX = 0;
            if (face) {
                // How far the picture is turned from facing the camera.
                normal
                    .set(0, 0, 1)
                    .transformDirection(face.matrixWorld)
                    .transformDirection(camera.matrixWorldInverse);
                // Whichever side of the plane the picture is drawn on.
                if (normal.z < 0) normal.negate();
                const yaw = Math.atan2(normal.x, normal.z) * DEG;
                const pitch =
                    Math.atan2(normal.y, Math.hypot(normal.x, normal.z)) * DEG;
                if (
                    Math.abs(yaw) > CAPTION_HIDE_ANGLE ||
                    Math.abs(pitch) > CAPTION_HIDE_ANGLE
                )
                    return hide(el);
                turnY = captionTurn(yaw);
                turnX = captionTurn(pitch);
                for (let i = 0; i < 8; i++) {
                    corner
                        .set(
                            i & 1 ? box.max.x : box.min.x,
                            i & 2 ? box.max.y : box.min.y,
                            i & 4 ? box.max.z : box.min.z
                        )
                        .applyMatrix4(face.matrixWorld);
                    project(corner, i);
                }
                const rect = screenRect(corners, view);
                if (!rect) return hide(el);
                const avoid = avatarRect(camera, view);
                target = placeCaption(rect, label, view, avoid);
            } else {
                card(box, camera);
                const rect = screenRect(corners.slice(0, 2), view);
                if (!rect) return hide(el);
                target = placeLabel(rect, label, view);
            }
            // Ease toward the spot, so a change of side glides.
            if (!at || el.style.opacity !== "1") at = { ...target };
            else {
                at.x += (target.x - at.x) * P.follow;
                at.y += (target.y - at.y) * P.follow;
            }
            // Its own perspective, about the camera's, for the turn.
            const fov = (camera.fov || 60) / DEG / 2;
            const depth = Math.round(view.height / 2 / Math.tan(fov));
            const rise = leavingRef.current ? P.slidePx : 0;
            el.style.transform =
                `translate3d(${Math.round(at.x)}px, ${Math.round(
                    at.y + rise
                )}px, 0) perspective(${depth}px)` +
                ` rotateY(${turnY.toFixed(1)}deg)` +
                ` rotateX(${turnX.toFixed(1)}deg)`;
            el.style.opacity = leavingRef.current ? "0" : "1";
        };
        Promise.all([
            import("@3/three/camera"),
            import("@3/three/factory/player"),
        ]).then(([camera, players]) => {
            if (stopped) return;
            Camera = camera.default;
            Players = players.default;
            tick();
        });
        return () => {
            stopped = true;
            cancelAnimationFrame(raf);
        };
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
            data-action={(details && !leaving) || undefined}
            onClick={details && !leaving ? () => moreDetails() : undefined}
            title={title}
        >
            {details && (
                <span className="key" aria-hidden="true">
                    E
                </span>
            )}
            <ExperienceControlIcon
                name="info"
                size={gameTokens.prompt.iconSize}
                className="info"
            />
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
    transform-origin: left center;
    transition: opacity ${P.fadeMs}ms ease;
    will-change: transform, opacity;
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
