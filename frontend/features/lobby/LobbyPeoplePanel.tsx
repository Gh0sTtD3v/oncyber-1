import React, { useEffect, useRef, useState } from "react";
import styled from "styled-components";
import PersonPortrait from "./PersonPortrait";
import Icon from "../landing-carousel/components/Icon";
import { ExperienceIcon } from "@features/content-host/ExperienceShell";
import {
    lobbyPanelHeading,
    lobbyPanelIconButton,
    lobbyPanelSurface,
    lobbyPanelTokens,
} from "./lobbyPanelStyles";
import { baseTokens as base, lobbyTokens as lobby } from "@styles/tokens";
import type {
    LobbyAdminAction,
    LobbyRole,
    LobbyStage,
    LobbyVoiceState,
} from "./LobbyConnection";

type Person = {
    id: string;
    name: string;
    avatar?: string;
    isLocal?: boolean;
    role?: LobbyRole;
};
/** Lobby voice, modelled on worlds: admins put people on voice for everyone nearby. */
export type LobbyVoiceControls = {
    stage: LobbyStage;
    voiceState: LobbyVoiceState;
    onListen(): void;
    onRequest(cancel?: boolean): void;
    onLeave(): void;
    onAdmin(action: LobbyAdminAction, sessionId: string): Promise<string>;
};

type Props = {
    players: readonly Person[];
    population: number;
    status: string;
    onClose(): void;
    returnFocusRef?: { current: HTMLElement | null };
    voice?: LobbyVoiceControls | null;
    /** Lets you add people to your party from the list. */
    party?: {
        memberIds: readonly string[];
        onAdd(id: string): Promise<void>;
    };
    /** Closest people first, or by name when switched off. */
    sort?: { nearby: boolean; onToggle(): void };
    /** Walk up to someone, like Teleport in spaces. */
    onGoTo?(id: string): void;
    /** Admins: ask everyone further away to come here. */
    onSummonAll?(): void;
    /** Admins: send everyone here to another world. */
    onTravelAll?(): void;
    /**
     * A moderator's tools where the lobby's voice roles don't apply (a
     * space, a game). Given only to a moderator; people with a role are
     * moderators too and can't be muted or removed.
     */
    moderation?: PeopleModeration | null;
    /** People speaking now, marked in the list. */
    talking?: readonly string[];
    /**
     * Who you hear now, from the room's voice plan: their faces in a row
     * above the list, with the voice area you are in.
     */
    hearing?: VoiceHearing | null;
    children?: React.ReactNode;
    /** Where these people are, for the count line: "lobby" or "space". */
    place?: string;
};

export type VoiceHearing = {
    /** People whose microphones reach you. */
    people: readonly string[];
    /** The voice area you are in, as it reads ("Chess bench"). */
    area?: string;
};

/** Faces shown in the row; the rest are counted. */
export const HEARING_FACES = 8;

/** Who you hear, as a row of faces; whoever is speaking gets a ring. */
export function HearingSection({
    hearing,
    players,
    talking,
}: {
    hearing: VoiceHearing;
    players: readonly Person[];
    talking?: readonly string[];
}) {
    const count = hearing.people.length;
    const shown = hearing.people.slice(0, HEARING_FACES);
    const more = count - shown.length;
    const heading = `${
        count ? `You hear ${count} ${count === 1 ? "person" : "people"}` : ""
    }${count && hearing.area ? " · " : ""}${hearing.area ?? ""}`;
    return (
        <section className="people-hearing" aria-label="Who you hear">
            {heading && <h3>{heading}</h3>}
            {count ? (
                <ul aria-label="People you hear" className="hearing-faces">
                    {shown.map((id) => {
                        const person = players.find((p) => p.id === id);
                        const name = person?.name || "Someone";
                        const speaking = !!talking?.includes(id);
                        return (
                            <li
                                key={id}
                                title={name}
                                className={speaking ? "speaking" : undefined}
                            >
                                <PersonPortrait
                                    name={name}
                                    avatar={person?.avatar}
                                    size={28}
                                />
                                <span className="hearing-name">
                                    {name}
                                    {speaking ? ", speaking" : ""}
                                </span>
                            </li>
                        );
                    })}
                    {more > 0 && (
                        <li
                            className="hearing-more"
                            aria-label={`${more} more`}
                        >
                            +{more}
                        </li>
                    )}
                </ul>
            ) : (
                <p className="voice-note">
                    Nobody is close enough to hear. Walk up to someone to talk.
                </p>
            )}
        </section>
    );
}

export type PeopleModeration = {
    /** Turn their microphone off; they can turn it on again. */
    onMute?(id: string): void;
    onRemove?(id: string): void;
};

const roleLabel = (role?: LobbyRole) =>
    role === "owner" ? "Main admin" : role === "admin" ? "Admin" : "";

function VoiceSection({
    voice,
    selfId,
    onError,
}: {
    voice: LobbyVoiceControls;
    selfId?: string;
    onError(message: string): void;
}) {
    const { stage } = voice;
    const admin = !!stage.role;
    const onStage = stage.speakers.some((s) => s.sessionId === selfId);
    const act = async (action: LobbyAdminAction, id: string) =>
        onError(await voice.onAdmin(action, id));
    return (
        <section className="people-voice" aria-label="Lobby voice">
            <div className="voice-heading">
                <h3>
                    On voice · {stage.speakers.length}/{stage.limit}
                </h3>
                {voice.voiceState === "off" && stage.speakers.length > 0 && (
                    <button type="button" onClick={voice.onListen}>
                        Listen
                    </button>
                )}
            </div>
            {stage.speakers.length ? (
                <ul aria-label="Speakers">
                    {stage.speakers.map((speaker) => (
                        <li key={speaker.sessionId}>
                            <span className="person-dot live" aria-hidden />
                            <span className="person-name">{speaker.name}</span>
                            {speaker.sessionId === selfId ? (
                                <button type="button" onClick={voice.onLeave}>
                                    Leave voice
                                </button>
                            ) : (
                                admin && (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            act(
                                                "stage-remove",
                                                speaker.sessionId
                                            )
                                        }
                                    >
                                        Remove
                                    </button>
                                )
                            )}
                        </li>
                    ))}
                </ul>
            ) : (
                <p className="voice-note">
                    {admin
                        ? stage.spatial
                            ? `Approve requests, or add someone from the list below. Up to ${stage.limit} people can talk; people near a speaker hear them.`
                            : "Add someone from the list below. Up to 50 people nearest each speaker hear them."
                        : "Nobody is on voice right now."}
                </p>
            )}
            {onStage && !stage.muted && voice.voiceState !== "live" && (
                <p className="voice-note">
                    You’re on voice. Turn on your microphone to be heard.
                </p>
            )}
            {stage.muted && (
                <p className="voice-note">
                    An admin muted you. You can still listen.
                </p>
            )}
            {admin && stage.spatial && !onStage && !stage.muted && selfId && (
                <button
                    type="button"
                    className="voice-request"
                    onClick={() => act("stage-add", selfId)}
                >
                    Join voice
                </button>
            )}
            {!admin && !onStage && !stage.muted && (
                <button
                    type="button"
                    className="voice-request"
                    onClick={() => voice.onRequest(stage.requested)}
                >
                    {stage.requested
                        ? "Request sent · Cancel"
                        : "Request to speak"}
                </button>
            )}
            {admin && stage.requests.length > 0 && (
                <>
                    <h3>Requests to speak</h3>
                    <ul aria-label="Requests to speak">
                        {stage.requests.map((request) => (
                            <li key={request.sessionId}>
                                <span className="person-name">
                                    {request.name}
                                </span>
                                <button
                                    type="button"
                                    onClick={() =>
                                        act("stage-add", request.sessionId)
                                    }
                                >
                                    Add to voice
                                </button>
                                <button
                                    type="button"
                                    onClick={() =>
                                        act(
                                            "decline-request",
                                            request.sessionId
                                        )
                                    }
                                >
                                    Decline
                                </button>
                            </li>
                        ))}
                    </ul>
                </>
            )}
        </section>
    );
}

/**
 * The "•••" menu, matching the people list in spaces: anyone can go to
 * someone; admins also manage voice, mute, remove, make admins, and bring
 * everyone to themselves.
 */
function PersonActions({
    person,
    voice,
    onGoTo,
    onSummonAll,
    onTravelAll,
    moderation,
    place,
    onError,
    style,
}: {
    person: Person;
    style?: React.CSSProperties;
    voice?: LobbyVoiceControls | null;
    onGoTo?(id: string): void;
    onSummonAll?(): void;
    onTravelAll?(): void;
    moderation?: PeopleModeration | null;
    place: string;
    onError(message: string): void;
}) {
    const stage = voice?.stage;
    const admin = !!stage?.role;
    const everyone = admin || !!moderation;
    const owner = stage?.role === "owner";
    const speaking = !!stage?.speakers.some((s) => s.sessionId === person.id);
    const muted = !!stage?.mutedPeople.includes(person.id);
    const act = async (action: LobbyAdminAction) =>
        onError(await voice!.onAdmin(action, person.id));
    // Mirrors the server: admins can't moderate admins; the main admin can.
    const moderate =
        admin && person.role !== "owner" && (!person.role || owner);
    return (
        <div
            className="person-actions"
            role="menu"
            aria-label={`Options for ${person.name}`}
            data-person={person.id}
            style={style}
        >
            {!person.isLocal && onGoTo && (
                <button
                    type="button"
                    role="menuitem"
                    onClick={() => onGoTo(person.id)}
                >
                    Go to them
                </button>
            )}
            {person.isLocal && everyone && onSummonAll && (
                <button type="button" role="menuitem" onClick={onSummonAll}>
                    Bring everyone here
                </button>
            )}
            {person.isLocal && everyone && onTravelAll && (
                <button type="button" role="menuitem" onClick={onTravelAll}>
                    Take everyone to another world
                </button>
            )}
            {moderation && !person.isLocal && !person.role && (
                <>
                    {moderation.onMute && (
                        <button
                            type="button"
                            role="menuitem"
                            onClick={() => moderation.onMute(person.id)}
                        >
                            Mute
                        </button>
                    )}
                    {moderation.onRemove && (
                        <button
                            type="button"
                            role="menuitem"
                            className="danger"
                            onClick={() => moderation.onRemove(person.id)}
                        >
                            Remove from {place}
                        </button>
                    )}
                </>
            )}
            {moderate && !muted && (
                <button
                    type="button"
                    role="menuitem"
                    onClick={() => act(speaking ? "stage-remove" : "stage-add")}
                >
                    {speaking ? "Remove from voice" : "Add to voice"}
                </button>
            )}
            {moderate && !person.isLocal && (
                <>
                    <button
                        type="button"
                        role="menuitem"
                        onClick={() => act(muted ? "unmute" : "mute")}
                    >
                        {muted ? "Unmute" : "Mute"}
                    </button>
                    {owner && (
                        <button
                            type="button"
                            role="menuitem"
                            onClick={() =>
                                act(
                                    person.role ? "revoke-admin" : "grant-admin"
                                )
                            }
                        >
                            {person.role ? "Remove admin" : "Make admin"}
                        </button>
                    )}
                    <button
                        type="button"
                        role="menuitem"
                        className="danger"
                        onClick={() => act("kick")}
                    >
                        Remove from lobby
                    </button>
                </>
            )}
        </div>
    );
}

export default function LobbyPeoplePanel({
    players,
    population,
    status,
    onClose,
    returnFocusRef,
    voice,
    party,
    sort,
    onGoTo,
    onSummonAll,
    onTravelAll,
    moderation,
    talking,
    hearing,
    children,
    place = "lobby",
}: Props) {
    const [query, setQuery] = useState("");
    const wanted = query.trim().toLowerCase();
    const listed = wanted
        ? players.filter((player) => player.name.toLowerCase().includes(wanted))
        : players;
    const [adding, setAdding] = useState<string[]>([]);
    const [invited, setInvited] = useState<string[]>([]);
    const addToParty = (id: string) => {
        if (!party || adding.includes(id)) return;
        setError("");
        setAdding((ids) => [...ids, id]);
        party
            .onAdd(id)
            .then(() => setInvited((ids) => [...ids, id]))
            .catch((failure) =>
                setError(failure?.message || "Couldn’t add them to the party.")
            )
            .finally(() => setAdding((ids) => ids.filter((x) => x !== id)));
    };
    const panel = useRef<HTMLElement>(null);
    const [open, setOpen] = useState<string | null>(null);
    /** Where the open menu sits in the panel, beside its "•••". */
    const [anchor, setAnchor] = useState<React.CSSProperties>({});
    const toggleMenu = (id: string, button: HTMLElement) => {
        if (open === id) return setOpen(null);
        const box = panel.current?.getBoundingClientRect(),
            at = button.getBoundingClientRect();
        if (box) {
            const right = box.right - at.right;
            // Open upward when there isn't room below inside the panel.
            setAnchor(
                at.bottom + 230 > box.bottom
                    ? { right, bottom: box.bottom - at.top + 4 }
                    : { right, top: at.bottom - box.top + 4 }
            );
        }
        setOpen(id);
    };
    const menuPerson = open && players.find((player) => player.id === open);
    // The "•••" menu floats over the list; a click anywhere else closes it.
    useEffect(() => {
        if (!open) return;
        const away = (event: PointerEvent) => {
            const target = event.target as Element | null;
            if (!target?.closest?.(`[data-person="${CSS.escape(open)}"]`))
                setOpen(null);
        };
        document.addEventListener("pointerdown", away);
        return () => document.removeEventListener("pointerdown", away);
    }, [open]);
    const [error, setError] = useState("");
    const selfId = players.find((player) => player.isLocal)?.id;
    const admin = !!voice?.stage.role;
    /** Whether "•••" would open on anything for this person. */
    const hasActions = (player: Person) =>
        admin ||
        (!player.isLocal && !!onGoTo) ||
        (player.isLocal
            ? !!moderation && !!(onSummonAll || onTravelAll)
            : !!moderation &&
              !player.role &&
              !!(moderation.onMute || moderation.onRemove));
    const close = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        const element = panel.current;
        const opener =
            returnFocusRef?.current || (document.activeElement as HTMLElement);
        close.current?.focus({ preventScroll: true });
        return () => {
            if (
                !document.activeElement ||
                document.activeElement === document.body ||
                element?.contains(document.activeElement)
            )
                queueMicrotask(() => {
                    if (
                        opener?.isConnected &&
                        (!document.activeElement ||
                            document.activeElement === document.body)
                    )
                        opener.focus({ preventScroll: true });
                });
        };
    }, []);
    const nearbyStatus = players.length
        ? population > players.length
            ? `${population} in this ${place} · showing people near you`
            : `${population} in this ${place}`
        : status === "connecting"
        ? "Joining the room…"
        : "Reconnect to see who’s here.";

    return (
        <Panel
            ref={panel}
            id="lobby-people"
            role="dialog"
            aria-labelledby="lobby-people-title"
            aria-describedby="lobby-people-status"
            onKeyDown={(event) => {
                if (
                    event.nativeEvent.isComposing ||
                    event.keyCode === 229 ||
                    event.ctrlKey ||
                    event.metaKey ||
                    event.altKey
                )
                    return;
                if (event.key === "Escape" && open) {
                    event.preventDefault();
                    event.stopPropagation();
                    setOpen(null);
                    return;
                }
                if (event.key === "Escape") {
                    event.preventDefault();
                    event.stopPropagation();
                    onClose();
                }
            }}
        >
            <header>
                <h2 id="lobby-people-title">People</h2>
                <button
                    ref={close}
                    type="button"
                    className="people-close"
                    onClick={onClose}
                    aria-label="Close people"
                >
                    <Icon name="close" size={16} />
                </button>
            </header>
            <div className="people-tools">
                <label className="people-search">
                    <Icon name="search" size={14} />
                    <input
                        type="search"
                        value={query}
                        placeholder="Search people"
                        aria-label="Search people"
                        onChange={(event) => setQuery(event.target.value)}
                    />
                </label>
                {sort && (
                    <div className="people-tool">
                        <span>
                            {sort.nearby
                                ? "Nearest people first"
                                : "Sorted by name"}
                        </span>
                        <button
                            type="button"
                            className="people-sort"
                            aria-pressed={sort.nearby}
                            aria-label="Show the nearest people first"
                            onClick={sort.onToggle}
                        >
                            <Icon name="pin" size={15} />
                        </button>
                    </div>
                )}
            </div>
            <div className="people-content" onScroll={() => setOpen(null)}>
                <p id="lobby-people-status" role="status">
                    {nearbyStatus}
                </p>
                {hearing && (
                    <HearingSection
                        hearing={hearing}
                        players={players}
                        talking={talking}
                    />
                )}
                {voice && (
                    <VoiceSection
                        voice={voice}
                        selfId={selfId}
                        onError={setError}
                    />
                )}
                {error && (
                    <p className="people-error" role="alert">
                        {error}
                    </p>
                )}
                {children && <div className="people-party">{children}</div>}
                {!!players.length && !listed.length && (
                    <p className="people-empty">Nobody here by that name.</p>
                )}
                {!!listed.length && (
                    <ul aria-label="People" className="people-list">
                        {listed.map((player) => (
                            <li key={player.id} data-person={player.id}>
                                <div className="person-row">
                                    <PersonPortrait
                                        name={player.name}
                                        avatar={player.avatar}
                                        size={26}
                                    />
                                    <span className="person-name">
                                        {player.name}
                                    </span>
                                    {roleLabel(player.role) && (
                                        <em>{roleLabel(player.role)}</em>
                                    )}
                                    {player.isLocal && <small>You</small>}
                                    {talking?.includes(player.id) && (
                                        <span
                                            className="person-talking"
                                            role="img"
                                            aria-label="Speaking"
                                        >
                                            <ExperienceIcon
                                                name="mic"
                                                size={13}
                                            />
                                        </span>
                                    )}
                                    {party &&
                                        !player.isLocal &&
                                        (party.memberIds.includes(player.id) ? (
                                            <small className="person-state">
                                                In party
                                            </small>
                                        ) : invited.includes(player.id) ? (
                                            <small className="person-state pending">
                                                Invited
                                            </small>
                                        ) : (
                                            <button
                                                type="button"
                                                className="person-add"
                                                disabled={adding.includes(
                                                    player.id
                                                )}
                                                aria-label={`Add ${player.name} to your party`}
                                                title="Add to party"
                                                onClick={() =>
                                                    addToParty(player.id)
                                                }
                                            >
                                                {adding.includes(player.id)
                                                    ? "…"
                                                    : "+"}
                                            </button>
                                        ))}
                                    {hasActions(player) && (
                                        <button
                                            type="button"
                                            className="person-more"
                                            aria-expanded={open === player.id}
                                            aria-label={`Manage ${player.name}`}
                                            onClick={(event) =>
                                                toggleMenu(
                                                    player.id,
                                                    event.currentTarget
                                                )
                                            }
                                        >
                                            •••
                                        </button>
                                    )}
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
            {menuPerson && (
                <PersonActions
                    person={menuPerson}
                    style={anchor}
                    voice={voice}
                    onGoTo={
                        onGoTo &&
                        ((id) => {
                            setOpen(null);
                            onGoTo(id);
                        })
                    }
                    onSummonAll={
                        onSummonAll &&
                        (() => {
                            setOpen(null);
                            onSummonAll();
                        })
                    }
                    onTravelAll={
                        onTravelAll &&
                        (() => {
                            setOpen(null);
                            onTravelAll();
                        })
                    }
                    moderation={
                        moderation && {
                            onMute:
                                moderation.onMute &&
                                ((id) => {
                                    setOpen(null);
                                    moderation.onMute(id);
                                }),
                            onRemove:
                                moderation.onRemove &&
                                ((id) => {
                                    setOpen(null);
                                    moderation.onRemove(id);
                                }),
                        }
                    }
                    place={place}
                    onError={setError}
                />
            )}
        </Panel>
    );
}

const Panel = styled.section`
    ${lobbyPanelTokens}
    ${lobbyPanelSurface}
    --people-bottom: max(82px, calc(env(safe-area-inset-bottom) + 74px));
    position: absolute;
    z-index: 22;
    left: 50%;
    bottom: var(--people-bottom);
    transform: translateX(-50%);
    width: min(var(--lobby-panel-compact-width), calc(100% - 32px));
    max-height: min(460px, calc(100dvh - var(--people-bottom) - 16px));
    display: flex;
    flex-direction: column;
    gap: var(--lobby-panel-gap);
    padding: 8px 0;
    pointer-events: auto;
    header {
        ${lobbyPanelHeading}
    }
    .people-close {
        ${lobbyPanelIconButton}
        margin-left: auto;
    }
    .people-content {
        min-height: 0;
        overflow-y: auto;
        overscroll-behavior: contain;
        padding: 0 16px 8px;
        scrollbar-width: thin;
        scrollbar-color: #ffffff24 transparent;
    }
    #lobby-people-status {
        margin: 0 0 8px;
        color: #c2c2bd;
        font-size: 11px;
        line-height: 1.5;
    }
    .people-party {
        margin-bottom: 12px;
    }
    .people-content ul {
        list-style: none;
        margin: 0;
        padding: 0;
    }
    .people-voice li,
    .person-row {
        display: flex;
        align-items: center;
        gap: 10px;
        min-height: 40px;
        padding: 4px 2px;
        box-sizing: border-box;
        font-size: 12px;
    }
    .people-content > ul > li + li {
        border-top: 1px solid #ffffff0a;
    }
    .people-voice {
        margin-bottom: 12px;
        padding-bottom: 8px;
        border-bottom: 1px solid #ffffff14;
    }
    .people-hearing {
        margin-bottom: 12px;
        padding-bottom: 10px;
        border-bottom: 1px solid ${base.color.line.subtle};
    }
    .people-hearing h3 {
        margin: 0 0 6px;
        color: ${base.color.secondary};
        font: 500 11px/20px var(--oc-font, sans-serif);
    }
    .hearing-faces {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin: 0;
        padding: 0;
        list-style: none;
    }
    .hearing-faces li {
        position: relative;
        display: grid;
        place-items: center;
        width: 28px;
        height: 28px;
        border-radius: 50%;
        background: ${base.color.line.soft};
        color: ${base.color.ink};
        font: 500 11px/1 var(--oc-font, sans-serif);
        box-shadow: 0 0 0 1px ${base.color.line.default};
        transition: box-shadow ${base.motion.fast}ms ${base.motion.ease};
    }
    .hearing-faces li.speaking {
        box-shadow: 0 0 0 2px ${lobby.color.micOn};
    }
    .hearing-faces .hearing-more {
        background: none;
        color: ${base.color.muted};
    }
    .hearing-name {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
    }
    .people-voice h3 {
        margin: 0;
        color: #c2c2bd;
        font: 500 11px/20px var(--oc-font, sans-serif);
    }
    .voice-heading {
        display: flex;
        align-items: center;
        justify-content: space-between;
        min-height: 32px;
    }
    .voice-note,
    .people-error {
        margin: 4px 0 8px;
        color: #93938e;
        font-size: 11px;
        line-height: 1.5;
    }
    .people-error {
        color: #ff8a7a;
    }
    .people-content button:not(.people-close) {
        flex-shrink: 0;
        min-height: 28px;
        padding: 0 10px;
        border: 1px solid #ffffff2e;
        border-radius: 8px;
        background: transparent;
        color: #f3f3f1;
        font: 11px var(--oc-font, sans-serif);
        cursor: pointer;
        &:hover {
            border-color: #ffffff66;
        }
        &:focus-visible {
            outline: 2px solid var(--oc-accent, #2567ff);
            outline-offset: 2px;
        }
    }
    .people-voice li button:first-of-type,
    .person-row .person-more {
        margin-left: auto;
    }
    .people-content .voice-request {
        width: 100%;
        margin: 4px 0 12px;
    }
    /* Secondary to Add to party: a small, borderless "•••". */
    .people-content button.person-more {
        min-width: 22px;
        width: 22px;
        min-height: 22px;
        height: 22px;
        padding: 0;
        border-color: transparent;
        /* Round, like Add to party beside it. */
        border-radius: 50%;
        color: #93938e;
        font-size: 9px;
        letter-spacing: 0.5px;
        &:hover,
        &[aria-expanded="true"] {
            border-color: transparent;
            background: #ffffff10;
            color: #f3f3f1;
        }
    }
    .people-tools {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 0 16px;
    }
    .people-search {
        position: relative;
        display: flex;
        align-items: center;
        flex: 1;
        min-width: 0;
        color: ${lobby.color.secondary};
    }
    .people-search svg {
        position: absolute;
        left: 10px;
        pointer-events: none;
    }
    .people-search input {
        width: 100%;
        height: 32px;
        box-sizing: border-box;
        padding: 0 10px 0 30px;
        border: 1px solid ${lobby.panel.border};
        border-radius: ${lobby.panel.iconRadius}px;
        background: ${base.color.line.faint};
        color: ${lobby.color.ink};
        font: 12px var(--oc-font, sans-serif);
        outline: none;
        &::placeholder {
            color: ${lobby.color.secondary};
        }
        &:focus-visible {
            border-color: ${lobby.panel.cardHover};
        }
    }
    .people-tool {
        position: relative;
        display: flex;
        flex-shrink: 0;
    }
    /* Same label as the dock's buttons, shown on hover or keyboard focus. */
    .people-tool > span {
        position: absolute;
        z-index: 1;
        top: calc(100% + 8px);
        right: 0;
        padding: 6px 10px;
        border: 1px solid ${lobby.control.border};
        border-radius: ${base.radius.inset}px;
        background: ${lobby.control.tooltip};
        color: ${lobby.color.tooltipInk};
        font-size: ${base.font.size.sm}px;
        white-space: nowrap;
        pointer-events: none;
        opacity: 0;
        visibility: hidden;
        transition: opacity ${base.motion.fast}ms ease;
    }
    .people-tool:hover > span,
    .people-tool:has(:focus-visible) > span {
        opacity: 1;
        visibility: visible;
    }
    .people-tools .people-sort {
        ${lobbyPanelIconButton}
        border: 1px solid ${lobby.panel.border};
        transition: border-color ${base.motion.fast}ms ease,
            background ${base.motion.fast}ms ease;
        &[aria-pressed="true"] {
            border-color: ${lobby.panel.cardSelected};
            background: ${base.color.line.faint};
            color: ${lobby.color.ink};
        }
    }
    .people-empty {
        margin: 12px 0;
        color: ${lobby.color.secondary};
        font-size: 12px;
    }
    .person-name {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: 13px;
    }
    /* button.person-add: the generic button rule above would otherwise
       win and shrink the + to its 11px label size. */
    .people-content button.person-add {
        display: grid;
        place-items: center;
        width: 32px;
        min-width: 32px;
        height: 32px;
        min-height: 32px;
        margin-left: auto;
        padding: 0;
        border-radius: 50%;
        border-color: ${lobby.panel.border};
        color: ${lobby.color.ink};
        font-size: 20px;
        font-weight: 300;
        line-height: 1;
        &:hover:not(:disabled) {
            border-color: ${lobby.panel.cardSelected};
            background: ${base.color.line.faint};
        }
    }
    .person-row .person-state {
        margin-left: auto;
        color: ${lobby.color.ink};
        font-size: 11px;
    }
    .person-row .person-state.pending {
        color: ${lobby.color.secondary};
    }
    .person-add + .person-more,
    .person-state + .person-more {
        margin-left: 0;
    }
    .person-row small + .person-more,
    .person-talking + .person-more {
        margin-left: 0;
    }
    .person-talking {
        display: grid;
        margin-left: auto;
        color: ${lobby.color.micOn};
    }
    .person-row em {
        color: #2cf8d5;
        font: normal 10px var(--oc-mono, monospace);
    }
    /* A small floating menu over the panel, so the list never reflows. */
    .person-actions {
        position: absolute;
        z-index: 3;
        display: flex;
        flex-direction: column;
        min-width: 168px;
        padding: 4px;
        border: 1px solid #ffffff1a;
        border-radius: 10px;
        background: #15181ef5;
        box-shadow: 0 10px 28px #00000080;
    }
    .person-actions button {
        display: flex;
        align-items: center;
        width: 100%;
        min-height: 30px;
        padding: 0 10px;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: #f3f3f1;
        font: 12px var(--oc-font, sans-serif);
        text-align: left;
        cursor: pointer;
        &:hover {
            background: #ffffff10;
        }
        &:focus-visible {
            outline: 2px solid var(--oc-accent, #2567ff);
            outline-offset: -2px;
        }
        &.danger {
            color: #ff8a80;
        }
    }
    .person-dot.live {
        background: #ff5a4f;
    }
    .person-name {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .person-dot {
        width: 6px;
        height: 6px;
        flex-shrink: 0;
        border-radius: 50%;
        background: #2cf8d5;
    }
    .people-content > ul small {
        margin-left: auto;
        color: #93938e;
        font: 10px var(--oc-mono, monospace);
    }
    @media (max-width: 850px) {
        --people-bottom: max(146px, calc(env(safe-area-inset-bottom) + 138px));
    }
`;
