import { useEffect, useId, useRef, useState } from "react";
import styled from "styled-components";
import { Field } from "@features/studio/styles/Field";
import { Label } from "@features/studio/styles/Label";
import { TextArea, TextInput } from "@features/studio/styles/Input";
import { Toggle } from "@features/studio/components/Toggle";
import { studioTokens as studio } from "@styles/tokens";
import { tx } from "@components/context/I18nContext";
import { AI_BOT_LIMITS, AiBotFields } from "@features/ai-avatar/aiBot";
import { VoiceMenu } from "./VoiceMenu";

type Typed = { name: string; instructions: string; spellings: string };

const typedFrom = (s: AiBotFields): Typed => ({
    name: s.name,
    instructions: s.instructions,
    spellings: s.altSpellings.join(", "),
});

/**
 * Who a bot is: its name, instructions, voice and whether it only answers
 * when named. Text saves when the field loses focus (and when the editor
 * closes); the voice and the switch save at once.
 */
export function BotFields({
    settings,
    onSave,
}: {
    settings: AiBotFields;
    onSave: (patch: Partial<AiBotFields>) => void;
}) {
    const ids = useId();
    const [typed, setTyped] = useState<Typed>(() => typedFrom(settings));

    useEffect(
        () => setTyped(typedFrom(settings)),
        [settings.name, settings.instructions, settings.altSpellings.join("\n")]
    );

    const patchFrom = (t: Typed): Partial<AiBotFields> => ({
        name: t.name,
        instructions: t.instructions,
        // Normalised (split on commas) when saved.
        altSpellings: t.spellings as any,
    });
    const commit = () => onSave(patchFrom(typed));

    // Closing the panel while typing: keep what was typed.
    const pending = useRef({ typed, settings, onSave });
    pending.current = { typed, settings, onSave };
    useEffect(
        () => () => {
            const { typed, settings, onSave } = pending.current;
            const was = typedFrom(settings);
            if (
                typed.name !== was.name ||
                typed.instructions !== was.instructions ||
                typed.spellings !== was.spellings
            )
                onSave(patchFrom(typed));
        },
        []
    );

    return (
        <Group aria-label={tx("Bot")}>
            <Field style={{ gap: 4 }}>
                <Label className="component-label" id={`${ids}name`}>
                    {tx("Name")}
                </Label>
                <TextInput
                    aria-labelledby={`${ids}name`}
                    value={typed.name}
                    maxLength={AI_BOT_LIMITS.name}
                    placeholder={tx("Romy")}
                    autoComplete="off"
                    onChange={(e) =>
                        setTyped((t) => ({ ...t, name: e.target.value }))
                    }
                    onBlur={commit}
                    onKeyDown={(e) => {
                        if (!e.repeat && e.key === "Enter") commit();
                    }}
                />
            </Field>
            <Field style={{ gap: 4 }}>
                <Label className="component-label" id={`${ids}instructions`}>
                    {tx("Instructions")}
                </Label>
                <Instructions
                    aria-labelledby={`${ids}instructions`}
                    value={typed.instructions}
                    maxLength={AI_BOT_LIMITS.instructions}
                    rows={6}
                    placeholder={tx(
                        "Who it is, how it talks and what it knows. For example: You are a cheerful guide to this gallery. Keep answers short."
                    )}
                    onChange={(e) =>
                        setTyped((t) => ({
                            ...t,
                            instructions: e.target.value,
                        }))
                    }
                    onBlur={commit}
                />
                <Hint>
                    {tx("{used} of {max} characters", {
                        used: typed.instructions.length,
                        max: AI_BOT_LIMITS.instructions,
                    })}
                </Hint>
            </Field>
            <Row>
                <Label className="component-label" id={`${ids}voice`}>
                    {tx("Voice")}
                </Label>
                <VoiceMenu
                    labelledBy={`${ids}voice`}
                    value={settings.voice}
                    onChange={(voice) => onSave({ voice })}
                />
            </Row>
            <Row>
                <Label className="component-label">
                    {tx("Answer only when named")}
                </Label>
                <Toggle
                    label={tx("Answer only when named")}
                    value={settings.nameGated}
                    onChange={(on) => onSave({ nameGated: on })}
                />
            </Row>
            {settings.nameGated ? (
                <Field style={{ gap: 4 }}>
                    <Label className="component-label" id={`${ids}spellings`}>
                        {tx("Other spellings")}
                    </Label>
                    <TextInput
                        aria-labelledby={`${ids}spellings`}
                        value={typed.spellings}
                        maxLength={
                            (AI_BOT_LIMITS.name + 2) * AI_BOT_LIMITS.spellings
                        }
                        placeholder={tx("Romi, Romee")}
                        autoComplete="off"
                        onChange={(e) =>
                            setTyped((t) => ({
                                ...t,
                                spellings: e.target.value,
                            }))
                        }
                        onBlur={commit}
                        onKeyDown={(e) => {
                            if (!e.repeat && e.key === "Enter") commit();
                        }}
                    />
                    <Hint>
                        {tx(
                            "It answers when someone says its name or one of these (separate with commas). Handy when speech-to-text writes the name another way."
                        )}
                    </Hint>
                </Field>
            ) : null}
        </Group>
    );
}

const Group = styled.section`
    display: flex;
    flex-direction: column;
    gap: 12px;
`;

const Row = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 32px;
`;

const Instructions = styled(TextArea)`
    resize: vertical;
    min-height: 96px;
`;

const Hint = styled.p`
    margin: 0;
    font: ${studio.font.label} var(--studio-font, ${studio.font.sans});
    color: var(--studio-muted, ${studio.color.muted});
`;
