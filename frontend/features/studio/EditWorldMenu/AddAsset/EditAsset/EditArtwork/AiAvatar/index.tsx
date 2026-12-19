import { useEffect, useId, useRef, useState } from "react";
import styled from "styled-components";
import { Toggle } from "@features/studio/components/Toggle";
import { Field } from "@features/studio/styles/Field";
import { Label } from "@features/studio/styles/Label";
import { TextArea, TextInput } from "@features/studio/styles/Input";
import { studioTokens as studio } from "@styles/tokens";
import { tx } from "@components/context/I18nContext";
import { useSelectedArtwork } from "@features/studio/EditWorldMenu/hooks/worldHooks";
import { useEditWorld } from "@features/studio/EditWorldMenu/context/WorldEditContext";
import {
    AI_AVATAR_LIMITS,
    AiAvatarSettings,
    normalizeAiAvatar,
} from "@features/ai-avatar/aiAvatarSettings";
import { VoiceFields } from "./VoiceFields";

/**
 * AI: whether visitors can talk to this avatar, who it is, and what it may
 * do. Switches save at once; the name and character save when the field
 * loses focus (or on Enter for the name).
 */
export function AiAvatar() {
    const mesh = useSelectedArtwork();
    if (!mesh) return null;
    return <AiAvatarEditor key={(mesh.userData as any)?.id} mesh={mesh} />;
}

function AiAvatarEditor({ mesh }: { mesh: any }) {
    const { handleUpdateArtworkData, exhibit } = useEditWorld();
    const [settings, setSettings] = useState<AiAvatarSettings>(() =>
        normalizeAiAvatar(mesh.userData?.ai)
    );
    const [name, setName] = useState(settings.name);
    const [persona, setPersona] = useState(settings.persona);
    const ids = useId();

    const save = (patch: Partial<AiAvatarSettings>) => {
        const next = normalizeAiAvatar({ ...settings, ...patch });
        setSettings(next);
        if (
            JSON.stringify(next) ===
            JSON.stringify(normalizeAiAvatar(mesh.userData?.ai))
        )
            return;
        handleUpdateArtworkData({
            targetMesh: mesh,
            data: { ai: next },
            analytics: { edited: ["ai"] },
        });
    };

    // Closing the panel while typing: keep what was typed.
    const pending = useRef({ name, persona });
    pending.current = { name, persona };
    const saveRef = useRef(save);
    saveRef.current = save;
    useEffect(
        () => () => {
            const typed = pending.current;
            const saved = normalizeAiAvatar(mesh.userData?.ai);
            if (
                saved.enabled &&
                (typed.name.trim() !== saved.name ||
                    typed.persona.trim() !== saved.persona)
            )
                saveRef.current(typed);
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        []
    );

    return (
        <Grid>
            <Row>
                <Label className="component-label">{tx("AI")}</Label>
                <Toggle
                    label={tx("AI")}
                    value={settings.enabled}
                    onChange={(on) => save({ enabled: on, name, persona })}
                />
            </Row>
            {settings.enabled ? (
                <>
                    <Hint>
                        {tx(
                            "Visitors walk up and press T to talk. It answers in character and knows the artwork details in this space."
                        )}
                    </Hint>
                    <Field style={{ gap: 4 }}>
                        <Label className="component-label" id={`${ids}name`}>
                            {tx("Name")}
                        </Label>
                        <TextInput
                            aria-labelledby={`${ids}name`}
                            value={name}
                            maxLength={AI_AVATAR_LIMITS.name}
                            placeholder={tx("eg. Ada")}
                            autoComplete="off"
                            onChange={(e) => setName(e.target.value)}
                            onBlur={() => save({ name })}
                            onKeyDown={(e) => {
                                if (!e.repeat && e.key === "Enter")
                                    save({ name });
                            }}
                        />
                    </Field>
                    <Field style={{ gap: 4 }}>
                        <Label className="component-label" id={`${ids}persona`}>
                            {tx("Character")}
                        </Label>
                        <TextArea
                            aria-labelledby={`${ids}persona`}
                            value={persona}
                            maxLength={AI_AVATAR_LIMITS.persona}
                            placeholder={tx(
                                "eg. A cheerful docent who loves colour and speaks simply"
                            )}
                            onChange={(e) => setPersona(e.target.value)}
                            onBlur={() => save({ persona })}
                        />
                    </Field>
                    <Row>
                        <Label className="component-label">
                            {tx("Guide visitors to artworks")}
                        </Label>
                        <Toggle
                            label={tx("Guide visitors to artworks")}
                            value={settings.guide}
                            onChange={(on) =>
                                save({ guide: on, name, persona })
                            }
                        />
                    </Row>
                    <Row>
                        <Label className="component-label">
                            {tx("Signed-out visitors can talk")}
                        </Label>
                        <Toggle
                            label={tx("Signed-out visitors can talk")}
                            value={settings.allowGuests}
                            onChange={(on) =>
                                save({ allowGuests: on, name, persona })
                            }
                        />
                    </Row>
                    {settings.allowGuests ? (
                        <Hint>
                            {tx(
                                "Anyone with the link can talk to it. Messages are limited per visitor and per space."
                            )}
                        </Hint>
                    ) : null}
                    {exhibit?.id ? (
                        <VoiceFields
                            exhibitId={exhibit.id}
                            avatarId={mesh.userData?.id}
                            botId={settings.botId}
                            onBotId={(botId) => save({ botId, name, persona })}
                        />
                    ) : null}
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
    gap: 12px;
    min-height: 32px;
`;

const Hint = styled.p`
    margin: 0;
    font: ${studio.font.label} var(--studio-font, ${studio.font.sans});
    color: var(--studio-muted, ${studio.color.muted});
`;
