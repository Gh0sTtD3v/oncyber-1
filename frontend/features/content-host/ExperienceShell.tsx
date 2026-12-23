import ImmersiveViewportStyle from "./ImmersiveViewportStyle";
import React, { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useMediaQuery } from "@components/hooks/useMediaQuery";
import LobbyChat from "@features/lobby/LobbyChat";
import LobbyConversationSurface from "@features/lobby/LobbyConversationSurface";
import styled from "styled-components";
import dynamic from "next/dynamic";
import Icon from "@features/landing-carousel/components/Icon";
import ConnectionStatus, {
    type ConnectionStatusProps,
} from "@ui/components/ConnectionStatus";
import InlineError from "@ui/components/InlineError";
import ExperienceControlIcon, {
    experienceControlIconAsset,
} from "@ui/components/ExperienceControlIcon";
import { brandFoundation } from "@styles/brand";
import { baseTokens, lobbyTokens } from "@styles/tokens";
import { goToLobby, goToPreviousExperience } from "@utils/experienceNavigation";
import { useIsWorldDocument } from "@features/worlds/worldDocument";
import { useWorldDock } from "@features/worlds/useWorldDock";
import { isTypingTarget } from "@features/games/contract/gameInput";
import {
    aboveDockBottom,
    experienceControl,
    experienceDockControl,
    experienceDockLabel,
    nativeCompactControlsQuery,
    nativePhoneControlsQuery,
    phoneHeaderLeft,
    phoneHeaderRight,
} from "./experienceChrome";
import PointerLockHint, { usePointerLocked } from "./PointerLockHint";
import SoundHint from "@features/sound/SoundHint";
import { watchMuteSoundKey } from "@features/sound/soundKey";
// The site's header, with its account menu. It is drawn by the page: in a
// framed world it is never rendered, and so never fetched.
const Header = dynamic(
    () => import("@features/landing-carousel/components/Header")
);

// Loaded on first open: it pulls in account, bookmark and guestbook code.
const SpaceInfoSidebar = dynamic(
    () => import("@features/space-info/SpaceInfoSidebar"),
    { ssr: false }
);

export interface ExperienceShellAction {
    id: string;
    label: string;
    icon?: string;
    active?: boolean;
    expanded?: boolean;
    controls?: string;
    disabled?: boolean;
    /** Keep the dock item mounted while it animates out of view. */
    concealed?: boolean;
    badge?: number | string;
    micStatus?: "live" | "off" | "pending";
    /**
     * A key (`KeyboardEvent.code`) that, with Cmd or Ctrl held, presses this
     * action. Only ever with the modifier: a key on its own is the world's.
     */
    shortcut?: string;
    onClick(): void;
    buttonRef?: React.Ref<HTMLButtonElement>;
}

/** The key of a shortcut as people read it: `KeyM` is M. */
const shortcutKey = (code: string) => code.replace(/^(Key|Digit)/, "");

/**
 * Why the last dock action did not go through, said just above the dock
 * (docs/feedback.md). `onRetry` when running it again can help.
 */
export interface ExperienceShellNotice {
    message: React.ReactNode;
    onRetry?(): void;
    /** What the notice's button says when it is not a retry. */
    actionLabel?: string;
}

/** A world supplies its room connection. The lobby owns the conversation UI. */
export type ExperienceShellChat = Omit<
    React.ComponentProps<typeof LobbyChat>,
    "buttonRef"
>;

export interface ExperienceShellProps {
    title: string;
    onExit(): void;
    /**
     * Opens the 2D main page, for the back button of a visitor who did not
     * come from the lobby. `onExit` when omitted.
     */
    onHome?(): void;
    exitLabel?: string;
    /**
     * Runs the back button instead of the usual way back, for a page that
     * has its own (a game asks its frame for a last picture first).
     */
    onBack?(): void;
    /** A line about the place itself, such as "Ready to enter". */
    status?: string;
    /**
     * The visitor's link to the people here, in the lobby's words. Shown in
     * the same line when there is no `status`; omit it where nobody else
     * can be present. While offline it can carry why, and the way back.
     */
    connection?: Pick<
        ConnectionStatusProps,
        "state" | "count" | "reason" | "action" | "label"
    >;
    actions?: ExperienceShellAction[];
    /** A failure of one of `actions`, shown above the dock. */
    notice?: ExperienceShellNotice;
    chat?: ExperienceShellChat;
    children?: React.ReactNode;
    showHeader?: boolean;
    /**
     * M turns the place's sound off and on (features/sound). A page that
     * takes M through its own key handling (a game) passes false.
     */
    soundKey?: boolean;
    /**
     * The space connection machine's own state (multiplayerConnection.ts),
     * shown as `data-state` for browser tests and agents to wait on.
     */
    connectionState?: string;
    /** Makes the top-left title open the space info sidebar for this space. */
    spaceId?: string;
    /** Runs when the title opens the sidebar (e.g. to close other panels). */
    onTitleClick?(): void;
    /** Native scenes: invite mouse users to click in and look around. */
    lookHint?: boolean;
    /**
     * Something else owns the bottom of the screen (search, the avatar
     * picker), so the dock steps out of its way, as it does unframed.
     */
    dockAway?: boolean;
    onConnected?: (
        userData: any,
        account: string,
        token: string
    ) => void | Promise<void>;
}

export function ExperienceIcon({
    name,
    size,
}: {
    name: string;
    size?: number;
}) {
    if (experienceControlIconAsset(name))
        return (
            <ExperienceControlIcon
                name={name}
                size={size}
                className="experience-icon"
            />
        );
    return (
        <img
            className="experience-icon"
            src={`/icons/${name}.svg`}
            alt=""
            aria-hidden="true"
            width={size ?? 18}
            height={size ?? 18}
            draggable={false}
        />
    );
}

/** Trusted host UI. Renderers own their scene and lifecycle; this owns no engine. */
export default function ExperienceShell({
    title,
    onExit,
    onHome,
    exitLabel = "Back to previous world",
    onBack,
    status,
    connection,
    actions = [],
    notice,
    chat,
    children,
    showHeader = true,
    soundKey,
    connectionState,
    spaceId,
    onTitleClick,
    lookHint = false,
    dockAway = false,
    onConnected,
}: ExperienceShellProps) {
    const locked = usePointerLocked();
    const [infoOpen, setInfoOpen] = useState(false);
    // Inside the site's frame the page draws the header, the title and
    // Back; the world keeps only its own controls (features/worlds).
    const framedWorld = useIsWorldDocument();
    // On a phone the chat is a dock button, as in the lobby and spaces:
    // closed, its lines sit above the dock and the composer is away; open,
    // the composer takes the dock's row beside the mic and close buttons.
    const phone = useMediaQuery(nativePhoneControlsQuery);
    const foldChat = phone && !!chat && !framedWorld;
    const phoneChatOpen = foldChat && chat.open && !chat.hidden;
    const chatId = useId();
    const chatButton = useRef<HTMLButtonElement>(null);
    const switcher = useRef<HTMLButtonElement>(null);
    if (foldChat)
        actions = withPhoneChat(actions, {
            open: phoneChatOpen,
            controls: chatId,
            buttonRef: chatButton,
            onClick: () => {
                document.exitPointerLock?.();
                // Commit before focusing so iOS opens its keyboard in this tap.
                flushSync(() => chat.onOpenChange(!phoneChatOpen));
                if (!phoneChatOpen) chat.inputRef.current?.focus();
            },
        });
    // The dock's shortcuts: Cmd or Ctrl with an action's key. Never a key
    // on its own, and never while the visitor types.
    const shortcuts = useRef(actions);
    shortcuts.current = actions;
    const [mac, setMac] = useState(false);
    useEffect(() => {
        const onMac = /Mac|iPhone|iPad/.test(navigator.platform);
        setMac(onMac);
        const key = (event: KeyboardEvent) => {
            if (
                // Control on a Mac, as the tooltip says: Command with some
                // letters is the system's (⌘M minimizes the window).
                !(onMac ? event.ctrlKey && !event.metaKey : event.ctrlKey) ||
                event.altKey ||
                event.repeat ||
                event.isComposing ||
                event.defaultPrevented ||
                isTypingTarget(event.target)
            )
                return;
            const action = shortcuts.current.find(
                (candidate) => candidate.shortcut === event.code
            );
            if (!action || action.disabled || action.concealed) return;
            event.preventDefault();
            action.onClick();
        };
        window.addEventListener("keydown", key);
        return () => window.removeEventListener("keydown", key);
    }, []);
    // Framed, the dock: its buttons are drawn by the page, in this place,
    // and a press comes back here. The world's own stays laid out, unseen,
    // so what opens from a button still opens beside it.
    useWorldDock(framedWorld ? actions : null, connection);
    useEffect(
        () => (soundKey === false ? undefined : watchMuteSoundKey()),
        [soundKey]
    );
    return (
        <Shell
            data-experience-chrome
            data-phone-chat-open={phoneChatOpen || undefined}
            aria-label="Oncyber world controls"
            data-pointer-locked={locked || undefined}
        >
            <ImmersiveViewportStyle />
            {showHeader && !framedWorld && (
                <Header
                    menu={null}
                    search={null}
                    immersive
                    onHome={() => goToLobby(onExit)}
                    onConnected={onConnected}
                />
            )}
            <div
                className="experience-place"
                data-game-overlay="place"
                data-game-overlay-edge="top"
                style={framedWorld ? { display: "none" } : undefined}
            >
                <button
                    type="button"
                    className="experience-back"
                    aria-label={exitLabel}
                    onClick={() =>
                        onBack
                            ? onBack()
                            : // Back to the 3D lobby only for a visitor who
                              // came from it; otherwise to the 2D main page.
                              goToPreviousExperience(
                                  () => goToLobby(onExit),
                                  onHome ?? onExit
                              )
                    }
                >
                    <Icon name="back" size={17} />
                </button>
                <div
                    className="experience-title"
                    data-machine={connectionState && "space-connection"}
                    data-state={connectionState}
                >
                    {spaceId ? (
                        <button
                            type="button"
                            className="experience-title-button"
                            title={title}
                            aria-haspopup="dialog"
                            aria-expanded={infoOpen}
                            aria-label={`${title}, world info`}
                            onClick={() => {
                                onTitleClick?.();
                                setInfoOpen(true);
                            }}
                        >
                            <span className="experience-title-text">
                                {title}
                            </span>
                            <span
                                className="experience-title-info"
                                aria-hidden="true"
                            >
                                <ExperienceIcon name="info" size={14} />
                            </span>
                        </button>
                    ) : (
                        <span title={title}>{title}</span>
                    )}
                    {status ? (
                        <small role="status">{status}</small>
                    ) : (
                        connection?.state && (
                            <ConnectionStatus {...connection} />
                        )
                    )}
                </div>
            </div>
            {infoOpen && spaceId && (
                <SpaceInfoSidebar
                    id="space-info"
                    spaceId={spaceId}
                    fallback={{ title }}
                    onClose={() => setInfoOpen(false)}
                />
            )}
            {chat && (
                <LobbyConversationSurface
                    id={chatId}
                    className="experience-chat"
                    data-phone-chat={
                        foldChat
                            ? phoneChatOpen
                                ? "open"
                                : "closed"
                            : undefined
                    }
                    data-hidden={chat.hidden || undefined}
                    data-game-overlay="chat"
                    data-game-overlay-edge="bottom"
                    data-game-overlay-box=".chat-composer"
                >
                    <LobbyChat {...chat} buttonRef={switcher} />
                </LobbyConversationSurface>
            )}
            {notice?.message && (
                <div className="experience-notice">
                    <InlineError
                        message={notice.message}
                        onRetry={notice.onRetry}
                        retryLabel={notice.actionLabel}
                    />
                </div>
            )}
            {actions.length > 0 && (
                <div
                    className="experience-dock"
                    data-game-overlay="dock"
                    data-game-overlay-edge="bottom"
                    role="toolbar"
                    aria-label="World actions"
                    aria-hidden={framedWorld || dockAway || undefined}
                    style={
                        framedWorld || dockAway
                            ? { visibility: "hidden", pointerEvents: "none" }
                            : undefined
                    }
                >
                    {actions.map((action) => (
                        <div
                            className="experience-dock-item"
                            key={action.id}
                            data-experience-action={action.id}
                            aria-hidden={action.concealed || undefined}
                        >
                            <span
                                className="experience-tooltip"
                                aria-hidden="true"
                            >
                                {action.label}
                                {/* On a Mac the key shown is Control:
                                    with Command, some letters are the
                                    system's own (⌘M puts the window
                                    away) and never reach the page. */}
                                {action.shortcut &&
                                    ` · ${mac ? "⌃" : "Ctrl+"}${shortcutKey(
                                        action.shortcut
                                    )}`}
                            </span>
                            <button
                                type="button"
                                ref={action.buttonRef}
                                aria-label={action.label}
                                aria-keyshortcuts={
                                    action.shortcut
                                        ? `Control+${shortcutKey(
                                              action.shortcut
                                          )}`
                                        : undefined
                                }
                                aria-pressed={
                                    action.expanded == null
                                        ? action.active
                                        : undefined
                                }
                                aria-expanded={action.expanded}
                                aria-controls={action.controls}
                                disabled={action.disabled || action.concealed}
                                tabIndex={action.concealed ? -1 : undefined}
                                onClick={action.onClick}
                            >
                                {action.icon ? (
                                    <ExperienceIcon name={action.icon} />
                                ) : (
                                    <span aria-hidden="true">
                                        {action.label.slice(0, 1)}
                                    </span>
                                )}
                                {/* Only a live mic gets a dot (green);
                                    off or waiting shows none (Rayan,
                                    2026-12-19). */}
                                {action.micStatus === "live" && (
                                    <span
                                        aria-hidden="true"
                                        data-mic-status={action.micStatus}
                                    />
                                )}
                            </button>
                            {action.badge != null && (
                                <span
                                    className="experience-badge"
                                    aria-hidden="true"
                                >
                                    <span
                                        className="experience-badge-dot"
                                        data-offline={
                                            typeof action.badge !== "number" ||
                                            undefined
                                        }
                                    />
                                    {action.badge}
                                </span>
                            )}
                        </div>
                    ))}
                </div>
            )}
            <PointerLockHint
                locked={locked}
                lookHint={lookHint}
                paused={
                    !!chat?.open || actions.some((action) => action.expanded)
                }
            />
            <SoundHint />
            {children}
        </Shell>
    );
}

/**
 * The dock with the chat folded into it on a phone: a chat button after the
 * mic, and while it's open every other button steps aside.
 */
export function withPhoneChat(
    actions: ExperienceShellAction[],
    chat: {
        open: boolean;
        controls: string;
        buttonRef: React.Ref<HTMLButtonElement>;
        onClick(): void;
    }
): ExperienceShellAction[] {
    const button: ExperienceShellAction = {
        id: "chat",
        label: chat.open ? "Close chat" : "Open chat",
        icon: chat.open ? "x" : "message-circle",
        expanded: chat.open,
        controls: chat.controls,
        buttonRef: chat.buttonRef,
        onClick: chat.onClick,
    };
    const at = actions.findIndex((action) => action.id === "voice") + 1;
    return [...actions.slice(0, at), button, ...actions.slice(at)].map(
        (action) =>
            chat.open && !["voice", "chat"].includes(action.id)
                ? { ...action, concealed: true }
                : action
    );
}

export const ExperiencePanel = styled.section`
    position: absolute;
    z-index: 6;
    bottom: ${aboveDockBottom};
    left: 50%;
    transform: translateX(-50%);
    width: 390px;
    max-width: calc(100% - 32px);
    max-height: calc(100svh - 190px);
    overflow: auto;
    color: #e8e9ec;
    background: #191919;
    border: 1px solid #ffffff12;
    border-radius: 24px;
    box-shadow: 0 12px 32px #00000026;
    pointer-events: auto;
    padding: 16px;
    box-sizing: border-box;
    h2 {
        font-size: 16px;
        font-weight: 500;
        margin: 0;
    }
    .experience-panel-heading {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        margin-bottom: 12px;
    }
    .experience-panel-heading > button {
        ${experienceControl} width: 32px;
        height: 32px;
    }
    .experience-panel-actions {
        display: grid;
        gap: 8px;
    }
    .experience-panel-actions > button {
        padding: 12px;
        border-radius: 12px;
        border: 1px solid #ffffff18;
        background: #242424;
        color: inherit;
        text-align: left;
        cursor: pointer;
    }
    @media (max-width: 680px) {
        border-radius: 16px;
    }
`;

const Shell = styled.div`
    ${brandFoundation}
    position: fixed;
    inset: 0;
    z-index: 10010;
    pointer-events: none;
    color: #e8e9ec;
    --landing-header-height: 88px;
    --accent: #d3ec42;
    > header {
        margin: 0 24px;
        pointer-events: none;
    }
    /* While looking around, the top bar steps aside until Esc. */
    > header,
    .experience-place {
        transition: opacity 180ms ease, transform 180ms ease;
    }
    &[data-pointer-locked] > header,
    &[data-pointer-locked] .experience-place {
        opacity: 0;
        transform: translateY(-8px);
        visibility: hidden;
        pointer-events: none;
    }
    @media (prefers-reduced-motion: reduce) {
        > header,
        .experience-place {
            transition: none;
        }
    }
    > header .brand,
    > header .account-actions {
        pointer-events: auto;
    }
    button,
    input {
        font: inherit;
    }
    button:focus-visible,
    a:focus-visible {
        outline: 2px solid #e8e9ec;
        outline-offset: 3px;
    }
    .experience-icon {
        display: block;
        flex-shrink: 0;
    }
    img.experience-icon {
        filter: invert(1);
    }
    .experience-place {
        position: absolute;
        top: 24px;
        left: 24px;
        display: flex;
        align-items: center;
        gap: 12px;
        max-width: calc(50% - 110px);
        pointer-events: auto;
    }
    .experience-back {
        ${experienceControl}
    }
    .experience-title {
        min-width: 0;
        text-shadow: ${lobbyTokens.header.textShadow};
        font-size: 14px;
        font-weight: 400;
        /* Even line boxes stay on whole pixels beside the 40/44px controls. */
        line-height: 20px;
    }
    .experience-title > span,
    .experience-title-text {
        display: block;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .experience-title-button {
        display: inline-flex;
        align-items: center;
        gap: 6px;
    }
    .experience-title-text {
        min-width: 0;
    }
    .experience-title-info {
        display: grid;
        place-items: center;
        flex: 0 0 auto;
        opacity: 0.6;
        transition: opacity 0.15s;
    }
    .experience-title-info .experience-icon {
        width: 14px;
        height: 14px;
    }
    .experience-title-button:hover .experience-title-info,
    .experience-title-button:focus-visible .experience-title-info {
        opacity: 1;
    }
    .experience-title-button {
        /* The negative margins keep the text aligned; give them back here. */
        max-width: calc(100% + 12px);
        margin: -2px -6px;
        padding: 2px 6px;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: inherit;
        font: inherit;
        line-height: inherit;
        text-align: left;
        cursor: pointer;
    }
    .experience-title-button:hover {
        background: #ffffff14;
    }
    .experience-title-button:focus-visible {
        outline: 2px solid #e8e9ec;
        outline-offset: 1px;
    }
    .experience-title small {
        display: block;
        margin-top: 4px;
        color: #969aa3;
        font-size: 11px;
        line-height: 16px;
    }
    /* The shared connection line sits where the status line does. */
    .experience-title .presence-status,
    .experience-title .presence-reason {
        line-height: 16px;
    }
    /* Lighter than elsewhere: this line sits straight on the world. */
    .experience-title .presence-status {
        color: ${lobbyTokens.color.tooltipInk};
    }
    .experience-dock {
        position: absolute;
        left: 50%;
        bottom: max(20px, calc(env(safe-area-inset-bottom) + 8px));
        transform: translateX(-50%);
        display: flex;
        gap: 8px;
        max-width: calc(100% - 24px);
        pointer-events: auto;
    }
    .experience-dock-item {
        position: relative;
    }
    /* Above the dock, where the open panels sit. */
    .experience-notice {
        position: absolute;
        z-index: 7;
        left: 50%;
        bottom: ${aboveDockBottom};
        transform: translateX(-50%);
        width: max-content;
        max-width: min(390px, calc(100% - 32px));
        pointer-events: auto;
    }
    .experience-notice > [role="alert"] {
        background: #14161be6;
    }
    .experience-dock-item > button {
        ${experienceDockControl}
    }
    .experience-tooltip {
        ${experienceDockLabel}
        position: absolute;
        bottom: calc(100% + 12px);
        left: 50%;
        transform: translateX(-50%);
        opacity: 0;
        visibility: hidden;
    }
    /* Show on hover or keyboard focus only (a clicked button keeps focus, so
       :focus-within left labels stuck), and fade out after a few seconds. */
    .experience-dock-item:hover .experience-tooltip,
    .experience-dock-item:has(:focus-visible) .experience-tooltip {
        animation: experience-tooltip-life 2.6s ease forwards;
    }
    @keyframes experience-tooltip-life {
        0% {
            opacity: 0;
            visibility: visible;
        }
        6%,
        88% {
            opacity: 1;
            visibility: visible;
        }
        100% {
            opacity: 0;
            visibility: hidden;
        }
    }
    /* An open panel stands on the dock, right where the labels appear, so
       none shows underneath it (the lobby's dock does the same). */
    .experience-dock:has([aria-expanded="true"]) .experience-tooltip {
        animation: none;
        opacity: 0;
        visibility: hidden;
    }
    [data-experience-action="voice"] > button {
        position: relative;
    }
    .experience-dock-item > button > [data-mic-status] {
        position: absolute;
        right: 0;
        bottom: 0;
        width: 9px;
        height: 9px;
        border-radius: 50%;
        box-sizing: content-box;
        border: 2px solid ${baseTokens.color.paperInk};
        background: ${lobbyTokens.color.micOn};
        pointer-events: none;
    }
    /* The lobby's count: a live dot and the number, under the button's
       corner. */
    .experience-badge {
        position: absolute;
        right: -5px;
        bottom: -5px;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 3px;
        min-width: 20px;
        height: 16px;
        padding: 0 4px;
        box-sizing: border-box;
        color: #c2c5cc;
        font-size: 9px;
        font-variant-numeric: tabular-nums;
        line-height: 1;
        background: #14161b;
        border: 1px solid #ffffff18;
        border-radius: 6px;
        pointer-events: none;
    }
    .experience-badge-dot {
        width: 3px;
        height: 3px;
        border-radius: 50%;
        background: #2cf8d5;
    }
    .experience-badge-dot[data-offline] {
        background: #ff6161;
    }
    /* The parent lobby puts its party conversation in this same spot. */
    html[data-party-chat-open] & .experience-chat {
        display: none;
    }
    /* Keep the composer on the lobby baseline, even when the parent
       replaces it with party chat. The compact dock sits to its right. */
    @media ${nativeCompactControlsQuery} {
        .experience-chat ~ .experience-dock,
        .experience-chat ~ #game-more-options {
            left: auto;
            right: max(24px, env(safe-area-inset-right));
            transform: none;
        }
    }
    @media (max-width: 680px) {
        > header {
            margin: 0 ${phoneHeaderRight} 0 ${phoneHeaderLeft};
        }
        .experience-place {
            top: 22px;
            left: ${phoneHeaderLeft};
            /* Stop short of the centred logo (about 40px wide). */
            max-width: calc(50% - 52px);
            gap: 8px;
        }
        .experience-title {
            font-size: 12px;
            line-height: 18px;
        }
        /* The count sits right under the title on phones (Rayan,
           2026-12-03: the gap read as too much). */
        .experience-title small,
        .experience-title .presence-status,
        .experience-title .presence-reason {
            margin-top: 0;
            line-height: 14px;
        }
        .experience-dock {
            gap: 6px;
        }
    }
`;
