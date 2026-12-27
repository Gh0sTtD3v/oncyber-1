import { useId, useState } from "react";
import styled from "styled-components";
import { Toggle } from "@features/studio/components/Toggle";
import { Label } from "@features/studio/styles/Label";
import Slider from "@features/studio/styles/Slider";
import { studioTokens as studio } from "@styles/tokens";
import { tx } from "@components/context/I18nContext";
import { useSelectedArtwork } from "@features/studio/EditWorldMenu/hooks/worldHooks";
import { useEditWorld } from "@features/studio/EditWorldMenu/context/WorldEditContext";
import {
    AiAvatarSettings,
    HEARING_RANGE,
    STRIDE,
    WALK_SPEED,
    normalizeAiAvatar,
} from "@features/ai-avatar/aiAvatarSettings";
import { BotPicker } from "./BotPicker";

/**
 * AI: whether visitors can talk to this avatar, which bot it speaks as and
 * how it behaves in the space. Bots (name, instructions, voice, knowledge)
 * and the OpenAI key they use are made in the AI bots dashboard. Everything
 * here saves at once.
 */
export function AiAvatar() {
    const mesh = useSelectedArtwork();
    if (!mesh) return null;
    return <AiAvatarEditor key={(mesh.userData as any)?.id} mesh={mesh} />;
}

function AiAvatarEditor({ mesh }: { mesh: any }) {
    const { handleUpdateArtworkData } = useEditWorld();
    const ids = useId();
    const [settings, setSettings] = useState<AiAvatarSettings>(() =>
        normalizeAiAvatar(mesh.userData?.ai)
    );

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

    return (
        <Grid>
            <Row>
                <Label className="component-label">{tx("AI")}</Label>
                <Toggle
                    label={tx("AI")}
                    value={settings.enabled}
                    onChange={(on) => save({ enabled: on })}
                />
            </Row>
            {settings.enabled ? (
                <>
                    <Hint>
                        {tx(
                            "Visitors with a mic walk up and talk to it out loud, as the bot you choose."
                        )}
                    </Hint>
                    <Column>
                        <Label className="component-label" id={`${ids}bot`}>
                            {tx("Bot")}
                        </Label>
                        <BotPicker
                            labelledBy={`${ids}bot`}
                            value={settings.botId}
                            onChange={(botId) => save({ botId })}
                        />
                    </Column>
                    <Row>
                        <Label className="component-label">
                            {tx("Private")}
                        </Label>
                        <Toggle
                            label={tx("Private")}
                            value={settings.private}
                            onChange={(on) => save({ private: on })}
                        />
                    </Row>
                    <Hint>
                        {settings.private
                            ? tx(
                                  "Single player: each visitor talks to it alone. Only they hear it, and what is said stays in their own chat. Every visitor nearby is a conversation of its own."
                              )
                            : tx(
                                  "Multiplayer: everyone nearby hears it and sees what is said in the chat. One conversation for the whole room."
                              )}
                    </Hint>
                    <Row>
                        <Label className="component-label">
                            {tx("Signed-out visitors can talk")}
                        </Label>
                        <Toggle
                            label={tx("Signed-out visitors can talk")}
                            value={settings.allowGuests}
                            onChange={(on) => save({ allowGuests: on })}
                        />
                    </Row>
                    {settings.allowGuests ? (
                        <Hint>
                            {tx(
                                "Anyone with the link can talk to it. Conversations are limited per visitor and per space."
                            )}
                        </Hint>
                    ) : null}
                    <Row>
                        <Label className="component-label">
                            {tx("Global")}
                        </Label>
                        <Toggle
                            label={tx("Global")}
                            value={settings.global}
                            onChange={(on) => save({ global: on })}
                        />
                    </Row>
                    {settings.global ? (
                        <Hint>
                            {tx(
                                "It hears everyone in the space, wherever they are."
                            )}
                        </Hint>
                    ) : (
                        <Column>
                            <Label className="component-label">
                                {tx("Hearing range (m)")}
                            </Label>
                            <Slider
                                min={HEARING_RANGE.min}
                                max={HEARING_RANGE.max}
                                value={settings.hearingRange}
                                mode="dark"
                                size="small"
                                disabled={false}
                                onChange={(value, dragging) =>
                                    dragging
                                        ? setSettings((s) => ({
                                              ...s,
                                              hearingRange: value,
                                          }))
                                        : save({ hearingRange: value })
                                }
                            />
                            <Hint>
                                {tx(
                                    "Visitors farther away don't reach it: it doesn't hear them, answer them or cost anything."
                                )}
                            </Hint>
                        </Column>
                    )}
                    <Column>
                        <Label className="component-label">
                            {tx("Walk speed (m/s)")}
                        </Label>
                        <Slider
                            min={WALK_SPEED.min}
                            max={WALK_SPEED.max}
                            step={0.1}
                            value={settings.walkSpeed}
                            mode="dark"
                            size="small"
                            disabled={false}
                            onChange={(value, dragging) =>
                                dragging
                                    ? setSettings((s) => ({
                                          ...s,
                                          walkSpeed: value,
                                      }))
                                    : save({ walkSpeed: value })
                            }
                        />
                    </Column>
                    <Column>
                        <Label className="component-label">
                            {tx("Stride")}
                        </Label>
                        <Slider
                            min={STRIDE.min}
                            max={STRIDE.max}
                            step={0.1}
                            value={settings.stride}
                            mode="dark"
                            size="small"
                            disabled={false}
                            onChange={(value, dragging) =>
                                dragging
                                    ? setSettings((s) => ({
                                          ...s,
                                          stride: value,
                                      }))
                                    : save({ stride: value })
                            }
                        />
                        <Hint>
                            {tx(
                                "How fast its legs move for that speed. Raise it if its feet slide forward, lower it if they slide back."
                            )}
                        </Hint>
                    </Column>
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
