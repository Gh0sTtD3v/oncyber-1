import { passwordRefusalMessage } from "@components/_3DExhibit-v2/utils/gating";
import { goToExperience } from "@utils/experienceNavigation";
import { requestLobbyPartyTravel } from "@utils/lobbyDestinationBridge";
import React, { useEffect, useRef, useState } from "react";
import { useVrm } from "@components/context/VrmContext";
import { worldDocument } from "@features/worlds/worldDocument";
import {
    AVATAR_KIND,
    AVATAR_PICKER_KIND,
    readAvatarMessage,
} from "@features/avatar-picker/pageAvatar";
import { flushSync } from "react-dom";
import { useRouter } from "next/router";
import dynamic from "next/dynamic";
import styled, { createGlobalStyle } from "styled-components";
import { lobbyTokens } from "@styles/tokens";
import { readVoiceDebug } from "@utils/voiceChat/levels";
import { useMultiplayer } from "@components/_3DExhibit-v2/context/MultiplayerProvider";
import {
    connectionRecovery,
    isEndReason,
    type MultiplayerConnection,
} from "@components/_3DExhibit-v2/context/multiplayerConnection";
import { useWorld } from "@components/_3DExhibit-v2/hooks/useWorld";
import {
    Mode,
    usePanel,
} from "@components/_3DExhibit-v2/ui/ControlPanel/context/PanelProvider";
import type { SpacePanel } from "@components/_3DExhibit-v2/ui/ControlPanel/context/spacePanelMachine";
import { EMOTES } from "@components/_3DExhibit-v2/three/factory/player/instanceavatarvrm/constants";
import { showPrompt } from "@components/Dialogs";
import { useMediaQuery } from "@components/hooks/useMediaQuery";
import {
    nativeCompactControlsQuery,
    nativePhoneControlsQuery,
} from "./experienceChrome";
import EmotePanel from "@features/lobby/EmotePanel";
import {
    mobileDockPanelLayout,
    mobileDockPanelMotion,
    lobbyPanelIconButton,
} from "@features/lobby/lobbyPanelStyles";
import LobbyExplorePanel from "@features/lobby/LobbyExplorePanel";
import type { LobbyDestination } from "@features/lobby/sceneTypes";
import NativeVisitorPanel, {
    nativePanelTitles,
    nativeUtilitySurface,
} from "./NativeVisitorPanel";
import {
    offersAiSidebar,
    setWorldScripts,
    useWorldScripts,
    WORLD_SCRIPTS_ENABLED,
} from "@features/world-scripts/store";
import ExperienceShell, {
    ExperienceIcon,
    ExperiencePanel,
    ExperienceShellAction,
    ExperienceShellProps,
} from "./ExperienceShell";

/**
 * Why the visitor is offline, for each way a connection can end. The action
 * that goes with it comes from `connectionRecovery`.
 */
const OFFLINE_REASON: Partial<Record<MultiplayerConnection, string>> = {
    failed: "Couldn’t connect.",
    lost: "Connection lost.",
    removed: "The owner removed you from this world.",
    "password-changed": "The password changed. Enter the new one.",
    inactive: "You were away for a while.",
};

// How long a notice above the dock stays when nothing else clears it.
const NOTICE_MS = 8000;

// The lobby's avatar picker and People panel, each loaded the first time a
// visitor opens it.
const SpaceAvatarPicker = dynamic(() => import("./SpaceAvatarPicker"), {
    ssr: false,
});
const SpacePeoplePanel = dynamic(() => import("./SpacePeoplePanel"), {
    ssr: false,
});

// The voice level readout, for tuning who counts as speaking. Loaded only
// for a visit whose URL has `?voiceDebug`; every other visit never fetches it.
const VoiceLevelDebug = dynamic(
    () => import("@utils/voiceChat/VoiceLevelDebug"),
    { ssr: false }
);

/** Adapt native gallery controls without replacing its engine, panels or admission. */
export default function NativeExperienceChrome({
    exhibit,
    children,
    mobile = false,
    onEmote,
}: {
    exhibit: { id?: string; info?: { headline?: string } };
    children?: React.ReactNode;
    mobile?: boolean;
    onEmote?: (index: number, name: string) => Promise<void> | void;
}) {
    const router = useRouter();
    const compactControls = useMediaQuery(nativeCompactControlsQuery);
    const phoneControls = useMediaQuery(nativePhoneControlsQuery);
    const world = useWorld();
    const { voice, room, chat, onConnect, connection, rejoin, enterPassword } =
        useMultiplayer();
    const {
        currentTab,
        setCurrentTab,
        spacePanel,
        dispatchSpacePanel,
        selectedMode,
        settings,
        handleSettings,
        addTogglerRef,
        setActiveProfileTab,
    } = usePanel();
    // One value says which panel is open, so opening one closes the others.
    const worldScripts = useWorldScripts();
    const emotesOpen = spacePanel === "emotes";
    // Over-world layers (a world script's HUD) step aside while a panel is
    // open: they sit above this interface and would show through its glass.
    useEffect(() => {
        const root = document.documentElement;
        root.toggleAttribute("data-space-panel", !!spacePanel);
        return () => root.removeAttribute("data-space-panel");
    }, [spacePanel]);
    const moreOpen = spacePanel === "more";
    const searchOpen = spacePanel === "search";
    const avatarsOpen = spacePanel === "avatars";
    const peopleOpen = spacePanel === "people";
    const setDockPanel =
        (panel: "avatars" | "emotes" | "people" | "more" | "search") =>
        (open: boolean) =>
            dispatchSpacePanel(
                open ? { type: "open", panel } : { type: "close", panel }
            );
    const setEmotesOpen = setDockPanel("emotes");
    const setMoreOpen = setDockPanel("more");
    const setSearchOpen = setDockPanel("search");
    const setAvatarsOpen = setDockPanel("avatars");
    const setPeopleOpen = setDockPanel("people");
    // Stays mounted after the first open so the query and results survive.
    const [searchMounted, setSearchMounted] = useState(false);
    const searchButton = useRef<HTMLButtonElement>(null);
    const searchPanel = useRef<HTMLDivElement>(null);
    const restoreSearchFocus = useRef(false);
    const emoteButton = useRef<HTMLButtonElement>(null);
    const avatarButton = useRef<HTMLButtonElement>(null);
    const peopleButton = useRef<HTMLButtonElement>(null);
    const moreButton = useRef<HTMLButtonElement>(null);
    const phoneChatOpen = phoneControls && chat.isMobileChatOpen;
    const chatButton = useRef<HTMLButtonElement>(null);
    const emoteReturnFocus = compactControls ? moreButton : emoteButton;
    const emotePanel = useRef<HTMLElement>(null);
    const restoreEmoteFocus = useRef(false);
    const morePanel = useRef<HTMLDivElement>(null);
    const closeEmotes = () => {
        restoreEmoteFocus.current = true;
        setEmotesOpen(false);
    };
    useEffect(() => {
        if (!emotesOpen && restoreEmoteFocus.current) {
            restoreEmoteFocus.current = false;
            emoteReturnFocus.current?.focus();
        }
    }, [emotesOpen, emoteReturnFocus]);
    const closePhoneChat = () => {
        if (!phoneControls) return;
        chat.setIsMobileChatOpen(false);
        chat.setIsTyping(false);
    };
    useEffect(() => {
        if (!phoneChatOpen) return;
        dispatchSpacePanel({ type: "close" });
    }, [phoneChatOpen]);
    // The AI sidebar takes the side a panel would: opened here, from the
    // studio, or by the page around a framed world.
    useEffect(() => {
        if (!worldScripts.panelOpen) return;
        closePhoneChat();
        dispatchSpacePanel({ type: "close" });
    }, [worldScripts.panelOpen]);
    const openSearch = () => {
        closePhoneChat();
        document.exitPointerLock?.();
        setSearchMounted(true);
        dispatchSpacePanel({ type: "open", panel: "search" });
    };
    const closeSearch = () => {
        // The dock is hidden while search is open; focus it once it returns.
        restoreSearchFocus.current = true;
        setSearchOpen(false);
    };
    useEffect(() => {
        if (!searchOpen && restoreSearchFocus.current) {
            restoreSearchFocus.current = false;
            searchButton.current?.focus();
        }
    }, [searchOpen]);
    const selectDestination = (destination: LobbyDestination) => {
        setSearchOpen(false);
        // In a party, the lobby takes the trip and asks the party along.
        if (requestLobbyPartyTravel(destination)) return;
        goToExperience(destination.href, (href) => router.push(href));
    };
    useEffect(() => {
        if (!searchOpen) return;
        const dismiss = (event: PointerEvent) => {
            const target = event.target as Node;
            if (
                [searchPanel, searchButton].some((ref) =>
                    ref.current?.contains(target)
                )
            )
                return;
            setSearchOpen(false);
        };
        document.addEventListener("pointerdown", dismiss);
        return () => document.removeEventListener("pointerdown", dismiss);
    }, [searchOpen]);
    useEffect(() => {
        if (!peopleOpen) return;
        const dismiss = (event: PointerEvent) => {
            const target = event.target as Element | null;
            if (
                target?.closest?.("#lobby-people") ||
                peopleButton.current?.contains(target) ||
                moreButton.current?.contains(target)
            )
                return;
            setPeopleOpen(false);
        };
        document.addEventListener("pointerdown", dismiss);
        return () => document.removeEventListener("pointerdown", dismiss);
    }, [peopleOpen]);
    // Why the last voice or sharing request could not be sent, said above
    // the dock (docs/feedback.md). It goes on the next dock action, when a
    // moderator arrives, or after a while.
    const [notice, setNotice] = useState("");
    const hasModerator = chat.admins?.length > 0;
    useEffect(() => {
        if (hasModerator) setNotice("");
    }, [hasModerator]);
    useEffect(() => {
        if (!notice) return;
        const timer = setTimeout(() => setNotice(""), NOTICE_MS);
        return () => clearTimeout(timer);
    }, [notice]);
    // Read after the first render, so the server and the browser agree.
    const [voiceDebug, setVoiceDebug] = useState(false);
    useEffect(() => {
        setVoiceDebug(readVoiceDebug(window.location.search) != null);
    }, []);
    const multiplayer = selectedMode === Mode.MULTIPLAYER;
    // The prompt stays open across renders: it calls the latest one.
    const submitPassword = useRef(enterPassword);
    submitPassword.current = enterPassword;
    const askPassword = () => {
        document.exitPointerLock?.();
        void showPrompt({
            type: "password",
            message: OFFLINE_REASON["password-changed"],
            onSubmit: async (value) => {
                const refused = await submitPassword.current(value);
                if (refused)
                    throw new Error(
                        refused === "password-error" ||
                        refused === "too-many-attempts-error"
                            ? passwordRefusalMessage(refused)
                            : "Couldn’t check the password. Try again."
                    );
            },
        });
    };
    const recovery = connectionRecovery(connection);
    const offline = OFFLINE_REASON[connection];
    // Solo has no connection, and "idle" has not tried one: say nothing
    // there rather than a false "offline". An ending the visitor did not
    // choose is explained in any mode: being away leaves the panel in solo.
    const presence: ExperienceShellProps["connection"] =
        !multiplayer && !isEndReason(connection)
            ? undefined
            : connection === "connected"
            ? { state: "connected", count: Math.max(1, room.numOfUsers || 0) }
            : connection === "connecting"
            ? { state: "connecting" }
            : offline
            ? {
                  state: "offline",
                  reason: offline,
                  action:
                      recovery === "password"
                          ? { label: "Enter password", onClick: askPassword }
                          : recovery === "rejoin"
                          ? {
                                label:
                                    connection === "failed"
                                        ? "Try again"
                                        : "Rejoin",
                                onClick: () => void rejoin(),
                            }
                          : undefined,
              }
            : undefined;
    const micOn =
        voice?.voiceState?.type === "enabled" &&
        !voice.voiceState.state.isMuted;
    // The avatar the visitor chose in the page's picker: worn here.
    const { wearVrm, activeVrm } = useVrm();
    useEffect(
        () =>
            worldDocument()?.listen((kind, data) => {
                if (kind !== AVATAR_KIND) return;
                const avatar = readAvatarMessage(data, window.location.origin);
                if (avatar) wearVrm(avatar);
            }),
        []
    );
    const toggleTab = (panel: Exclude<SpacePanel, "">) => {
        closePhoneChat();
        document.exitPointerLock?.();
        // In the site's frame the avatar picker is the page's: it holds
        // the account whose avatars are listed and where the choice is
        // saved. The page tells this space what was chosen (below).
        const framed = panel === "avatars" ? worldDocument() : null;
        if (framed)
            return framed.send(AVATAR_PICKER_KIND, {
                // What this space has on now, so the picker opens on it.
                avatarId: activeVrm?.id,
            });
        dispatchSpacePanel({ type: "toggle", panel });
    };
    useEffect(() => {
        if (!emotesOpen && !moreOpen) return;
        const close = (event: KeyboardEvent) => {
            if (
                event.key !== "Escape" ||
                event.isComposing ||
                event.defaultPrevented
            )
                return;
            event.preventDefault();
            if (emotesOpen) closeEmotes();
            else {
                setMoreOpen(false);
                moreButton.current?.focus();
            }
        };
        const dismiss = (event: PointerEvent) => {
            const target = event.target as Node;
            if (
                [morePanel, emotePanel, moreButton, emoteButton].some((ref) =>
                    ref.current?.contains(target)
                )
            )
                return;
            dispatchSpacePanel({
                type: "close",
                panel: emotesOpen ? "emotes" : "more",
            });
        };
        window.addEventListener("keydown", close);
        document.addEventListener("pointerdown", dismiss);
        return () => {
            window.removeEventListener("keydown", close);
            document.removeEventListener("pointerdown", dismiss);
        };
    }, [emotesOpen, moreOpen]);
    const actions: ExperienceShellAction[] = [
        {
            id: "voice",
            label: !multiplayer
                ? "Voice is available in Multiplayer mode"
                : voice?.voiceState?.type === "pending"
                ? "Request sent · Cancel"
                : voice?.voiceState?.type === "disabled"
                ? "Request to speak"
                : micOn
                ? "Mute microphone"
                : "Enable microphone",
            icon: multiplayer && micOn ? "mic" : "mic-off",
            active: multiplayer && micOn,
            // Cmd or Ctrl with M; M on its own is the world's.
            shortcut: "KeyM",
            disabled: !multiplayer || !voice || voice.loading,
            onClick: () => {
                if (!multiplayer || !voice) return;
                if (voice.voiceState.type === "disabled") {
                    if (!chat.admins.length) {
                        setNotice(
                            "No moderator is available to allow voice right now."
                        );
                        return;
                    }
                    void voice.requestVoicePermission("mic");
                } else if (voice.voiceState.type === "pending")
                    void voice.cancelVoicePermissionRequest();
                else if (voice.voiceState.type === "enabled")
                    void voice.toggleMuted();
            },
        },
        ...(phoneControls && multiplayer
            ? [
                  {
                      id: "chat",
                      label: phoneChatOpen ? "Close chat" : "Open chat",
                      icon: phoneChatOpen ? "x" : "message-circle",
                      expanded: !!phoneChatOpen,
                      controls: "native-room-chat",
                      disabled: chat.active === false,
                      buttonRef: chatButton,
                      onClick: () => {
                          document.exitPointerLock?.();
                          // Commit before focusing so iOS opens its keyboard in this tap.
                          flushSync(() => {
                              dispatchSpacePanel({ type: "close" });
                              chat.setIsChatDisplayed(true);
                              chat.setIsMobileChatOpen(!phoneChatOpen);
                              if (phoneChatOpen) chat.setIsTyping(false);
                          });
                          if (!phoneChatOpen)
                              document
                                  .querySelector<HTMLInputElement>(
                                      ".chat-container input"
                                  )
                                  ?.focus();
                      },
                  },
              ]
            : []),
        {
            id: "avatar",
            label: phoneControls && avatarsOpen ? "Close avatars" : "Avatars",
            icon: phoneControls && avatarsOpen ? "x" : "user",
            active: avatarsOpen,
            expanded: avatarsOpen,
            buttonRef: avatarButton,
            onClick: () => toggleTab("avatars"),
        },
        {
            id: "emotes",
            label: phoneControls && emotesOpen ? "Close animations" : "Emotes",
            icon: phoneControls && emotesOpen ? "x" : "smile",
            active: emotesOpen,
            expanded: emotesOpen,
            controls: "native-emotes",
            buttonRef: emoteButton,
            onClick: () => {
                closePhoneChat();
                document.exitPointerLock?.();
                dispatchSpacePanel({ type: "toggle", panel: "emotes" });
            },
        },
        ...(multiplayer
            ? [
                  {
                      id: "people",
                      label: "Users list",
                      icon: "users",
                      active: peopleOpen,
                      expanded: peopleOpen,
                      controls: "lobby-people",
                      buttonRef: peopleButton,
                      // Agrees with the line under the title: a count only
                      // while connected, a dash as in the lobby otherwise.
                      badge: !presence
                          ? room.numOfUsers
                          : presence.state === "connected"
                          ? presence.count
                          : "—",
                      onClick: () => toggleTab("people"),
                  },
              ]
            : []),
        {
            id: "search",
            label: "Search worlds",
            icon: "search",
            active: searchOpen,
            expanded: searchOpen,
            controls: "lobby-explore",
            buttonRef: searchButton,
            onClick: () => (searchOpen ? closeSearch() : openSearch()),
        },
        // The owner's and editors' AI sidebar (docs/world-scripts.md).
        ...(WORLD_SCRIPTS_ENABLED && offersAiSidebar(worldScripts)
            ? [
                  {
                      id: "ai",
                      label: worldScripts.panelOpen
                          ? "Close AI"
                          : "Build with AI",
                      icon: "multi-star",
                      active: worldScripts.panelOpen,
                      expanded: worldScripts.panelOpen,
                      onClick: () => {
                          document.exitPointerLock?.();
                          setWorldScripts({
                              panelOpen: !worldScripts.panelOpen,
                          });
                      },
                  },
              ]
            : []),
        {
            id: "more",
            label: phoneControls && moreOpen ? "Close More" : "More",
            icon: phoneControls && moreOpen ? "x" : "dashboard",
            active: moreOpen,
            expanded: moreOpen,
            controls: "native-more-options",
            buttonRef: moreButton,
            onClick: () => {
                closePhoneChat();
                document.exitPointerLock?.();
                dispatchSpacePanel({ type: "toggle", panel: "more" });
            },
        },
    ];
    const secondaryActions = actions.filter(
        (action) =>
            (compactControls && ["avatar", "emotes"].includes(action.id)) ||
            (phoneControls && action.id === "people")
    );
    const dockActions = actions
        .filter((action) => !secondaryActions.includes(action))
        .map((action) => ({
            ...action,
            concealed: phoneChatOpen && !["voice", "chat"].includes(action.id),
        }));
    return (
        <NativeChromeFrame
            data-machine="space-panel"
            data-state={spacePanel || "none"}
            data-compact-controls={compactControls || undefined}
            data-phone-chat-open={phoneChatOpen || undefined}
            data-emotes-open={emotesOpen || undefined}
            data-search-open={searchOpen || undefined}
            data-avatars-open={avatarsOpen || undefined}
        >
            <ExperienceShell
                title={exhibit.info?.headline || "Untitled world"}
                spaceId={exhibit.id}
                onTitleClick={() => {
                    closePhoneChat();
                    dispatchSpacePanel({ type: "close" });
                }}
                onExit={() => void router.push("/")}
                connection={presence}
                connectionState={connection}
                onConnected={onConnect}
                lookHint
                notice={notice ? { message: notice } : undefined}
                actions={dockActions.map((action) => ({
                    ...action,
                    // Any other step replaces the old message.
                    onClick: () => {
                        setNotice("");
                        action.onClick();
                    },
                    buttonRef:
                        action.buttonRef ||
                        ((element) =>
                            addTogglerRef(`visitor-${action.id}`, element)),
                }))}
            >
                {children &&
                    [
                        "explore",
                        "audioSharing",
                        "select-media-placeholder",
                        "feedback",
                        "report",
                        "dashboard",
                        "settings",
                        "users",
                        "voiceRequests",
                    ].includes(currentTab) && (
                        <NativeVisitorPanel
                            key={currentTab}
                            className="visitor-native-panel"
                            title={
                                nativePanelTitles[currentTab] || "Space options"
                            }
                            returnFocusRef={moreButton}
                            // A report or feedback being written is not
                            // thrown away by a stray click on the world.
                            closeOnClickAway={
                                !["feedback", "report"].includes(currentTab)
                            }
                            onClose={() => setCurrentTab("")}
                            onBack={() => {
                                setCurrentTab("");
                                setMoreOpen(true);
                            }}
                        >
                            {children}
                        </NativeVisitorPanel>
                    )}
                {/* Someone picked in the space: the person sidebar. */}
                {currentTab === "profile-explore" && children}
                {emotesOpen && (
                    <EmotePanelPosition>
                        <EmotePanel
                            id="native-emotes"
                            mobile={phoneControls}
                            items={EMOTES}
                            panelRef={emotePanel}
                            returnFocusRef={emoteReturnFocus}
                            onClose={closeEmotes}
                            onStop={() => {
                                world.current?.playEmote(-1);
                                closeEmotes();
                            }}
                            onSelect={async (index, name) => {
                                if (onEmote) await onEmote(index, name);
                                else {
                                    if (settings.camera !== "third_person")
                                        await handleSettings(
                                            "camera",
                                            "third_person"
                                        );
                                    world.current?.playEmote(index);
                                }
                                closeEmotes();
                            }}
                        />
                    </EmotePanelPosition>
                )}
                {avatarsOpen && (
                    <SpaceAvatarPicker
                        onClose={() => {
                            setAvatarsOpen(false);
                            requestAnimationFrame(() =>
                                (compactControls
                                    ? moreButton
                                    : avatarButton
                                ).current?.focus()
                            );
                        }}
                    />
                )}
                {peopleOpen && (
                    <SpacePeoplePanel
                        status={connection}
                        returnFocusRef={
                            phoneControls ? moreButton : peopleButton
                        }
                        onClose={() => setPeopleOpen(false)}
                    />
                )}
                {voiceDebug && (
                    <VoiceLevelDebug voiceService={voice?.voiceService} />
                )}
                {(searchOpen || avatarsOpen) && <HideSearchObstructions />}
                {searchMounted && (
                    <SearchPanelPosition
                        ref={searchPanel}
                        data-active={searchOpen || undefined}
                    >
                        <LobbyExplorePanel
                            active={searchOpen}
                            context="space"
                            cards={[]}
                            onClose={closeSearch}
                            onSelect={selectDestination}
                        />
                    </SearchPanelPosition>
                )}
                {moreOpen && (
                    <MorePanel
                        id="native-more-options"
                        aria-label="More options"
                        ref={morePanel}
                        onWheel={(event) => event.stopPropagation()}
                        onTouchMove={(event) => event.stopPropagation()}
                        onPointerDown={(event) => event.stopPropagation()}
                        onMouseDown={(event) => event.stopPropagation()}
                    >
                        <div className="experience-panel-heading">
                            <h2>More</h2>
                            <button
                                aria-label="Close options"
                                onClick={() => {
                                    setMoreOpen(false);
                                    moreButton.current?.focus();
                                }}
                            >
                                <ExperienceIcon name="x" size={16} />
                            </button>
                        </div>
                        <div className="more-panel-body">
                            {secondaryActions.length > 0 && (
                                <div className="more-actions">
                                    {secondaryActions.map((action) => (
                                        <MoreAction
                                            key={action.id}
                                            icon={action.icon}
                                            label={action.label}
                                            onClick={action.onClick}
                                        />
                                    ))}
                                </div>
                            )}
                            <div className="more-actions">
                                <MoreAction
                                    icon="user"
                                    label="Avatar settings"
                                    onClick={() => {
                                        setActiveProfileTab("profile");
                                        toggleTab("profile");
                                    }}
                                />
                                <MoreAction
                                    icon="settings"
                                    label="Settings"
                                    onClick={() => toggleTab("settings")}
                                />
                                {!mobile && (
                                    <MoreAction
                                        icon="sliders"
                                        label="Space controls"
                                        onClick={() => toggleTab("dashboard")}
                                    />
                                )}
                                <MoreAction
                                    icon="camera"
                                    label="Take a photo"
                                    onClick={() => {
                                        setMoreOpen(false);
                                        world.current?.takeScreenshot({
                                            color: null,
                                            download: true,
                                        });
                                    }}
                                />
                            </div>
                            {multiplayer && (
                                <div className="more-actions">
                                    {!phoneControls && (
                                        <MoreAction
                                            icon="message-circle"
                                            label={
                                                chat.isChatDisplayed
                                                    ? "Hide chat"
                                                    : "Show chat"
                                            }
                                            onClick={() => {
                                                chat.setIsChatDisplayed(
                                                    !chat.isChatDisplayed
                                                );
                                                setMoreOpen(false);
                                            }}
                                        />
                                    )}
                                    {!mobile &&
                                        typeof navigator !== "undefined" &&
                                        typeof navigator.mediaDevices
                                            ?.getDisplayMedia ===
                                            "function" && (
                                            <MoreAction
                                                icon="share-2"
                                                label={
                                                    voice.voiceState.type ===
                                                        "enabled" &&
                                                    voice.voiceState.state
                                                        .isPlaying
                                                        ? "Stop sharing"
                                                        : "Share screen or audio"
                                                }
                                                disabled={
                                                    voice.loading ||
                                                    voice.voiceState.type ===
                                                        "pending"
                                                }
                                                onClick={() => {
                                                    if (
                                                        voice.voiceState
                                                            .type === "disabled"
                                                    ) {
                                                        if (
                                                            !chat.admins.length
                                                        ) {
                                                            // Said above the
                                                            // dock, where More
                                                            // was opened.
                                                            setMoreOpen(false);
                                                            setNotice(
                                                                "No moderator is available to allow sharing right now."
                                                            );
                                                            return;
                                                        }
                                                        void voice.requestVoicePermission(
                                                            "broadcast"
                                                        );
                                                        setMoreOpen(false);
                                                    } else if (
                                                        voice.voiceState
                                                            .type === "enabled"
                                                    ) {
                                                        if (
                                                            voice.voiceState
                                                                .state.isPlaying
                                                        ) {
                                                            void voice.togglePlaying(
                                                                false
                                                            );
                                                            setMoreOpen(false);
                                                        } else
                                                            toggleTab(
                                                                "audioSharing"
                                                            );
                                                    }
                                                }}
                                            />
                                        )}
                                    {!mobile &&
                                        voice.voiceState.type === "enabled" &&
                                        voice.voiceState.state.videoStreamState
                                            ?.hasVideo && (
                                            <MoreAction
                                                icon="sliders"
                                                label="Choose screen display"
                                                onClick={() =>
                                                    toggleTab(
                                                        "select-media-placeholder"
                                                    )
                                                }
                                            />
                                        )}
                                </div>
                            )}
                            {/* Everything only the space's admins can do
                                lives here, so the Back of each panel it
                                opens returns to where it was opened. */}
                            {multiplayer && room.isMod && (
                                <div
                                    className="more-actions"
                                    role="group"
                                    aria-labelledby="native-more-admin"
                                >
                                    <h3 id="native-more-admin">
                                        Admin controls
                                    </h3>
                                    <MoreAction
                                        icon="users"
                                        label="Moderate people"
                                        onClick={() => toggleTab("users")}
                                    />
                                    <MoreAction
                                        icon="mic"
                                        label="Requests to speak"
                                        onClick={() =>
                                            toggleTab("voiceRequests")
                                        }
                                    />
                                </div>
                            )}
                            <div className="more-actions">
                                <MoreAction
                                    icon="info"
                                    label="Send feedback"
                                    onClick={() => toggleTab("feedback")}
                                />
                            </div>
                        </div>
                    </MorePanel>
                )}
            </ExperienceShell>
        </NativeChromeFrame>
    );
}

const NativeChromeFrame = styled.div`
    display: contents;
    &[data-compact-controls] .experience-dock,
    &[data-compact-controls] #native-more-options,
    &[data-compact-controls] [data-native-utility-panel] {
        left: auto;
        right: max(24px, env(safe-area-inset-right));
        transform: none;
    }
    @media (max-width: 680px) {
        .experience-dock {
            left: 50%;
            right: auto;
            width: max-content;
            max-width: calc(100vw - 32px);
            transform: translateX(-50%);
            display: flex;
            justify-content: center;
            gap: 8px;
            pointer-events: none;
            transition: left 240ms cubic-bezier(0.2, 0.8, 0.2, 1),
                transform 240ms cubic-bezier(0.2, 0.8, 0.2, 1);
        }
        .experience-dock-item {
            flex: 0 0 38px;
            pointer-events: auto;
            transition: opacity 160ms ease, transform 200ms ease, visibility 0s;
        }
        .experience-dock-item[aria-hidden="true"] {
            opacity: 0;
            visibility: hidden;
            pointer-events: none;
            transform: translateX(12px) scale(0.94);
            transition: opacity 120ms ease, transform 200ms ease,
                visibility 0s 120ms;
        }
        .experience-dock-item > button {
            width: 38px;
            height: 38px;
        }
        &[data-phone-chat-open] .experience-dock {
            left: max(16px, env(safe-area-inset-left));
            transform: none;
            justify-content: flex-start;
        }
        .experience-badge {
            right: 2px;
            bottom: -6px;
        }
        .experience-tooltip {
            display: none;
        }
        &[data-compact-controls] #native-more-options,
        &[data-compact-controls] [data-native-utility-panel] {
            left: 50%;
            right: auto;
            transform: translateX(-50%);
        }
    }
    @media (max-width: 360px) {
        .experience-dock {
            gap: 4px;
        }
        &[data-phone-chat-open] .experience-dock {
            gap: 8px;
        }
    }
    @media (prefers-reduced-motion: reduce) {
        .experience-dock,
        .experience-dock-item,
        .experience-dock-item[aria-hidden="true"] {
            transition: none;
        }
    }
    @media (min-width: 681px) {
        &[data-emotes-open] .experience-dock {
            visibility: hidden;
            pointer-events: none;
        }
    }
    /* A utility panel (settings, people in this space, ...) stands on the
       dock too, though no dock button is marked as open for it. */
    &:has([data-native-utility-panel]) .experience-tooltip {
        animation: none;
        opacity: 0;
        visibility: hidden;
    }
    /* The avatar picker owns the bottom of the screen, as in the lobby. */
    &[data-avatars-open] .experience-dock,
    &[data-avatars-open] .experience-notice {
        visibility: hidden;
        pointer-events: none;
    }
    &[data-search-open] .experience-dock {
        visibility: hidden;
        pointer-events: none;
    }
`;

const SearchPanelPosition = styled.div`
    position: absolute;
    left: 0;
    right: 0;
    bottom: max(20px, calc(env(safe-area-inset-bottom) + 8px));
    pointer-events: none;
    &:not([data-active]) {
        visibility: hidden;
        transition: visibility 0s 240ms;
    }
`;

// Search and the avatar picker own the bottom of the viewport; unmounting
// restores normal controls.
const HideSearchObstructions = createGlobalStyle`
    .chat-container,
    [data-world-tips],
    .mobile-joystick,
    .jump-btn {
        visibility: hidden;
        pointer-events: none;
    }
`;

const EmotePanelPosition = styled.div`
    position: absolute;
    left: 0;
    right: 0;
    bottom: max(20px, calc(env(safe-area-inset-bottom) + 8px));
    @media ${nativeCompactControlsQuery} {
        bottom: max(80px, calc(env(safe-area-inset-bottom) + 68px));
    }
    @media (max-width: 680px) {
        bottom: max(82px, calc(env(safe-area-inset-bottom) + 70px));
    }
`;

function MoreAction({
    icon,
    label,
    onClick,
    disabled = false,
}: {
    icon: string;
    label: string;
    onClick(): void;
    disabled?: boolean;
}) {
    return (
        <button
            type="button"
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
        >
            <ExperienceIcon name={icon} size={20} />
            <span>{label}</span>
        </button>
    );
}

const MorePanel = styled(ExperiencePanel)`
    ${nativeUtilitySurface}
    position: absolute;
    width: 296px;
    padding: 12px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    .more-panel-body {
        min-height: 0;
        overflow-y: auto;
        overscroll-behavior: contain;
        scrollbar-width: thin;
    }
    .experience-panel-heading > button {
        ${lobbyPanelIconButton}
    }
    @media (max-width: 680px) {
        ${mobileDockPanelLayout}
        ${mobileDockPanelMotion}
        .experience-panel-heading {
            min-height: 44px;
        }
        .experience-panel-heading > button {
            width: 40px;
            height: 40px;
        }
        .more-actions > button {
            min-height: 44px;
        }
    }
    .experience-panel-heading {
        flex-shrink: 0;
        margin: 0 0 6px;
        padding-left: 10px;
    }
    .experience-panel-heading h2 {
        font-size: 14px;
        color: #a8a9ae;
    }
    .more-actions {
        display: grid;
        gap: 2px;
    }
    .more-actions > h3 {
        margin: 6px 0 4px;
        padding-left: 10px;
        font-size: 11px;
        font-weight: 500;
        color: ${lobbyTokens.color.meta};
    }
    .more-actions + .more-actions {
        margin-top: 6px;
        padding-top: 6px;
        border-top: 1px solid #ffffff0e;
    }
    .more-actions > button {
        display: flex;
        align-items: center;
        gap: 12px;
        width: 100%;
        min-height: 42px;
        padding: 10px;
        border: 0;
        border-radius: 12px;
        background: transparent;
        color: #e8e9ec;
        font: inherit;
        font-size: 13px;
        text-align: left;
        cursor: pointer;
        transition: background 140ms ease;
        &:hover:not(:disabled),
        &:focus-visible {
            background: #ffffff0b;
        }
        &:focus-visible {
            outline: 1px solid #ffffff38;
            outline-offset: -1px;
        }
        &:disabled {
            opacity: 0.4;
            cursor: default;
        }
    }
    .more-actions img.experience-icon {
        opacity: 0.8;
    }
    @media (prefers-reduced-motion: reduce) {
        .more-actions > button {
            transition: none;
        }
    }
`;
