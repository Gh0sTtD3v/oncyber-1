import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/router";
import styled from "styled-components";
import { UserContext } from "@components/context/UserContext";
import ExperienceShell from "@features/content-host/ExperienceShell";
import {
    DEFAULT_LOBBY_AVATAR_URL,
    resolveLobbyAvatar,
} from "@features/lobby/avatarSelection";
import { LOBBY_GUEST_PORTRAIT } from "@features/lobby/lobbyIdentity";
import {
    failLobbyDestination,
    isLobbyDestination,
    lobbyDestinationPrepared,
    lobbyDestinationProgress,
    registerLobbyDestinationEntry,
    requestLobbyDestinationBack,
    waitForLobbyDestinationEntry,
} from "@utils/lobbyDestinationBridge";
import { WorldStars } from "@features/worlds/WorldStars";
import LobbyChat, { type ConversationSocial } from "@features/lobby/LobbyChat";
import { NativeChatBox } from "@components/_3DExhibit-v2/ui/Chat/NativeChatBox";
import { TOWNSFOLK_PREFIX } from "./townsfolk";
import { useTownsfolk } from "./useTownsfolk";
import { baseTokens } from "@styles/tokens";
import { WorldRoom, type WorldRoomState } from "./room";
import { createWorld, type World } from "./world/world";
import { PAINTING_ASPECT } from "./world/terrace";

export const CAFE_TERRACE_TITLE = "Café Terrace at Night";
const DATA_URL = "/worlds/cafe-terrace/arles.json";

type Identity = {
    userId: string;
    name: string;
    pfp: string;
    avatarUrl: string;
};

// Per-page guest id: duplicate ids evict each other's sessions in the room.
let guestId: string;
const getGuestId = () =>
    (guestId ||= `guest-${
        globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2)
    }`);

/**
 * Van Gogh's Café Terrace at Night as a place: the real Place du Forum in
 * Arles (OpenStreetMap footprints on IGN terrain), painted in his hand and
 * shared with everyone else who walks in. This page owns identity, the shared
 * room, voice and the lobby journey; `world/` owns the renderer.
 */
export default function CafeTerrace() {
    const { userData, user, authenticated, isAnonymous } =
        useContext(UserContext);
    const router = useRouter();
    const canvas = useRef<HTMLCanvasElement>(null);
    const labels = useRef<HTMLDivElement>(null);
    const world = useRef<World | null>(null);
    const [ready, setReady] = useState(false);
    const [entered, setEntered] = useState(false);
    const [error, setError] = useState("");
    const [easel, setEasel] = useState(true);
    const [identity, setIdentity] = useState<Identity | null>(null);
    const [room, setRoom] = useState<WorldRoom | null>(null);
    const [roomState, setRoomState] = useState<WorldRoomState | null>(null);
    const [chatOpen, setChatOpen] = useState(false);
    const chatInput = useRef<HTMLInputElement>(null);
    const chatButton = useRef<HTMLButtonElement>(null);
    // Arriving from the lobby waits for the visitor's own body.
    const avatarChosen = useRef<{ promise: Promise<void>; done(): void }>();
    if (!avatarChosen.current) {
        let done = () => {};
        const promise = new Promise<void>((resolve) => (done = resolve));
        avatarChosen.current = { promise, done };
    }

    // The account can still be loading on arrival: resolve who we are once it
    // settles. The lobby's unsaved avatar choice travels in session storage.
    const accountKey = `${authenticated ? "in" : "out"}:${
        userData?.walletId || user?.id || ""
    }:${userData?.settings?.vrm || ""}`;
    useEffect(() => {
        let cancelled = false;
        const timer = setTimeout(async () => {
            const avatar = await resolveLobbyAvatar(userData).catch(() => ({
                url: DEFAULT_LOBBY_AVATAR_URL,
            }));
            if (cancelled) return;
            const signedIn = authenticated && !isAnonymous && user?.id;
            setIdentity({
                userId: signedIn ? user.id : getGuestId(),
                name:
                    typeof userData?.username === "string" &&
                    userData.username.trim()
                        ? userData.username.trim().slice(0, 32)
                        : "Guest",
                pfp:
                    typeof userData?.avatar === "string" && userData.avatar
                        ? userData.avatar
                        : LOBBY_GUEST_PORTRAIT,
                avatarUrl: avatar.url || DEFAULT_LOBBY_AVATAR_URL,
            });
        }, 350);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [accountKey]);

    // The renderer, and the lobby journey around it.
    useEffect(() => {
        let disposed = false;
        const inJourney = isLobbyDestination();
        const lifetime = new AbortController();
        const instance = createWorld({
            canvas: canvas.current,
            labels: labels.current,
            dataUrl: DATA_URL,
            avatarUrl: "",
            fallbackAvatarUrl: DEFAULT_LOBBY_AVATAR_URL,
            forceWebGL:
                new URLSearchParams(window.location.search).get("renderer") ===
                "webgl",
            onProgress: (value) => lobbyDestinationProgress(value),
            onPose: (pose) => poseSink.current?.(pose),
            onEasel: (active) => !disposed && setEasel(active),
            onTownsfolk: (near) =>
                !disposed && townsfolkRef.current.onNear(near),
            onTalk: (person) => !disposed && townsfolkRef.current.talk(person),
        });
        world.current = instance;
        (window as any).__cafeWorld = instance;
        const dispose = () => {
            if (disposed) return;
            disposed = true;
            lifetime.abort();
            instance.dispose();
            if (world.current === instance) world.current = null;
        };
        // The lobby admits us once the first frame exists; start animating then,
        // so the reveal lands on a world that is already moving. Just before
        // it reveals the world it sends its last shot of the visitor: they
        // land crouched in the square under that same shot, as the body they
        // left in, and stand up as the lobby lets go. Leaving hands the shot
        // on screen back, so the lobby picks the visitor up where they stood.
        const unregister = registerLobbyDestinationEntry(
            async () => {
                instance.setPaused(false);
            },
            dispose,
            {
                prepareReveal: async (options) => {
                    await Promise.race([
                        avatarChosen.current.promise,
                        new Promise((resolve) => setTimeout(resolve, 4000)),
                    ]);
                    if (disposed) return;
                    await instance.arrive(options?.travelView ?? null);
                },
                reveal: async () => {
                    instance.standUp();
                },
                depart: async () => instance.departureView() ?? undefined,
            }
        );
        const watchdog = setTimeout(() => {
            if (disposed || ready) return;
            const message = `${CAFE_TERRACE_TITLE} is taking too long to load.`;
            setError(message);
            failLobbyDestination(message, "cafe-terrace-load-timeout");
        }, 90000);
        instance.ready
            .then(() => {
                if (disposed) return;
                clearTimeout(watchdog);
                setReady(true);
                // Hidden behind the lobby until entry: hold the frame loop.
                if (inJourney) instance.setPaused(true);
                lobbyDestinationPrepared();
            })
            .catch((reason) => {
                if (disposed) return;
                clearTimeout(watchdog);
                console.error("[cafe-terrace]", reason);
                const message = `${CAFE_TERRACE_TITLE} couldn’t start. It needs a browser with WebGPU or WebGL 2.`;
                setError(message);
                failLobbyDestination(message, "cafe-terrace-load-failed");
            });
        waitForLobbyDestinationEntry(lifetime.signal)
            .then(() => {
                if (disposed) return;
                instance.setPaused(false);
                setEntered(true);
                canvas.current?.focus();
            })
            .catch(() => {});
        return () => {
            clearTimeout(watchdog);
            unregister();
            dispose();
        };
    }, []);

    useEffect(() => {
        if (!identity) return;
        world.current?.setAvatar(identity.avatarUrl);
        avatarChosen.current.done();
    }, [identity]);

    // One shared room per visit, joined once we are actually in the world.
    const poseSink = useRef<((pose: any) => void) | null>(null);
    useEffect(() => {
        if (!identity || !entered || !ready) return;
        const shared = new WorldRoom(identity, setRoomState);
        setRoom(shared);
        void shared.connect();
        poseSink.current = (pose) => shared.setPose(pose);
        const timer = setInterval(
            () => world.current?.setPeers(shared.samplePeers()),
            100
        );
        return () => {
            clearInterval(timer);
            poseSink.current = null;
            world.current?.setPeers([]);
            setRoom(null);
            setRoomState(null);
            void shared.close();
        };
    }, [identity, entered, ready]);

    const connected = roomState?.status === "connected";
    // The lobby's chat: the room, DMs to people in it, and DMs to the
    // townsfolk (who answer, and speak as they do).
    const selfId = roomState?.sessionId || "visitor";
    const townsfolk = useTownsfolk({
        world,
        sessionId: selfId,
        name: identity?.name || "Guest",
        avatar: identity?.pfp || "",
        signedIn: !!identity && !identity.userId.startsWith("guest-"),
    });
    // Enter from the world opens the chat, as in the lobby.
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== "Enter" || event.repeat || easel || !ready)
                return;
            const target = event.target as HTMLElement | null;
            if (target?.closest?.("input, textarea, [contenteditable]")) return;
            event.preventDefault();
            setChatOpen(true);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [easel, ready]);
    const townsfolkRef = useRef(townsfolk);
    townsfolkRef.current = townsfolk;
    const social: ConversationSocial = useMemo(
        () => ({
            sessionId: selfId,
            status: connected
                ? "connected"
                : roomState?.status === "error"
                ? "offline"
                : "connecting",
            players: [
                {
                    id: selfId,
                    name: identity?.name || "Guest",
                    avatar: identity?.pfp || "",
                    isLocal: true,
                },
                ...(roomState?.people || []),
                ...townsfolk.contacts,
            ],
            messages: [
                ...(roomState?.messages || []),
                ...townsfolk.messages,
            ].sort((a, b) => a.sentAt - b.sentAt),
            sendMessage: (text, recipientId) =>
                recipientId?.startsWith(TOWNSFOLK_PREFIX)
                    ? townsfolk.send(recipientId, text)
                    : !!room?.sendChat(text, recipientId),
        }),
        [selfId, connected, roomState, identity, townsfolk, room]
    );
    const status = connected
        ? roomState.players === 1
            ? "Just you here"
            : `${roomState.players} here`
        : roomState?.status === "error"
        ? "Offline"
        : "";
    const voice = roomState?.voiceState;
    const actions = useMemo(
        () => [
            {
                id: "easel",
                label: easel ? "Step into the painting" : "Van Gogh’s view (V)",
                icon: "eye",
                active: easel,
                onClick: () => {
                    world.current?.showEasel(!easel);
                    canvas.current?.focus();
                },
            },
            {
                id: "voice",
                label:
                    voice === "live"
                        ? "Mute microphone"
                        : voice === "connecting"
                        ? "Connecting voice…"
                        : "Talk to people nearby",
                icon: voice === "live" ? "mic" : "mic-off",
                active: voice === "live",
                disabled: !connected,
                onClick: () => {
                    void room?.toggleVoice();
                    canvas.current?.focus();
                },
            },
        ],
        [easel, voice, connected, room]
    );

    return (
        <Stage>
            <canvas
                ref={canvas}
                tabIndex={-1}
                aria-label={CAFE_TERRACE_TITLE}
            />
            <div ref={labels} className="labels" />
            <div
                className="mat"
                data-visible={(easel && ready) || undefined}
                aria-hidden="true"
            >
                <i />
                <i />
            </div>
            {ready && !error && (
                <p
                    className="caption"
                    data-visible={easel || undefined}
                    aria-live="polite"
                >
                    <b>Vincent van Gogh, Café Terrace at Night, 1888.</b> You
                    are standing at his easel. Click, walk (WASD or the arrows)
                    or drag to step into the painting; E sits on a free chair.
                </p>
            )}
            <p className="credit">
                Map data © OpenStreetMap contributors · Elevation © IGN
            </p>
            {!error && (
                <ExperienceShell
                    title={CAFE_TERRACE_TITLE}
                    status={status}
                    onExit={() => {
                        // From a lobby trip, the lobby takes the visitor back.
                        if (!requestLobbyDestinationBack())
                            void router.push("/?lobby=1");
                    }}
                    exitLabel="Back to the lobby"
                    actions={actions}
                />
            )}
            {!error && ready && (
                <NativeChatBox $hidden={easel} data-world-chat="cafe-terrace">
                    <LobbyChat
                        social={social}
                        roomLabel="Café Terrace"
                        spaceLabel="painting"
                        open={chatOpen}
                        onOpenChange={setChatOpen}
                        inputRef={chatInput}
                        buttonRef={chatButton}
                        hidden={easel}
                        directRequest={townsfolk.request}
                    />
                </NativeChatBox>
            )}
            {/* One loading screen for every world: the host's stars until
                the town has drawn (none on a trip: the lobby covers it). */}
            {!error && (
                <WorldStars phase={ready ? "ready" : "loading"} gated={false} />
            )}
            {error && (
                <div className="veil" role="alert">
                    <p>{error}</p>
                    <a href="/?lobby=1">Back to the lobby</a>
                </div>
            )}
        </Stage>
    );
}

const Stage = styled.main`
    position: fixed;
    inset: 0;
    overflow: hidden;
    background: ${baseTokens.color.frameCover};
    color: #fff;
    font-family: Inter, system-ui, sans-serif;
    canvas {
        width: 100%;
        height: 100%;
        display: block;
        outline: none;
        touch-action: none;
    }
    .labels {
        position: absolute;
        inset: 0;
        overflow: hidden;
        pointer-events: none;
    }
    .peer-label {
        position: absolute;
        left: 0;
        top: 0;
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 3px 9px 3px 3px;
        border-radius: 999px;
        background: rgba(8, 12, 30, 0.62);
        font: 600 12px/1 Inter, system-ui, sans-serif;
        white-space: nowrap;
        will-change: transform;
    }
    /* display: flex above would beat the hidden attribute otherwise. */
    .peer-label[hidden] {
        display: none;
    }
    .peer-label img {
        width: 18px;
        height: 18px;
        border-radius: 50%;
        object-fit: cover;
    }
    .peer-label img[hidden] {
        display: none;
    }
    .peer-label img[hidden] + span {
        padding-left: 6px;
    }
    /* On a screen wider than the canvas, a mat shows where the painting ends. */
    .mat {
        position: absolute;
        inset: 0;
        display: flex;
        justify-content: space-between;
        pointer-events: none;
        opacity: 0;
        transition: opacity 600ms ease;
    }
    .mat[data-visible] {
        opacity: 1;
    }
    .mat i {
        width: max(0px, calc((100vw - 100vh * ${PAINTING_ASPECT}) / 2));
        background: rgba(4, 7, 20, 0.5);
        box-shadow: inset 0 0 0 1px rgba(255, 221, 120, 0.22);
    }
    .caption {
        position: absolute;
        left: 50%;
        bottom: 96px;
        transform: translateX(-50%);
        width: min(440px, calc(100vw - 48px));
        margin: 0;
        padding: 10px 14px;
        border-radius: 12px;
        background: rgba(6, 10, 28, 0.66);
        backdrop-filter: blur(10px);
        font: 400 13px/1.45 Inter, system-ui, sans-serif;
        text-align: center;
        pointer-events: none;
        opacity: 0;
        transition: opacity 400ms ease;
    }
    .caption[data-visible] {
        opacity: 1;
    }
    .caption b {
        font-weight: 600;
    }
    .credit {
        position: absolute;
        right: 12px;
        bottom: 6px;
        margin: 0;
        font: 400 10px/1 Inter, system-ui, sans-serif;
        opacity: 0.5;
        pointer-events: none;
    }
    .veil {
        position: absolute;
        inset: 0;
        z-index: 20000;
        display: grid;
        place-content: center;
        gap: 10px;
        text-align: center;
        background: ${baseTokens.color.frameCover};
    }
    .veil p {
        margin: 0;
        opacity: 0.8;
        font-size: 14px;
    }
    .veil a {
        color: inherit;
    }
`;
