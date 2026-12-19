import { useEffect, useRef, useState } from "react";
import styled from "styled-components";
import { Toggle } from "@features/studio/components/Toggle";
import { Label } from "@features/studio/styles/Label";
import { tx } from "@components/context/I18nContext";
import { studioTokens as studio } from "@styles/tokens";
import { useSelectedArtwork } from "@features/studio/EditWorldMenu/hooks/worldHooks";
import { useEditWorld } from "@features/studio/EditWorldMenu/context/WorldEditContext";
import {
    ArtworkGuide,
    normalizeGuide,
} from "@components/_3DExhibit-v2/three/factory/artwork/guideSpot";
import {
    defaultGuideFor,
    hideGuideGhost,
    showGuideGhost,
    updateGuideGhost,
} from "@components/_3DExhibit-v2/three/factory/artwork/guideGhost";
import { Placement3D, Placement3DChange } from "../../../shared/Placement3D";

/** Typing waits this long before it is saved (one undo step per pause). */
export const GUIDE_SAVE_DELAY = 400;

/**
 * Guide spot: where a guide stands to present this artwork. Studio shows a
 * see-through guide there while the section is open; visitors don't see it.
 */
export function GuideSpot() {
    const mesh = useSelectedArtwork();
    if (!mesh) return null;
    return <GuideSpotEditor key={(mesh.userData as any)?.id} mesh={mesh} />;
}

function GuideSpotEditor({ mesh }: { mesh: any }) {
    const { handleUpdateArtworkData } = useEditWorld();
    const [guide, setGuide] = useState<ArtworkGuide | null>(() =>
        normalizeGuide(mesh.userData?.guide)
    );
    // Kept while switched off, so switching back on restores it.
    const kept = useRef<ArtworkGuide | null>(guide);
    const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
    const unsaved = useRef<ArtworkGuide | null>(null);

    const save = (next: ArtworkGuide | null) => {
        handleUpdateArtworkData({
            targetMesh: mesh,
            data: { guide: next },
            analytics: { edited: ["guide"] },
        });
    };

    const flush = () => {
        if (pending.current) clearTimeout(pending.current);
        pending.current = null;
        if (unsaved.current) save(unsaved.current);
        unsaved.current = null;
    };

    const saveSoon = (next: ArtworkGuide) => {
        unsaved.current = next;
        if (pending.current) clearTimeout(pending.current);
        pending.current = setTimeout(flush, GUIDE_SAVE_DELAY);
    };

    // Save what was typed when the panel closes or another artwork is picked.
    const flushRef = useRef(flush);
    flushRef.current = flush;
    useEffect(() => () => flushRef.current(), []);

    // The guide is shown while switched on, and follows the artwork.
    const guideRef = useRef(guide);
    guideRef.current = guide;
    const on = guide != null;
    useEffect(() => {
        if (!on) return;
        showGuideGhost(mesh, guideRef.current!);
        let frame = 0;
        let last = "";
        const follow = () => {
            const key = mesh.matrixWorld?.elements?.join(",") ?? "";
            if (key !== last) {
                last = key;
                updateGuideGhost(mesh, guideRef.current!);
            }
            frame = requestAnimationFrame(follow);
        };
        frame = requestAnimationFrame(follow);
        return () => {
            cancelAnimationFrame(frame);
            hideGuideGhost();
        };
    }, [on, mesh]);

    const toggle = (value: boolean) => {
        if (value) {
            const next = kept.current ?? defaultGuideFor(mesh);
            setGuide(next);
            save(next);
            return;
        }
        if (pending.current) clearTimeout(pending.current);
        pending.current = null;
        unsaved.current = null;
        kept.current = guide;
        setGuide(null);
        save(null);
    };

    const change = (
        mode: "position" | "rotation",
        value: Placement3DChange
    ) => {
        if (!guide) return;
        const next = normalizeGuide(
            mode === "position"
                ? { ...guide, offset: { ...guide.offset, ...value } }
                : { ...guide, rotationY: (value as { y?: number }).y ?? 0 }
        );
        if (!next) return;
        setGuide(next);
        kept.current = next;
        updateGuideGhost(mesh, next);
        saveSoon(next);
    };

    return (
        <Grid>
            <Row>
                <Label className="component-label">{tx("Guide spot")}</Label>
                <Toggle label={tx("Guide spot")} value={on} onChange={toggle} />
            </Row>
            {guide ? (
                <>
                    <Hint>
                        {tx(
                            "Where a guide stands to present this artwork. Only you see it while editing."
                        )}
                    </Hint>
                    <Placement3D
                        mode="position"
                        position={guide.offset}
                        rotation={{ x: 0, y: guide.rotationY, z: 0 }}
                        isYOnly
                        onToggleMode={() => {}}
                        onChange={change}
                    />
                </>
            ) : null}
        </Grid>
    );
}

const Grid = styled.div`
    display: flex;
    flex-direction: column;
    gap: 8px;
`;

const Row = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 32px;
`;

const Hint = styled.p`
    margin: 0;
    font: ${studio.font.label} var(--studio-font, ${studio.font.sans});
    color: var(--studio-muted, ${studio.color.muted});
`;
