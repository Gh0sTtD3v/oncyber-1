import {
    useEffect,
    useMemo,
    useRef,
    useState,
    type MutableRefObject,
} from "react";
import {
    isLobbyDestination,
    waitForLobbyDestinationEntry,
} from "@utils/lobbyDestinationBridge";
import {
    GameSocial,
    readSocialHandoff,
    SOCIAL_HANDOFF,
    SOCIAL_REQUEST,
    type GameSocialState,
} from "./gameSocial";
import type { ConversationSocial } from "@features/lobby/LobbyChat";
import type { GameRoom, GameRoomState } from "../room/gameRoom";
import { readGameMessage } from "../contract/gameContract";

const TICK_MS = 100;

/**
 * The room's chat as the page's chat panel reads it. The room's player
 * list holds everyone but the visitor, so the visitor's own lines carry
 * their profile picture here.
 */
export function chatLines(
    messages: GameSocialState["messages"],
    sessionId: string,
    selfAvatar = ""
): ConversationSocial["messages"] {
    return messages.map(
        ({ id, from, self, name, text, sentAt, recipientId }) => ({
            id,
            // The public lobby handoff has no room ids. Do not let an
            // empty sender match our own id while the room is connecting.
            sessionId: self ? sessionId : from || "lobby",
            name,
            ...(self && selfAvatar ? { avatar: selfAvatar } : {}),
            text,
            sentAt,
            recipientId,
        })
    );
}

/**
 * Chat and voice for one visit to a game page: carried over from the lobby,
 * running in whichever room the page is in, and outliving a change of room.
 * The game frame hears `<id>:talking` and may send `<id>:voice`.
 */
export function useGameSocial(options: {
    game: string;
    /** Posts a message to the game frame. */
    send: MutableRefObject<(message: object) => void>;
    /** True for messages that came from the game frame. */
    fromGame(event: MessageEvent): boolean;
    selfName: string | undefined;
    /** The visitor's own profile picture, for their own chat lines. */
    selfAvatar?: string;
    room: GameRoom | null;
    roomState: GameRoomState | null;
}) {
    const { game, send, room } = options;
    const fromGame = useRef(options.fromGame);
    /** The room the page is in now, for the game's voice areas. */
    const roomRef = useRef<GameRoom | null>(null);
    fromGame.current = options.fromGame;
    const social = useRef<GameSocial>();
    social.current ||= new GameSocial({
        selfName: options.selfName || "You",
        toGame: (kind, data) =>
            send.current({ type: `${game}:${kind}`, ...data }),
    });
    if (options.selfName) social.current.selfName = options.selfName;
    const [state, setState] = useState<GameSocialState>(social.current.state);
    useEffect(() => social.current.subscribe(setState), []);

    // The lobby around this page hands over its chat and voice state, at
    // once for the history and again at the reveal for how the visitor left.
    useEffect(() => {
        if (!isLobbyDestination()) return social.current.arrive();
        const lifetime = new AbortController();
        const request = () =>
            window.parent.postMessage(
                { type: SOCIAL_REQUEST },
                window.location.origin
            );
        const receive = (event: MessageEvent) => {
            if (
                event.source === window.parent &&
                event.origin === window.location.origin &&
                event.data?.type === SOCIAL_HANDOFF
            )
                social.current.carry(readSocialHandoff(event.data));
        };
        window.addEventListener("message", receive);
        request();
        void waitForLobbyDestinationEntry(lifetime.signal)
            .then(() => {
                request();
                social.current.arrive();
            })
            .catch(() => {});
        return () => {
            lifetime.abort();
            window.removeEventListener("message", receive);
        };
    }, []);

    // Poses for spatial voice, and the game's voice areas and groups.
    useEffect(() => {
        const receive = (event: MessageEvent) => {
            if (!fromGame.current(event)) return;
            const kind = readGameMessage(event.data?.type, game)?.kind;
            if (kind === "voice") social.current.setVoicePoses(event.data);
            else if (kind === "voice-areas")
                roomRef.current?.setVoiceAreas(
                    Array.isArray(event.data?.areas) ? event.data.areas : []
                );
            else if (kind === "voice-group")
                roomRef.current?.joinVoiceArea(
                    typeof event.data?.id === "string" ? event.data.id : null,
                    event.data?.mode === "private" ? "private" : "group"
                );
        };
        window.addEventListener("message", receive);
        return () => window.removeEventListener("message", receive);
    }, [game]);

    useEffect(() => {
        if (!room) return;
        roomRef.current = room;
        room.social = social.current;
        room.onVoicePlan = (plan) => social.current.setVoicePlan(plan);
        social.current.attach(room);
        const timer = setInterval(() => social.current.tick(), TICK_MS);
        return () => {
            clearInterval(timer);
            if (roomRef.current === room) roomRef.current = null;
            room.onVoicePlan = null;
            room.social = null;
            social.current.attach(null);
        };
    }, [room]);

    const sessionId = room?.sessionId || "";
    const contacts = options.roomState?.contacts;
    const selfAvatar = options.selfAvatar || "";
    // The room counts everyone; its player list is only those nearby.
    const liveCount = options.roomState?.players || 0;
    const conversation = useMemo<ConversationSocial>(
        () => ({
            sessionId,
            status: state.connected ? "connected" : "connecting",
            players: contacts || [],
            liveCount,
            messages: chatLines(state.messages, sessionId, selfAvatar),
            sendMessage: (text, to) => social.current.send(text, to),
        }),
        [
            sessionId,
            contacts,
            liveCount,
            selfAvatar,
            state.messages,
            state.connected,
        ]
    );

    return {
        state,
        conversation,
    };
}
