import { useEffect, useId, useState } from "react";
import styled from "styled-components";
import { NButton } from "@features/studio/components/StudioButton";
import { Field } from "@features/studio/styles/Field";
import { Label } from "@features/studio/styles/Label";
import { TextInput } from "@features/studio/styles/Input";
import { studioTokens as studio } from "@styles/tokens";
import { tx } from "@components/context/I18nContext";
import AIApi from "@api/ai/_api";

type SecretState =
    | { type: "loading" }
    | { type: "set"; hint: string }
    | { type: "unset" }
    | { type: "error" };

/**
 * Voice: the console bot this avatar speaks as, and its project secret.
 * The bot ID is saved with the avatar (it is public). The secret goes
 * straight to the server, which keeps it; this panel only ever gets a hint
 * back ("psk_…a1b2").
 */
export function VoiceFields({
    exhibitId,
    avatarId,
    botId,
    onBotId,
}: {
    exhibitId: string;
    avatarId: string;
    botId: string;
    onBotId: (botId: string) => void;
}) {
    const ids = useId();
    const [typedBot, setTypedBot] = useState(botId);
    const [secret, setSecret] = useState<SecretState>({ type: "loading" });
    const [replacing, setReplacing] = useState(false);
    const [typedSecret, setTypedSecret] = useState("");
    const [message, setMessage] = useState("");
    const [busy, setBusy] = useState(false);

    useEffect(() => setTypedBot(botId), [botId]);

    useEffect(() => {
        let live = true;
        AIApi.avatarVoiceSecret({ exhibitId, avatarId, action: "status" })
            .then((res: any) => {
                if (!live) return;
                setSecret(
                    res?.hint
                        ? { type: "set", hint: res.hint }
                        : { type: "unset" }
                );
            })
            .catch(() => live && setSecret({ type: "error" }));
        return () => {
            live = false;
        };
    }, [exhibitId, avatarId]);

    const saveSecret = async () => {
        if (!typedSecret.trim() || busy) return;
        setBusy(true);
        setMessage("");
        try {
            const res: any = await AIApi.avatarVoiceSecret({
                exhibitId,
                avatarId,
                action: "set",
                secret: typedSecret.trim(),
            });
            if (res?.type === "invalid") {
                setMessage(
                    tx("That doesn't look like a project secret (psk_…).")
                );
                return;
            }
            setSecret({ type: "set", hint: res.hint });
            setTypedSecret("");
            setReplacing(false);
        } catch {
            setMessage(tx("Couldn't save the secret. Try again."));
        } finally {
            setBusy(false);
        }
    };

    const removeSecret = async () => {
        if (busy) return;
        setBusy(true);
        setMessage("");
        try {
            await AIApi.avatarVoiceSecret({
                exhibitId,
                avatarId,
                action: "clear",
            });
            setSecret({ type: "unset" });
        } catch {
            setMessage(tx("Couldn't remove the secret. Try again."));
        } finally {
            setBusy(false);
        }
    };

    const showInput =
        secret.type === "unset" || secret.type === "error" || replacing;

    return (
        <Group aria-label={tx("Voice")}>
            <Label className="component-label">{tx("Voice")}</Label>
            <Hint>
                {tx(
                    "Visitors with a mic talk to it out loud. Its instructions, knowledge and voice come from the bot in the AI console."
                )}
            </Hint>
            <Field style={{ gap: 4 }}>
                <Label className="component-label" id={`${ids}bot`}>
                    {tx("Bot ID")}
                </Label>
                <TextInput
                    aria-labelledby={`${ids}bot`}
                    value={typedBot}
                    maxLength={80}
                    placeholder="bot_a1b2c3d4e5f6g7h8"
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => setTypedBot(e.target.value)}
                    onBlur={() => onBotId(typedBot)}
                    onKeyDown={(e) => {
                        if (!e.repeat && e.key === "Enter") onBotId(typedBot);
                    }}
                />
            </Field>
            <Field style={{ gap: 4 }}>
                <Label className="component-label" id={`${ids}secret`}>
                    {tx("Project secret")}
                </Label>
                {secret.type === "loading" ? (
                    <Hint>{tx("Checking…")}</Hint>
                ) : showInput ? (
                    <Inline>
                        <TextInput
                            aria-labelledby={`${ids}secret`}
                            type="password"
                            value={typedSecret}
                            maxLength={300}
                            placeholder="psk_…"
                            autoComplete="new-password"
                            spellCheck={false}
                            onChange={(e) => setTypedSecret(e.target.value)}
                            onKeyDown={(e) => {
                                if (!e.repeat && e.key === "Enter")
                                    saveSecret();
                            }}
                        />
                        <NButton
                            disabled={busy || !typedSecret.trim()}
                            onClick={saveSecret}
                        >
                            {tx("Save")}
                        </NButton>
                    </Inline>
                ) : (
                    <Inline>
                        <Saved>
                            {tx("Saved on the server · {hint}", {
                                hint: secret.type === "set" ? secret.hint : "",
                            })}
                        </Saved>
                        <NButton outline onClick={() => setReplacing(true)}>
                            {tx("Replace")}
                        </NButton>
                        <NButton outline disabled={busy} onClick={removeSecret}>
                            {tx("Remove")}
                        </NButton>
                    </Inline>
                )}
                <Hint>
                    {message ||
                        tx(
                            "Only the server reads it; visitors never receive it."
                        )}
                </Hint>
            </Field>
        </Group>
    );
}

const Group = styled.section`
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-top: 8px;
    border-top: 1px solid var(--studio-line, ${studio.color.line});
`;

const Inline = styled.div`
    display: flex;
    align-items: center;
    gap: 8px;
    > input {
        flex: 1;
        min-width: 0;
    }
`;

const Saved = styled.span`
    flex: 1;
    font: ${studio.font.label} var(--studio-font, ${studio.font.sans});
    color: var(--studio-ink, ${studio.color.ink});
`;

const Hint = styled.p`
    margin: 0;
    font: ${studio.font.label} var(--studio-font, ${studio.font.sans});
    color: var(--studio-muted, ${studio.color.muted});
`;
