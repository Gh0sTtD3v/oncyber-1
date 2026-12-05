import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import styled from "styled-components";
import LobbyExplorePanel from "@features/lobby/LobbyExplorePanel";
import type { LobbyDestination } from "@features/lobby/sceneTypes";
import { ExperienceIcon } from "@features/content-host/ExperienceShell";
import type { ExperienceShellAction } from "@features/content-host/ExperienceShell";
import {
    DockMoreAction,
    DockMorePanel,
} from "@features/content-host/DockMorePanel";
import { goToExperience } from "@utils/experienceNavigation";
import { requestLobbyPartyTravel } from "@utils/lobbyDestinationBridge";
import { holdGamePause } from "../contract/gamePause";

export type GameDockPanel = "search" | "more" | null;

/**
 * Search worlds and More on a game's dock, as a space has them
 * (NativeExperienceChrome): the same search panel, and a More menu with
 * what fits a game. Either one holds the game's pause while it is open.
 */
export function useGameDockPanels({
    chat,
    onClosed,
}: {
    /** Show or hide the chat from More; left out where there is none. */
    chat?: { shown: boolean; setShown(shown: boolean): void };
    /** Gives the game its focus back after a panel closes. */
    onClosed?(): void;
}) {
    const router = useRouter();
    const [panel, setPanel] = useState<GameDockPanel>(null);
    // Search stays mounted after the first open so the query survives.
    const [searchMounted, setSearchMounted] = useState(false);
    const [copied, setCopied] = useState(false);
    const searchButton = useRef<HTMLButtonElement>(null);
    const moreButton = useRef<HTMLButtonElement>(null);
    const searchPanel = useRef<HTMLDivElement>(null);
    const morePanel = useRef<HTMLElement>(null);
    const [fullscreen, setFullscreen] = useState(false);
    const canFullscreen =
        typeof document !== "undefined" &&
        typeof document.documentElement?.requestFullscreen === "function";

    useEffect(() => (panel ? holdGamePause() : undefined), [panel]);
    useEffect(() => {
        const sync = () => setFullscreen(!!document.fullscreenElement);
        document.addEventListener("fullscreenchange", sync);
        return () => document.removeEventListener("fullscreenchange", sync);
    }, []);
    // A press anywhere else closes the open panel, as in a space.
    useEffect(() => {
        if (!panel) return;
        const own = panel === "search" ? searchPanel : morePanel;
        const button = panel === "search" ? searchButton : moreButton;
        const dismiss = (event: PointerEvent) => {
            const target = event.target as Node;
            if ([own, button].some((ref) => ref.current?.contains(target)))
                return;
            setPanel(null);
        };
        document.addEventListener("pointerdown", dismiss);
        return () => document.removeEventListener("pointerdown", dismiss);
    }, [panel]);
    useEffect(() => {
        if (panel !== "more") return;
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            event.stopPropagation();
            close("more");
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [panel]);

    const close = (which: Exclude<GameDockPanel, null>) => {
        setPanel((open) => (open === which ? null : open));
        (which === "search" ? searchButton : moreButton).current?.focus();
        onClosed?.();
    };
    const toggle = (which: Exclude<GameDockPanel, null>) => {
        document.exitPointerLock?.();
        if (which === "search") setSearchMounted(true);
        if (panel === which) close(which);
        else setPanel(which);
    };
    const selectDestination = (destination: LobbyDestination) => {
        setPanel(null);
        // In a party, the lobby takes the trip and asks the party along.
        if (requestLobbyPartyTravel(destination)) return;
        goToExperience(destination.href, (href) => router.push(href));
    };

    const actions: ExperienceShellAction[] = [
        {
            id: "search",
            label: "Search worlds",
            icon: "search",
            active: panel === "search",
            expanded: panel === "search",
            controls: "lobby-explore",
            buttonRef: searchButton,
            onClick: () => toggle("search"),
        },
        {
            id: "more",
            label: panel === "more" ? "Close More" : "More",
            icon: panel === "more" ? "x" : "dashboard",
            active: panel === "more",
            expanded: panel === "more",
            controls: "game-more-options",
            buttonRef: moreButton,
            onClick: () => toggle("more"),
        },
    ];

    const node = (
        <>
            {searchMounted && (
                <SearchPosition
                    ref={searchPanel}
                    data-active={panel === "search" || undefined}
                >
                    <LobbyExplorePanel
                        active={panel === "search"}
                        context="space"
                        cards={[]}
                        onClose={() => close("search")}
                        onSelect={selectDestination}
                    />
                </SearchPosition>
            )}
            {panel === "more" && (
                <GameMorePanel
                    id="game-more-options"
                    aria-label="More options"
                    ref={morePanel}
                    onWheel={(event) => event.stopPropagation()}
                    onTouchMove={(event) => event.stopPropagation()}
                >
                    <div className="experience-panel-heading">
                        <h2>More</h2>
                        <button
                            aria-label="Close options"
                            onClick={() => close("more")}
                        >
                            <ExperienceIcon name="x" size={16} />
                        </button>
                    </div>
                    <div className="more-panel-body">
                        <div className="more-actions">
                            {canFullscreen && (
                                <DockMoreAction
                                    icon={fullscreen ? "minimize" : "maximize"}
                                    label={
                                        fullscreen
                                            ? "Exit full screen"
                                            : "Full screen"
                                    }
                                    onClick={() => {
                                        setPanel(null);
                                        if (document.fullscreenElement)
                                            void document.exitFullscreen?.();
                                        else
                                            void document.documentElement
                                                .requestFullscreen()
                                                .catch(() => undefined);
                                        onClosed?.();
                                    }}
                                />
                            )}
                            <DockMoreAction
                                icon="link"
                                label={copied ? "Link copied" : "Copy link"}
                                onClick={() => {
                                    void navigator.clipboard
                                        ?.writeText(window.location.href)
                                        .then(() => {
                                            setCopied(true);
                                            setTimeout(
                                                () => setCopied(false),
                                                1600
                                            );
                                        })
                                        .catch(() => undefined);
                                }}
                            />
                        </div>
                        {chat && (
                            <div className="more-actions">
                                <DockMoreAction
                                    icon="message-circle"
                                    label={
                                        chat.shown ? "Hide chat" : "Show chat"
                                    }
                                    onClick={() => {
                                        chat.setShown(!chat.shown);
                                        close("more");
                                    }}
                                />
                            </div>
                        )}
                    </div>
                </GameMorePanel>
            )}
        </>
    );

    return { panel, actions, node };
}

const SearchPosition = styled.div`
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

const GameMorePanel = styled(DockMorePanel)`
    z-index: 7;
    pointer-events: auto;
`;
