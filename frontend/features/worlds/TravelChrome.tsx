/**
 * What the page around a framed world shows while its visitor travels to
 * another world: the last frame of the world they left, under the page's
 * own dock and a chat box in its usual place. The frame changes beneath;
 * Oncyber's interface never leaves the screen, so the trip reads as one
 * avatar going somewhere, not as one page closing and another opening.
 */
import { useLayoutEffect, useRef, useState } from "react";
import styled from "styled-components";
import { baseTokens, lobbyTokens } from "@styles/tokens";
import LobbyChat, { type ConversationSocial } from "@features/lobby/LobbyChat";
import { aboveDockBottom } from "@features/content-host/experienceChrome";
import { NativeChatBox } from "@components/_3DExhibit-v2/ui/Chat/NativeChatBox";
import type { WorldTravel } from "@utils/nativeWorldTravel";

/** Under the page's shell (z-index 10010) and the chat box, over the frame. */
const COVER_Z = 5;

/** The departure's last frame, held over the frame while the next world loads. */
export function TravelCover({ trip }: { trip: WorldTravel }) {
    const box = useRef<HTMLDivElement>(null);
    // The same canvas moves from the page that left to the page that
    // arrives: both draw this cover, one after the other, in one commit.
    useLayoutEffect(() => {
        const canvas = trip.cover;
        if (!canvas || !box.current) return;
        Object.assign(canvas.style, {
            width: "100%",
            height: "100%",
            display: "block",
        });
        box.current.prepend(canvas);
    }, [trip]);
    return (
        <Cover ref={box} data-world-travel="cover" role="status">
            <span>Opening space…</span>
        </Cover>
    );
}

const Cover = styled.div`
    position: fixed;
    inset: 0;
    z-index: ${COVER_Z};
    background: ${baseTokens.color.frame};
    pointer-events: none;
    span {
        position: absolute;
        left: 0;
        right: 0;
        bottom: ${aboveDockBottom};
        text-align: center;
        color: ${lobbyTokens.color.tooltipInk};
        font-size: 12px;
        animation: travel-label 1.6s ease-in-out infinite;
    }
    @keyframes travel-label {
        50% {
            opacity: 0.4;
        }
    }
    @media (prefers-reduced-motion: reduce) {
        span {
            animation: none;
        }
    }
`;

const NOBODY: ConversationSocial = {
    sessionId: "",
    status: "connecting",
    players: [],
    messages: [],
    sendMessage: () => false,
};

/**
 * The space's chat box, in its place, while no world is there to hold it:
 * the next world's own chat takes over once it arrives. Nothing can be
 * sent from it, since there is no room yet to send to.
 */
export function TravelChat() {
    const input = useRef<HTMLInputElement>(null);
    const button = useRef<HTMLButtonElement>(null);
    const [open, setOpen] = useState(false);
    return (
        <NativeChatBox $hidden={false} data-world-travel="chat">
            <LobbyChat
                social={NOBODY}
                roomLabel="Room"
                spaceLabel="room"
                maxMessageLength={200}
                open={open}
                onOpenChange={setOpen}
                inputRef={input}
                buttonRef={button}
                hidden={false}
            />
        </NativeChatBox>
    );
}
