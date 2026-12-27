import { useState } from "react";
import styled from "styled-components";
import { Toggle } from "@features/studio/components/Toggle";
import { Label } from "@features/studio/styles/Label";
import Slider from "@features/studio/styles/Slider";
import { studioTokens as studio } from "@styles/tokens";
import { tx } from "@components/context/I18nContext";
import { useCurrentExhibit } from "@features/studio/context/ExhibitContext";
import {
    NAVMESH_LIMITS,
    normalizeNavmeshSettings,
    type NavmeshSettings,
} from "@features/ai-avatar/navmesh/navmeshConfig";
import { setNavmeshSettings } from "@features/ai-avatar/navmesh/worldNavmesh";
import {
    isWalkableAreaShown,
    showWalkableArea,
} from "@features/ai-avatar/navmesh/navmeshOverlay";

const FIELDS: {
    key: keyof NavmeshSettings;
    label: string;
    hint: string;
}[] = [
    {
        key: "radius",
        label: "Distance from walls (m)",
        hint: "How far characters keep from walls and edges. Larger closes off narrow gaps.",
    },
    {
        key: "climb",
        label: "Step height (m)",
        hint: "The highest step or kerb they walk up.",
    },
    {
        key: "slope",
        label: "Steepest slope (°)",
        hint: "Ramps steeper than this are out of bounds.",
    },
];

/**
 * World settings > Walking: where AI characters can walk in this space,
 * worked out from its collision geometry. Shows the walkable area over the
 * world, and saves how close to walls, how high a step and how steep a
 * slope they take.
 */
export function Walking() {
    const { exhibit, exhibitStore, userRole } = useCurrentExhibit();
    const canEdit = userRole === "owner" || userRole === "admin-curator";
    const [settings, setSettings] = useState(() =>
        normalizeNavmeshSettings((exhibit.params as any)?.navmesh)
    );
    const [shown, setShown] = useState(isWalkableAreaShown);

    const save = (patch: Partial<NavmeshSettings>) => {
        const next = normalizeNavmeshSettings({ ...settings, ...patch });
        setSettings(next);
        setNavmeshSettings(next);
        exhibitStore.updateExhibitParams({ navmesh: next } as any);
    };

    return (
        <Container>
            <Row>
                <Label className="component-label">
                    {tx("Show walkable area")}
                </Label>
                <Toggle
                    label={tx("Show walkable area")}
                    value={shown}
                    onChange={(on) => {
                        setShown(on);
                        showWalkableArea(on);
                    }}
                />
            </Row>
            <Hint>
                {tx(
                    "Where AI characters can walk, drawn over the world while you edit. Visitors never see it."
                )}
            </Hint>
            {FIELDS.map(({ key, label, hint }) => (
                <Column key={key}>
                    <Label className="component-label">{tx(label)}</Label>
                    <Slider
                        min={NAVMESH_LIMITS[key].min}
                        max={NAVMESH_LIMITS[key].max}
                        step={NAVMESH_LIMITS[key].step}
                        value={settings[key]}
                        mode="dark"
                        size="small"
                        disabled={!canEdit}
                        onChange={(value, dragging) =>
                            dragging
                                ? setSettings((s) => ({ ...s, [key]: value }))
                                : save({ [key]: value })
                        }
                    />
                    <Hint>{tx(hint)}</Hint>
                </Column>
            ))}
        </Container>
    );
}

const Container = styled.div`
    display: flex;
    flex-direction: column;
    gap: 16px;
`;

const Row = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 32px;
`;

const Column = styled.div`
    display: flex;
    flex-direction: column;
    gap: 6px;
`;

const Hint = styled.p`
    margin: 0;
    font: ${studio.font.label} var(--studio-font, ${studio.font.sans});
    color: var(--studio-muted, ${studio.color.muted});
`;
