import React, { useEffect, useMemo, useRef, useState } from "react";
import LobbyChat, { ConversationSocial } from "@features/lobby/LobbyChat";
import { NativeChatBox as Container } from "./NativeChatBox";
import SpaceVoiceRequests from "@features/content-host/SpaceVoiceRequests";
import TravelChoiceNotice from "@features/social/TravelChoice";
import { useMultiplayer } from "../../context/MultiplayerProvider";
import { CHAT_TYPES } from "../../context/hooks/useChat";
import { useWorld } from "../../hooks/useWorld";
import { UPDATE_CHAT } from "../../three/factory/player/constants";
import { nativeConversation } from "@utils/chat/nativeConversations";

/** The native room owns identity and transport; the lobby supplies the shared view only. */
export default function Chat({
    exhibit,
    isMobile = false,
    isFlyMode = null,
    isFlyModeChatDisplayed = false,
}) {
    const { room, chat } = useMultiplayer();
    const world = useWorld();
    const inputRef = useRef<HTMLInputElement>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const [open, setOpen] = useState(false);
    const wasMobileOpen = useRef(false);
    const self = room.sessionId;
    const hidden = !!isFlyMode?.current && !isFlyModeChatDisplayed;
    const players = useMemo(
        () =>
            Object.values(chat.playersInfo || {}).map((person) => ({
                id: person.sessionId,
                name: person.userData?.username || "Visitor",
                avatar: person.userData?.avatar || "",
                isLocal: person.sessionId === self,
            })),
        [chat.playersInfo, self]
    );
    const messages = useMemo(
        () =>
            chat.messages
                .filter(
                    (message) =>
                        message.type === CHAT_TYPES.MESSAGE.label &&
                        nativeConversation(message, self)
                )
                .slice()
                .reverse()
                .map((message, index) => ({
                    id: `${message.sessionId}:${message.direct || "room"}:${
                        message.acc_date || index
                    }`,
                    sessionId: message.sessionId,
                    recipientId: message.direct || undefined,
                    name:
                        players.find(
                            (player) => player.id === message.sessionId
                        )?.name ||
                        message.username ||
                        "Visitor",
                    avatar: message.avatar,
                    text: message.text,
                    sentAt: Date.parse(message.acc_date || "") || 0,
                })),
        [chat.messages, self, players]
    );
    const social: ConversationSocial = {
        sessionId: self,
        status: chat.active ? "connected" : "offline",
        players,
        messages,
        sendMessage(text, recipientId) {
            const sent = chat.sendMessage({
                type: CHAT_TYPES.MESSAGE.label,
                payload: {
                    message: text,
                    messageType: "text",
                    loading: false,
                    recipientId,
                },
                roomId: room.id,
                sessionId: self,
            });
            if (!sent) return false;
            if (!recipientId)
                world.current?.updatePlayer({
                    type: UPDATE_CHAT,
                    payload: {
                        text: sent.text,
                        date: sent.date,
                        acc_date: sent.acc_date,
                    },
                });
            return true;
        },
    };
    useEffect(() => {
        // The native Enter shortcut already changes this flag. Keep engine movement
        // paused while either the search or message input owns focus.
        if (chat.isTyping) {
            chat.setIsMobileChatOpen(true);
            if (!containerRef.current?.contains(document.activeElement)) {
                setOpen(true);
                inputRef.current?.focus();
            }
        } else inputRef.current?.blur();
    }, [chat.isTyping, chat.isMobileChatOpen]);
    useEffect(() => {
        if (chat.isMobileChatOpen) {
            setOpen(true);
        } else if (wasMobileOpen.current) {
            setOpen(false);
            inputRef.current?.blur();
            document
                .querySelector<HTMLButtonElement>(
                    '[data-experience-action="chat"] > button'
                )
                ?.focus();
        }
        wasMobileOpen.current = !!chat.isMobileChatOpen;
    }, [chat.isMobileChatOpen]);
    useEffect(() => {
        chat.setChatMode("world");
        return () => chat.setIsTyping(false);
    }, [self]);
    const Notice = chat.messages[0]?.Text;
    return (
        <Container
            ref={containerRef}
            className="chat-container"
            id="native-room-chat"
            // A world script's HUD keeps clear of it (world-scripts/safeArea).
            data-game-overlay="chat"
            data-game-overlay-edge="bottom"
            // Only the composer is chrome; the lines above it float.
            data-game-overlay-box=".chat-composer"
            data-phone-chat-open={chat.isMobileChatOpen || undefined}
            $hidden={hidden}
            onFocusCapture={() => chat.setIsTyping(true)}
            onBlurCapture={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node))
                    chat.setIsTyping(false);
            }}
            onPointerDown={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
        >
            <LobbyChat
                social={social}
                roomLabel="Room"
                spaceLabel="room"
                maxMessageLength={200}
                disabledReason={
                    chat.isChatDisabled ? "Chat is disabled in this world." : ""
                }
                open={open}
                onOpenChange={(value) => {
                    setOpen(value);
                    if (!value) {
                        chat.setIsTyping(false);
                        chat.setIsMobileChatOpen(false);
                    }
                }}
                inputRef={inputRef}
                buttonRef={buttonRef}
                hidden={hidden}
                notices={
                    <>
                        <TravelChoiceNotice />
                        <SpaceVoiceRequests />
                        {Notice && (
                            <div className="native-chat-notice" role="status">
                                <Notice />
                            </div>
                        )}
                    </>
                }
            />
        </Container>
    );
}
