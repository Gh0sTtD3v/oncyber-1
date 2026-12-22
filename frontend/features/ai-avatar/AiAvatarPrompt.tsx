import styled from "styled-components";
import { gameTokens as game } from "@styles/tokens";
import { tx } from "@components/context/I18nContext";
import type { NearbyAvatar } from "./useNearbyAiAvatar";

/** The nearby avatar's voice. */
export interface NearbyVoice {
    /** Someone in the room has its voice connected. */
    live: boolean;
    /** It answers only when named. */
    gated: boolean;
    /** The visitor's mic is on. */
    micOn: boolean;
    /** Why its voice couldn't start on this visitor ("" when fine). */
    problem: string;
}

const VOICE_PROBLEMS: Record<string, string> = {
    "no-bot": "it has no bot yet",
    bot: "its bot is gone, or its owner doesn't edit this world",
    "no-key": "its bot's owner hasn't set an OpenAI key",
    key: "OpenAI refused its owner's key",
    limit: "its owner's OpenAI spending limit is reached",
    busy: "too many conversations right now",
    "sign-in": "sign in to talk to it",
    restricted: "this space is locked",
    connect: "the connection failed",
};

export function voiceLine(voice: NearbyVoice, name: string) {
    if (voice.problem)
        return tx("{name} can't talk: {why}", {
            name,
            why: tx(
                VOICE_PROBLEMS[voice.problem] ??
                    "its voice service is unavailable"
            ),
        });
    if (!voice.micOn) return tx("Turn on your mic to talk to {name}", { name });
    if (!voice.live) return tx("Connecting {name}'s voice…", { name });
    return voice.gated
        ? tx("Say “{name}” to talk", { name })
        : tx("{name} is listening: just talk", { name });
}

/**
 * Near an AI avatar: how to talk to it out loud. What it hears and says
 * goes into the chat (voice/voiceTranscript).
 */
export function AiAvatarPrompt({
    nearby,
    voice,
}: {
    nearby: NearbyAvatar | null;
    voice: NearbyVoice | null;
}) {
    if (!nearby || !voice) return null;
    return (
        <Box aria-live="polite">
            <Status>{voiceLine(voice, nearby.name)}</Status>
        </Box>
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

const Box = styled.div`
    position: fixed;
    left: 50%;
    bottom: 124px;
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

const Status = styled.span`
    ${glass}
    display: inline-flex;
    align-items: center;
    height: ${game.info.height}px;
    padding: 0 ${game.info.padX}px;
    border-radius: ${game.radius.line}px;
    font-size: ${game.font.size.line}px;
    font-weight: ${game.font.weight.line};
    text-shadow: ${game.glass.textShadow};
`;
