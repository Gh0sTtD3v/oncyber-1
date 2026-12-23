import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import styled from "styled-components";
import LobbyExplorePanel from "@features/lobby/LobbyExplorePanel";
import LobbyPeoplePanel, {
    type VoiceHearing,
} from "@features/lobby/LobbyPeoplePanel";
import {
    TRAVEL_ALL_LEAD_MS,
    travelDestinationOf,
    type TravelDestination,
} from "@features/social/travelAll";
import type { LobbyDestination } from "@features/lobby/sceneTypes";
import { ExperienceIcon } from "@features/content-host/ExperienceShell";
import type { ExperienceShellAction } from "@features/content-host/ExperienceShell";
import {
    DockMoreAction,
    DockMorePanel,
} from "@features/content-host/DockMorePanel";
import NativeVisitorPanel from "@features/content-host/NativeVisitorPanel";
import { goToExperience } from "@utils/experienceNavigation";
import {
    askTravelChoice,
    asksTravelChoice,
    clearTravelChoice,
} from "@features/social/TravelChoice";
import { requestLobbyPartyTravel } from "@utils/lobbyDestinationBridge";
import type { GameRoomState } from "../room/gameRoom";
import { moveMenuFocus } from "./gameControls";
import type { GameMenuItem } from "../contract/gameMenu";
import type { GameSetting, GameSettingValue } from "../contract/gameSettings";
import GameSettingsList from "./GameSettingsList";
import { isGamePhoto } from "./gamePhoto";
import { gamePickId } from "./staffPickCards";

export type GameDockPanel = "search" | "more" | "people" | "settings" | null;

/** Who is in the game's room, for the People panel. */
export type GameRoster = Pick<GameRoomState, "contacts" | "status"> & {
    self: GameRoomState["contacts"][number];
    talking: string[];
    /** Who the visitor hears, once the room plans voice. */
    hearing?: VoiceHearing | null;
    goTo?(id: string): void;
    /**
     * Given to a moderator only: the tools a space's moderator has. False
     * from a tool means the room did not take it.
     */
    moderation?: {
        summonAll?(): void;
        mute(id: string): boolean;
        remove(id: string): boolean;
        travelAll(destination: TravelDestination): boolean;
    } | null;
};

/**
 * Search worlds and More on a game's dock, as a space has them
 * (NativeExperienceChrome): the same search panel, and a More menu with
 * what fits a game. GameInputLayer holds controls while either is open.
 */
export function useGameDockPanels({
    users,
    chat,
    menu,
    settings,
    onCredits,
    onClosed,
    gameId,
}: {
    /** The game, for a curator's "Add to staff picks" (the landing's feed). */
    gameId?: string;
    users?: GameRoster;
    /** Show or hide the chat from More; left out where there is none. */
    chat?: { shown: boolean; setShown(shown: boolean): void };
    /** The game's own rows only. All other controls stay with the page. */
    menu?: { items: GameMenuItem[]; select(id: string): void };
    /**
     * What the game lets a visitor set: "Settings", first in More, drawn
     * by the page. Left out or empty, More has no such row.
     */
    settings?: {
        items: GameSetting[];
        change(id: string, value: GameSettingValue): void;
    };
    onCredits?(): void;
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
    const peoplePanel = useRef<HTMLDivElement>(null);
    const settingsPanel = useRef<HTMLDivElement>(null);
    const hasSettings = !!settings?.items.length;
    // The game took its settings back (a new round, a reload inside it).
    useEffect(() => {
        if (!hasSettings)
            setPanel((open) => (open === "settings" ? null : open));
    }, [hasSettings]);
    // Search, opened by a moderator to choose where everyone goes.
    const [forEveryone, setForEveryone] = useState(false);
    const moderation = users?.moderation || null;
    useEffect(() => {
        if (panel !== "search" || !moderation) setForEveryone(false);
    }, [panel, moderation]);
    const selection = useRef<string | null>(null);
    const morePanel = useRef<HTMLElement>(null);
    const [fullscreen, setFullscreen] = useState(false);
    const canFullscreen =
        typeof document !== "undefined" &&
        typeof document.documentElement?.requestFullscreen === "function";

    const staffPick = useStaffPick(panel === "more" ? gameId : undefined);

    // Send the action after More closes and returns focus.
    useEffect(() => {
        if (panel || !selection.current) return;
        const id = selection.current;
        selection.current = null;
        if (menu?.items.some((item) => item.id === id)) menu.select(id);
    }, [menu, panel]);
    useEffect(() => {
        const sync = () => setFullscreen(!!document.fullscreenElement);
        document.addEventListener("fullscreenchange", sync);
        return () => document.removeEventListener("fullscreenchange", sync);
    }, []);
    // A press anywhere else closes the open panel, as in a space.
    useEffect(() => {
        if (!panel) return;
        const own =
            panel === "search"
                ? searchPanel
                : panel === "people"
                ? peoplePanel
                : panel === "settings"
                ? settingsPanel
                : morePanel;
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
        morePanel.current
            ?.querySelector<HTMLButtonElement>(".more-actions button:enabled")
            ?.focus({ preventScroll: true });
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
    const travelEveryone = (
        destination: LobbyDestination,
        everyone: TravelDestination
    ) => {
        if (!moderation?.travelAll(everyone)) return;
        // The moderator goes along, once the room has the message.
        setTimeout(
            () => goToExperience(destination.href, (href) => router.push(href)),
            TRAVEL_ALL_LEAD_MS
        );
    };
    const travelAlone = (destination: LobbyDestination) => {
        // In a party, the lobby takes the trip and asks the party along.
        if (requestLobbyPartyTravel(destination)) return;
        goToExperience(destination.href, (href) => router.push(href));
    };
    // A question left in the chat goes when this game does.
    useEffect(() => clearTravelChoice, []);
    const selectDestination = (destination: LobbyDestination) => {
        setPanel(null);
        clearTravelChoice();
        const everyone = moderation ? travelDestinationOf(destination) : null;
        if (forEveryone && everyone)
            return travelEveryone(destination, everyone);
        // A moderator with people here is asked in the chat first.
        const others = users?.contacts.length ?? 0;
        if (
            asksTravelChoice({
                moderator: !!moderation,
                others,
                destination: everyone,
                forEveryone,
            })
        )
            return askTravelChoice({
                destination: everyone,
                others,
                onEveryone: () => travelEveryone(destination, everyone),
                onAlone: () => travelAlone(destination),
            });
        travelAlone(destination);
    };

    // Everyone in the room as the People panel lists them, you first.
    const listed = ({ id, name, avatar }: GameRoster["self"]) => ({
        id,
        name,
        avatar: /^(https:\/\/|\/(?!\/))/i.test(avatar) ? avatar : undefined,
    });
    const admin = "admin" as const;
    const people =
        users?.status === "connected"
            ? [
                  {
                      ...listed(users.self),
                      isLocal: true,
                      role: moderation ? admin : undefined,
                  },
                  ...users.contacts.map((person) => ({
                      ...listed(person),
                      role: person.mod ? admin : undefined,
                  })),
              ]
            : [];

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
                        heading={
                            forEveryone
                                ? "Take everyone to another world"
                                : undefined
                        }
                        onClose={() => close("search")}
                        onSelect={selectDestination}
                    />
                </SearchPosition>
            )}
            {panel === "people" && users && (
                <div ref={peoplePanel} style={{ display: "contents" }}>
                    <LobbyPeoplePanel
                        place="world"
                        players={people}
                        population={
                            users.status === "connected"
                                ? users.contacts.length + 1
                                : 0
                        }
                        status={
                            users.status === "error"
                                ? "offline"
                                : users.status === "connected"
                                ? "connected"
                                : "connecting"
                        }
                        talking={users.talking}
                        hearing={users.hearing}
                        onGoTo={
                            users.goTo &&
                            ((id) => {
                                close("people");
                                users.goTo(id);
                            })
                        }
                        onSummonAll={
                            moderation?.summonAll &&
                            (() => {
                                close("people");
                                moderation.summonAll();
                            })
                        }
                        returnFocusRef={moreButton}
                        onClose={() => close("people")}
                        moderation={
                            moderation && {
                                onMute: (id) => void moderation.mute(id),
                                onRemove: (id) => void moderation.remove(id),
                            }
                        }
                        onTravelAll={
                            moderation
                                ? () => {
                                      setSearchMounted(true);
                                      setForEveryone(true);
                                      setPanel("search");
                                  }
                                : undefined
                        }
                    />
                </div>
            )}
            {panel === "settings" && settings && hasSettings && (
                <div ref={settingsPanel} style={{ display: "contents" }}>
                    <NativeVisitorPanel
                        title="Settings"
                        returnFocusRef={moreButton}
                        // The hook's own press-away closes it, with More's.
                        closeOnClickAway={false}
                        onBack={() => setPanel("more")}
                        onClose={() => close("settings")}
                    >
                        <GameSettingsList
                            settings={settings.items}
                            onChange={settings.change}
                        />
                    </NativeVisitorPanel>
                </div>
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
                    <div className="more-panel-body" onKeyDown={moveMenuFocus}>
                        <div className="more-actions">
                            {hasSettings && (
                                <DockMoreAction
                                    icon="settings"
                                    label="Settings"
                                    onClick={() => setPanel("settings")}
                                />
                            )}
                            {users && (
                                <DockMoreAction
                                    icon="users"
                                    label="Users list"
                                    onClick={() => setPanel("people")}
                                />
                            )}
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
                            {onCredits && (
                                <DockMoreAction
                                    icon="book-open"
                                    label="Credits"
                                    onClick={() => {
                                        setPanel(null);
                                        onCredits();
                                    }}
                                />
                            )}
                        </div>
                        {staffPick.curator && (
                            <div className="more-actions">
                                <DockMoreAction
                                    icon="star"
                                    label={
                                        staffPick.busy
                                            ? "Saving…"
                                            : staffPick.picked
                                            ? "Remove from staff picks"
                                            : "Add to staff picks"
                                    }
                                    disabled={staffPick.busy}
                                    onClick={staffPick.toggle}
                                />
                            </div>
                        )}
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
                        {!!menu?.items.length && (
                            <div
                                className="more-actions"
                                role="group"
                                aria-label="In this game"
                            >
                                <h3>In this game</h3>
                                {menu.items.map(({ id, label }) => (
                                    <DockMoreAction
                                        key={id}
                                        icon={
                                            isGamePhoto({ id, label })
                                                ? "camera"
                                                : "chevron-right"
                                        }
                                        label={label}
                                        onClick={() => {
                                            selection.current = id;
                                            close("more");
                                        }}
                                    />
                                ))}
                            </div>
                        )}
                    </div>
                </GameMorePanel>
            )}
        </>
    );

    return { panel, actions, node };
}

/**
 * Whether a game is a staff pick, for a visitor who may change that
 * (pages/api/staff-picks.ts): asked when More opens. Nobody else sees it.
 */
function useStaffPick(gameId: string | undefined) {
    const [state, setState] = useState({
        curator: false,
        picked: false,
        busy: false,
    });
    const id = gameId ? gamePickId(gameId) : "";
    useEffect(() => {
        if (!id) return;
        let live = true;
        fetch(`/api/staff-picks?id=${encodeURIComponent(id)}`, {
            credentials: "same-origin",
        })
            .then((response) => (response.ok ? response.json() : null))
            .then((answer) => {
                if (live && answer)
                    setState({
                        curator: !!answer.curator,
                        picked: !!answer.staffPick,
                        busy: false,
                    });
            })
            .catch(() => undefined);
        return () => {
            live = false;
        };
    }, [id]);
    const toggle = () => {
        if (!id || state.busy) return;
        const picked = !state.picked;
        setState((now) => ({ ...now, busy: true }));
        fetch("/api/staff-picks", {
            method: "POST",
            credentials: "same-origin",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ id, picked }),
        })
            .then((response) => (response.ok ? response.json() : null))
            .then((answer) =>
                setState((now) => ({
                    ...now,
                    busy: false,
                    picked: answer ? !!answer.staffPick : now.picked,
                }))
            )
            .catch(() => setState((now) => ({ ...now, busy: false })));
    };
    return { ...state, toggle };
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
    .more-actions > button > span {
        min-width: 0;
        overflow-wrap: anywhere;
        unicode-bidi: isolate;
    }
`;
