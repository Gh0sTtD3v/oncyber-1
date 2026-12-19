import { useEffect, useRef, useState } from "react";
import styled from "styled-components";
import { gameTokens as game } from "@styles/tokens";
import { tx } from "@components/context/I18nContext";
import type { ChatMessage } from "./avatarChatPrompt";
import type { ChatStatus, NearbyAvatar } from "./useAiAvatarChat";
import { AI_AVATAR_LIMITS } from "./aiAvatarSettings";

function errorText(reason: string, name: string) {
    switch (reason) {
        case "busy":
            return tx(
                "{name} needs a short break. Try again in a few minutes.",
                { name }
            );
        case "sign-in":
            return tx("Sign in to talk to {name}.", { name });
        case "restricted":
            return tx("{name} can't talk in this space.", { name });
        case "network":
            return tx("Couldn't reach {name}. Try again.", { name });
        default:
            return tx("{name} can't talk right now.", { name });
    }
}

function isTyping(target: EventTarget | null) {
    return (
        target instanceof HTMLElement &&
        (target.nodeName === "INPUT" ||
            target.nodeName === "TEXTAREA" ||
            target.isContentEditable)
    );
}

/**
 * Talking to an AI avatar while visiting: a prompt when one is within reach
 * (T or click), then a small conversation panel. Escape closes it and gives
 * focus back to where it was.
 */
/** The nearby avatar's live voice, when it has one. */
export interface NearbyVoice {
    /** It answers only when named. */
    gated: boolean;
    /** The visitor's mic is on. */
    micOn: boolean;
    /** What it said last ("" when nothing recent). */
    caption: string;
}

function voiceLine(voice: NearbyVoice, name: string) {
    if (!voice.micOn)
        return tx("Turn on your mic to talk to {name} out loud", { name });
    return voice.gated
        ? tx("Say “{name}” to talk out loud", { name })
        : tx("{name} is listening: talk out loud", { name });
}

export function AiAvatarChat({
    nearby,
    voice = null,
    open,
    messages,
    status,
    onOpen,
    onClose,
    onSend,
}: {
    nearby: NearbyAvatar | null;
    voice?: NearbyVoice | null;
    open: boolean;
    messages: ChatMessage[];
    status: ChatStatus;
    onOpen: () => void;
    onClose: () => void;
    onSend: (text: string) => void;
}) {
    const [draft, setDraft] = useState("");
    const input = useRef<HTMLInputElement>(null);
    const list = useRef<HTMLDivElement>(null);
    const returnFocus = useRef<Element | null>(null);

    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            if (!nearby || e.repeat) return;
            if (open && e.key === "Escape") {
                e.preventDefault();
                onClose();
                return;
            }
            if (!open && (e.key === "t" || e.key === "T") && !e.shiftKey) {
                if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey)
                    return;
                e.preventDefault();
                returnFocus.current = document.activeElement;
                onOpen();
            }
        }
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [nearby, open, onOpen, onClose]);

    useEffect(() => {
        if (open) {
            input.current?.focus();
            return;
        }
        const back = returnFocus.current as HTMLElement | null;
        returnFocus.current = null;
        if (back?.isConnected) back.focus?.();
    }, [open]);

    useEffect(() => {
        list.current?.scrollTo?.({ top: list.current.scrollHeight });
    }, [messages, status]);

    if (!nearby) return null;

    if (!open) {
        return (
            <>
                {voice ? (
                    <VoiceBox aria-live="polite">
                        {voice.caption ? (
                            <Caption>
                                <strong>{nearby.name}</strong> {voice.caption}
                            </Caption>
                        ) : null}
                        <VoiceHint>{voiceLine(voice, nearby.name)}</VoiceHint>
                    </VoiceBox>
                ) : null}
                <Prompt
                    type="button"
                    onClick={() => {
                        returnFocus.current = document.activeElement;
                        onOpen();
                    }}
                >
                    <Key aria-hidden>T</Key>
                    <span>
                        {voice
                            ? tx("Type to {name}", { name: nearby.name })
                            : tx("Talk to {name}", { name: nearby.name })}
                    </span>
                </Prompt>
            </>
        );
    }

    const busy = status.type === "thinking";
    const submit = () => {
        const text = draft.trim();
        if (!text || busy) return;
        setDraft("");
        onSend(text);
    };

    return (
        <Panel
            role="dialog"
            aria-label={tx("Talk to {name}", { name: nearby.name })}
        >
            <Header>
                <Name>{nearby.name}</Name>
                <Close type="button" onClick={onClose} aria-label={tx("Close")}>
                    ×
                </Close>
            </Header>
            <Messages ref={list} aria-live="polite">
                {messages.length === 0 ? (
                    <Note>
                        {tx("Say hello, or ask about the artworks here.")}
                    </Note>
                ) : null}
                {messages.map((m, i) => (
                    <Bubble key={i} $mine={m.role === "visitor"}>
                        {m.text}
                    </Bubble>
                ))}
                {status.type === "thinking" ? (
                    <Note role="status">
                        {tx("{name} is thinking…", { name: nearby.name })}
                    </Note>
                ) : status.type === "walking" ? (
                    <Note role="status">
                        {tx("Walking to {title}. Follow along!", {
                            title: status.title,
                        })}
                    </Note>
                ) : status.type === "error" ? (
                    <Note role="alert">
                        {errorText(status.reason, nearby.name)}
                    </Note>
                ) : null}
            </Messages>
            <Form
                onSubmit={(e) => {
                    e.preventDefault();
                    submit();
                }}
            >
                <Input
                    ref={input}
                    value={draft}
                    maxLength={AI_AVATAR_LIMITS.message}
                    placeholder={tx("Message {name}", { name: nearby.name })}
                    aria-label={tx("Message {name}", { name: nearby.name })}
                    autoComplete="off"
                    onChange={(e) => setDraft(e.target.value)}
                />
                <Send type="submit" disabled={busy || !draft.trim()}>
                    {tx("Send")}
                </Send>
            </Form>
        </Panel>
    );
}

const glass = `
    background: ${game.glass.tint};
    backdrop-filter: ${game.glass.blur};
    -webkit-backdrop-filter: ${game.glass.blur};
    box-shadow: ${game.glass.edge}, ${game.glass.shadow};
    color: ${game.color.ink};
    font-family: ${game.font.sans};
`;

const Prompt = styled.button`
    ${glass}
    position: fixed;
    left: 50%;
    bottom: 96px;
    transform: translateX(-50%);
    z-index: 20;
    display: flex;
    align-items: center;
    gap: 8px;
    height: ${game.info.height}px;
    padding: 0 ${game.info.padX}px 0 10px;
    border: 0;
    border-radius: ${game.radius.line}px;
    font-size: ${game.font.size.line}px;
    font-weight: ${game.font.weight.line};
    text-shadow: ${game.glass.textShadow};
    cursor: pointer;

    &:focus-visible {
        outline: 2px solid ${game.color.keyFill};
        outline-offset: 2px;
    }
`;

const VoiceBox = styled.div`
    position: fixed;
    left: 50%;
    bottom: ${96 + game.info.height + 8}px;
    transform: translateX(-50%);
    z-index: 20;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    width: min(420px, calc(100vw - ${game.edge * 2}px));
    pointer-events: none;
    text-align: center;
`;

const Caption = styled.p`
    ${glass}
    margin: 0;
    padding: 8px 12px;
    border-radius: ${game.radius.line}px;
    font-size: ${game.font.size.line}px;
    line-height: 1.35;
    text-shadow: ${game.glass.textShadow};
`;

const VoiceHint = styled.span`
    font-size: ${game.font.size.line}px;
    font-weight: ${game.font.weight.line};
    text-shadow: ${game.glass.textShadow};
`;

const Key = styled.span`
    display: grid;
    place-items: center;
    width: ${game.key.size}px;
    height: ${game.key.size}px;
    border-radius: 50%;
    background: ${game.color.keyFill};
    color: ${game.color.keyInk};
    font-size: ${game.font.size.key}px;
    font-weight: ${game.font.weight.key};
    text-shadow: none;
`;

const Panel = styled.div`
    ${glass}
    position: fixed;
    right: ${game.edge}px;
    bottom: 96px;
    z-index: 20;
    display: flex;
    flex-direction: column;
    width: min(340px, calc(100vw - ${game.edge * 2}px));
    max-height: min(420px, 60vh);
    border-radius: ${game.radius.line + 4}px;
    overflow: hidden;
`;

const Header = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 12px 6px 14px;
`;

const Name = styled.span`
    font-size: ${game.info.titleSize}px;
    font-weight: ${game.info.titleWeight};
`;

const Close = styled.button`
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: ${game.color.dim};
    font-size: 18px;
    line-height: 1;
    cursor: pointer;

    &:hover,
    &:focus-visible {
        color: ${game.color.ink};
        background: ${game.color.rule};
        outline: none;
    }
`;

const Messages = styled.div`
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 4px 12px 10px;
    overflow-y: auto;
    min-height: 60px;
`;

const Bubble = styled.div<{ $mine: boolean }>`
    align-self: ${({ $mine }) => ($mine ? "flex-end" : "flex-start")};
    max-width: 85%;
    padding: 7px 10px;
    border-radius: 12px;
    background: ${({ $mine }) => ($mine ? "#ffffff2e" : "#0000002e")};
    font-size: ${game.font.size.line}px;
    line-height: 1.4;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
`;

const Note = styled.div`
    color: ${game.color.dim};
    font-size: ${game.info.metaSize + 1}px;
`;

const Form = styled.form`
    display: flex;
    gap: 6px;
    padding: 8px;
    border-top: 1px solid ${game.color.rule};
`;

const Input = styled.input`
    flex: 1;
    min-width: 0;
    height: 34px;
    padding: 0 10px;
    border: 0;
    border-radius: 10px;
    background: #0000002e;
    color: ${game.color.ink};
    font: inherit;
    font-size: ${game.font.size.line}px;

    &::placeholder {
        color: ${game.color.dim};
    }

    &:focus-visible {
        outline: 1px solid ${game.color.dim};
    }
`;

const Send = styled.button`
    height: 34px;
    padding: 0 12px;
    border: 0;
    border-radius: 10px;
    background: ${game.color.keyFill};
    color: ${game.color.keyInk};
    font: inherit;
    font-size: ${game.font.size.line}px;
    font-weight: ${game.font.weight.key};
    cursor: pointer;

    &:disabled {
        opacity: 0.45;
        cursor: default;
    }
`;
