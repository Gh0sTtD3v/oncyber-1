import { useEffect, useId, useState } from "react";
import styled from "styled-components";
import { NButton } from "@features/studio/components/StudioButton";
import { TextInput } from "@features/studio/styles/Input";
import { studioTokens as studio } from "@styles/tokens";
import { tx } from "@components/context/I18nContext";
import { Label } from "@features/studio/styles/Label";
import AIApi from "@api/ai/_api";

type KeyState =
    | { type: "loading" }
    | { type: "set"; hint: string }
    | { type: "unset" }
    | { type: "error" };

const SAVE_PROBLEMS: Record<string, string> = {
    invalid: "That doesn't look like an OpenAI API key (sk-…).",
    refused: "OpenAI refused this key. Check it and try again.",
    unreachable: "Couldn't reach OpenAI to check the key. Try again.",
};

/**
 * The account's own OpenAI API key, which all its bots talk with. It goes
 * straight to the server, which checks it with OpenAI and keeps it; this
 * field only ever gets a hint back ("sk-…a1b2").
 */
export function OpenAiKeyField({
    onChange,
}: {
    /** Whether a key is saved, once known. */
    onChange?: (hasKey: boolean) => void;
}) {
    const ids = useId();
    const [key, setKey] = useState<KeyState>({ type: "loading" });
    const [replacing, setReplacing] = useState(false);
    const [typed, setTyped] = useState("");
    const [message, setMessage] = useState("");
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        if (key.type === "set") onChange?.(true);
        if (key.type === "unset") onChange?.(false);
    }, [key.type]);

    useEffect(() => {
        let live = true;
        AIApi.myOpenAiKey({ action: "status" })
            .then((res: any) => {
                if (!live) return;
                setKey(
                    res?.hint
                        ? { type: "set", hint: res.hint }
                        : { type: "unset" }
                );
            })
            .catch(() => live && setKey({ type: "error" }));
        return () => {
            live = false;
        };
    }, []);

    const save = async () => {
        if (!typed.trim() || busy) return;
        setBusy(true);
        setMessage("");
        try {
            const res: any = await AIApi.opts({
                timeout: 20_000,
            }).myOpenAiKey({
                action: "set",
                key: typed.trim(),
            });
            if (res?.type !== "ok") {
                setMessage(
                    tx(SAVE_PROBLEMS[res?.type] ?? SAVE_PROBLEMS.unreachable)
                );
                return;
            }
            setKey({ type: "set", hint: res.hint });
            setTyped("");
            setReplacing(false);
        } catch {
            setMessage(tx("Couldn't save the key. Try again."));
        } finally {
            setBusy(false);
        }
    };

    const remove = async () => {
        if (busy) return;
        setBusy(true);
        setMessage("");
        try {
            await AIApi.myOpenAiKey({ action: "clear" });
            setKey({ type: "unset" });
        } catch {
            setMessage(tx("Couldn't remove the key. Try again."));
        } finally {
            setBusy(false);
        }
    };

    const showInput = key.type === "unset" || key.type === "error" || replacing;

    return (
        <Group>
            <Label className="component-label" id={`${ids}key`}>
                {tx("OpenAI API key")}
            </Label>
            <Hint>
                {tx(
                    "Your bots talk with your own OpenAI account. Create a key at platform.openai.com and paste it here."
                )}
            </Hint>
            {key.type === "loading" ? (
                <Hint>{tx("Checking…")}</Hint>
            ) : showInput ? (
                <Inline>
                    <TextInput
                        aria-labelledby={`${ids}key`}
                        type="password"
                        value={typed}
                        maxLength={400}
                        placeholder="sk-…"
                        autoComplete="new-password"
                        spellCheck={false}
                        onChange={(e) => setTyped(e.target.value)}
                        onKeyDown={(e) => {
                            if (!e.repeat && e.key === "Enter") save();
                        }}
                    />
                    <NButton
                        size="small"
                        disabled={busy || !typed.trim()}
                        onClick={save}
                    >
                        {busy ? tx("Checking…") : tx("Save")}
                    </NButton>
                    {replacing ? (
                        <NButton
                            size="small"
                            outline
                            overrideTheme="dark"
                            onClick={() => {
                                setReplacing(false);
                                setTyped("");
                                setMessage("");
                            }}
                        >
                            {tx("Cancel")}
                        </NButton>
                    ) : null}
                </Inline>
            ) : (
                <Inline>
                    <Saved>
                        {tx("Saved on the server · {hint}", {
                            hint: key.type === "set" ? key.hint : "",
                        })}
                    </Saved>
                    <NButton
                        size="small"
                        outline
                        overrideTheme="dark"
                        onClick={() => setReplacing(true)}
                    >
                        {tx("Replace")}
                    </NButton>
                    <NButton
                        size="small"
                        outline
                        overrideTheme="dark"
                        disabled={busy}
                        onClick={remove}
                    >
                        {tx("Remove")}
                    </NButton>
                </Inline>
            )}
            {message ? (
                <Problem role="alert">{message}</Problem>
            ) : key.type === "error" ? (
                <Problem role="alert">
                    {tx("Couldn't check your key. Reload to try again.")}
                </Problem>
            ) : null}
            <Hint>
                {tx(
                    "Only the server reads the key; visitors never receive it. Every conversation is billed to that OpenAI account, so set a monthly spending limit there."
                )}
            </Hint>
        </Group>
    );
}

const Group = styled.section`
    display: flex;
    flex-direction: column;
    gap: 8px;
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

const Problem = styled(Hint)`
    color: ${studio.color.danger};
`;
