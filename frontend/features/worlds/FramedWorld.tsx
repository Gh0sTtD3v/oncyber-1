import { useContext, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/router";
import { baseTokens } from "@styles/tokens";
import { UPDATE_USER_DATA, UserContext } from "@components/context/UserContext";
import { relayedRoute, savedSettings } from "./accountRelay";
import ExperienceShell from "@features/content-host/ExperienceShell";
import {
    publicPageHref,
    replaceExperienceLocation,
} from "@utils/experienceLocation";
import {
    failLobbyDestination,
    publishLobbyDestinationLocation,
} from "@utils/lobbyDestinationBridge";
import {
    beginWorldTravel,
    finishWorldTravel,
    pendingWorldTravel,
    type WorldTravel,
} from "@utils/nativeWorldTravel";
import { TravelChat, TravelCover } from "./TravelChrome";
import styled from "styled-components";
import { phoneDockStyles } from "@features/content-host/phoneDock";
import { readLobbyTravelView } from "@features/lobby/lobbyJourneyProtocol";
import { SignInSheetContext } from "@ui/components/ConnectWallet/SignInSheetHost";
import {
    offersAiSidebar,
    setWorldScripts,
    useWorldScripts,
    WORLD_SCRIPTS_ENABLED,
} from "@features/world-scripts/store";
import type { RemoteRuntime } from "@features/world-scripts/runtimeRelay";
import type { PageScriptSpace } from "@features/world-scripts/PageWorldScripts";
import { isGated } from "./worldCover";
import { readWorldLocation, worldSpaceId } from "./worldLocation";
import {
    CONNECTION_ACTION,
    VOICE_ACTION,
    type DockAction,
    type DockConnection,
} from "./worldDock";
import type { WorldVoiceView } from "./worldVoiceHost";
import type { WorldFrame } from "./worldFrame";
import { worldSrc } from "./worldAddress";
import {
    createPageAuthority,
    type PageAuthority,
    type PageSession,
} from "./pageAuthority";
import { usePageVisitor } from "./usePageVisitor";
import { useWorldOffers } from "./useWorldOffers";
import { usePageAvatarPicker } from "@features/avatar-picker/usePageAvatarPicker";
import { AVATAR_KIND, avatarMessage } from "@features/avatar-picker/pageAvatar";
import WorldFrameView, { type WorldControls } from "./WorldFrameView";

export { WORLD_LOAD_TIMEOUT_MS } from "./WorldFrameView";

// The AI sidebar and its account calls, for a space that has world scripts
// on (features/world-scripts): the page's, like everything with a session.
const PageWorldScripts = dynamic(
    () => import("@features/world-scripts/PageWorldScripts"),
    { ssr: false }
);

/**
 * How long a trip's held frame waits for the next page to take it up, once
 * that page is showing: a page with no world to arrive in lets it go.
 */
const UNCLAIMED_TRIP_MS = 1500;

/**
 * What the page that leaves hands the page that arrives, so Oncyber's own
 * interface stays put through a trip: the dock's buttons (the next world
 * sends its own once it is in), and whether the visitor's microphone was
 * on (it comes on again in the next world's room, if its rules allow).
 */
/** How long after arriving a microphone that was on may come on again. */
const MIC_RESUME_MS = 30_000;

const carried: { dock: DockAction[]; mic: boolean } = { dock: [], mic: false };

function closeFrame(frame: unknown) {
    if (typeof ImageBitmap !== "undefined" && frame instanceof ImageBitmap)
        frame.close();
}

/** A frame the world sent (an ImageBitmap), drawn on a canvas of the page. */
function heldFrame(frame: unknown): HTMLCanvasElement | undefined {
    if (typeof ImageBitmap === "undefined" || !(frame instanceof ImageBitmap))
        return undefined;
    try {
        const canvas = document.createElement("canvas");
        canvas.width = frame.width;
        canvas.height = frame.height;
        const context = canvas.getContext("2d");
        if (!context || !canvas.width || !canvas.height) return undefined;
        context.drawImage(frame, 0, 0);
        return canvas;
    } catch {
        return undefined;
    } finally {
        frame.close();
    }
}

/**
 * A native world in a frame (docs/plans/framed-worlds.md). The page keeps
 * the account, the header and every prompt; the world is served from the
 * world host and cannot reach any of it.
 *
 * The world speaks the games contract, so the page follows its loading
 * with the code a framed game's page uses. It draws no cover over it: a
 * world has its own loading animation, and that is what the visitor sees.
 */
export default function FramedWorld({
    title,
    spaceId,
    frame,
    gate,
    scripts,
}: {
    title: string;
    spaceId: string;
    frame: WorldFrame;
    /** Whether the page's visitor is let into this space. */
    gate?: { type: string };
    /** The space, where world scripts may run on it. */
    scripts?: PageScriptSpace | null;
}) {
    const router = useRouter();
    // A trip from the world before this one arrives here: its held frame
    // stays up until this world has drawn (./WorldFrameView).
    // The page draws the cover itself (./TravelChrome), under its dock.
    const [trip, setTrip] = useState<WorldTravel | null>(() => {
        const trip = pendingWorldTravel();
        if (!trip) return null;
        trip.claimed = true;
        return trip;
    });
    useEffect(() => {
        if (!trip) return;
        let here = true;
        void trip.done.then(() => here && setTrip(null));
        return () => {
            here = false;
        };
    }, [trip]);
    const arriving = useRef(!!trip);
    arriving.current = !!trip;
    // Each attempt is a new frame.
    const [attempt, setAttempt] = useState(0);
    const [failed, setFailed] = useState(false);
    // The world drew and has since gone silent: its thread hangs or died.
    // The page, the room and voice carry on; the visitor is told.
    const [stalled, setStalled] = useState(false);
    // A link the world asks to open, a file it made: offered, and done on
    // the visitor's own click (./useWorldOffers).
    const offers = useWorldOffers();
    // Signing in is the page's: a world that wants it asks.
    // The app's one sign-in sheet (the space page has no dialogs of its own).
    const sheet = useContext(SignInSheetContext);
    const closeSignIn = useRef<(() => void) | null>(null);
    const signIn = () => {
        if (isSignedIn || closeSignIn.current || !sheet) return;
        closeSignIn.current = sheet.open({
            toggle: () => {
                closeSignIn.current = null;
            },
        });
    };
    useEffect(() => () => closeSignIn.current?.(), []);
    const { token, user, userData, isSignedIn, dispatch } =
        useContext(UserContext);
    const visitor = usePageVisitor(gate);
    // The one dock: the world's buttons, drawn here, with the page's own
    // microphone in the voice button's place (./worldDock).
    const [dock, setDock] = useState<DockAction[]>(() =>
        trip ? carried.dock : []
    );
    useEffect(() => {
        carried.dock = dock;
    }, [dock]);
    // Whether the visitor is connected and how many are here: the world
    // knows, the page shows it beside the title it draws.
    const [connection, setConnection] = useState<DockConnection | null>(null);
    const [voice, setVoice] = useState<WorldVoiceView | null>(null);
    const world = useRef<WorldControls | null>(null);
    // A microphone that was on in the world left comes on again here, once
    // this world's rules let the visitor speak; not if they don't by the
    // time the visitor has settled in (a moderator letting them speak
    // later is not a reason to open it).
    const resumeMic = useRef(trip && carried.mic ? Date.now() : 0);
    useEffect(() => {
        if (!voice) return;
        if (resumeMic.current) {
            if (Date.now() - resumeMic.current > MIC_RESUME_MS)
                resumeMic.current = 0;
            else if (
                voice.allowed &&
                voice.state !== "live" &&
                voice.state !== "connecting"
            ) {
                resumeMic.current = 0;
                world.current?.toggleVoice();
            }
            return;
        }
        carried.mic = voice.state === "live";
    }, [voice]);
    // World scripts: the script runs in the world, the sidebar is here.
    const scriptRuntime = useRef<RemoteRuntime | null>(null);
    const worldScripts = useWorldScripts();
    const restart = () => {
        setFailed(false);
        setStalled(false);
        offers.clear();
        avatars.close();
        setDock([]);
        setConnection(null);
        setAttempt((count) => count + 1);
    };
    const reload = () => {
        // After a portal the world is in a space this page did not open,
        // while the frame's address is still the first one. Opening the
        // address the bar shows makes that space the page's own (its
        // header, its session, its scripts); loading the frame again
        // would put the world back in the first under the second's name.
        if (elsewhere)
            return void router.replace(
                window.location.pathname + window.location.search
            );
        restart();
    };
    // The microphone is the page's. Once the world's rules let this visitor
    // speak, the button is the page's own; until then it is the world's
    // (asking a moderator, say), like any other button of its.
    const live = voice?.state === "live";
    const actions = dock.map((action) =>
        action.id === VOICE_ACTION && voice?.allowed
            ? {
                  id: VOICE_ACTION,
                  label: live
                      ? "Mute microphone"
                      : voice.state === "connecting"
                      ? "Connecting voice…"
                      : "Enable microphone",
                  icon: live ? "mic" : "mic-off",
                  active: live,
                  disabled: voice.state === "connecting",
                  concealed: action.concealed,
                  shortcut: action.shortcut,
                  onClick: () => world.current?.toggleVoice(),
              }
            : {
                  ...action,
                  ...(action.id === VOICE_ACTION
                      ? { icon: "mic-off", active: false }
                      : {}),
                  onClick: () => world.current?.press(action.id),
              }
    );
    // The frame is loaded at the page's address once; from then on the
    // world says where it is and the address bar follows it.
    const [src] = useState(() => worldSrc(router.asPath, frame));
    // A portal taken inside the frame: another space, named by the world,
    // whose id the page has looked up itself.
    const [elsewhere, setElsewhere] = useState<{
        pathname: string;
        title: string;
        spaceId?: string;
    } | null>(null);
    const home = useRef("");
    const follow = (href: unknown, saidTitle: unknown) => {
        const location = readWorldLocation(href, window.location.origin);
        if (!location) return;
        home.current ||= window.location.pathname;
        replaceExperienceLocation(location.href);
        // Opened from the lobby, the lobby's address bar follows too.
        publishLobbyDestinationLocation();
        if (location.pathname === home.current) return setElsewhere(null);
        const there = {
            pathname: location.pathname,
            title:
                typeof saidTitle === "string" && saidTitle.trim()
                    ? saidTitle.slice(0, 120)
                    : "Untitled world",
        };
        setElsewhere((current) =>
            current?.pathname === there.pathname ? current : there
        );
        void worldSpaceId(location.space).then((spaceId) =>
            setElsewhere((current) =>
                spaceId && current?.pathname === there.pathname
                    ? { ...current, spaceId }
                    : current
            )
        );
    };
    // What the page does for the world with its visitor's account, and
    // for which space (./pageAuthority).
    const session = useRef<PageSession>(null);
    session.current = {
        signedIn: !!isSignedIn,
        userId: user?.id || "",
        token: token || "",
        username: userData?.username,
    };
    const authority = useRef<PageAuthority>(null);
    authority.current ||= createPageAuthority(spaceId, () => session.current);
    // Changing avatar is the page's: the world asks for the picker, the
    // page shows the lobby's, saves the choice and tells the world, which
    // wears it and runs on (features/avatar-picker).
    const avatars = usePageAvatarPicker((avatar) => {
        world.current?.keepVisitor();
        world.current?.send(AVATAR_KIND, avatarMessage(avatar));
    });
    // An account call for the world. When it saved a setting (an avatar
    // chosen in the world), the page's own copy of the account follows, so
    // a world started later in this visit is handed the new one; the
    // world that made the change keeps running.
    const account = async (name: unknown, data: any) => {
        const answer: any = await authority.current.account(name, data);
        if (name !== "api" || answer?.status !== 200) return answer;
        const route = relayedRoute(
            data?.method,
            data?.url,
            window.location.origin
        );
        let body: unknown = null;
        try {
            body = JSON.parse(data?.body);
        } catch {}
        const settings =
            route?.kind === "settings"
                ? savedSettings(userData?.settings, body)
                : null;
        if (settings) {
            world.current?.keepVisitor();
            dispatch?.({ type: UPDATE_USER_DATA, payload: { settings } });
        }
        return answer;
    };
    const travel = (href: unknown, data?: any) => {
        // Only ever to a page: an address that acts when it is opened is
        // not somewhere a world sends its visitor.
        const to = publicPageHref(href, window.location.origin);
        const frame = data?.frame;
        if (!to) return closeFrame(frame);
        // Back to the space this page opened, from where a portal led:
        // the route is already this one, so the frame is what goes back.
        if (
            elsewhere &&
            new URL(to, window.location.origin).pathname === home.current
        ) {
            closeFrame(frame);
            replaceExperienceLocation(to);
            setElsewhere(null);
            return restart();
        }
        // The world played its exit and sent the pose the visitor left in
        // and its last frame: hold that frame over the trip, and the next
        // world arrives in that pose under it (utils/nativeWorldTravel), so
        // the switch of frames is never seen.
        const held = heldFrame(frame);
        const view = readLobbyTravelView(data?.view);
        const trip =
            held || view
                ? beginWorldTravel(view || undefined, undefined, {
                      covered: true,
                      cover: held,
                  })
                : null;
        if (trip) setTrip(trip);
        // A page that does not frame a world (a game) never takes the trip
        // up: it is let go once that page is showing.
        void router.push(to).then(
            (went) => {
                if (!trip) return;
                if (!went) return finishWorldTravel(trip);
                setTimeout(() => {
                    if (!trip.claimed) finishWorldTravel(trip);
                }, UNCLAIMED_TRIP_MS);
            },
            () => trip && finishWorldTravel(trip)
        );
    };
    // The AI sidebar's button is the page's own, beside the world's: for
    // an editor of this space in early access, while the world is in it.
    const scripted = WORLD_SCRIPTS_ENABLED && !!scripts && !elsewhere;
    const aiOpen = worldScripts.panelOpen;
    const more = actions.findIndex((action) => action.id === "more");
    const docked =
        scripted && offersAiSidebar(worldScripts) && actions.length
            ? [
                  ...actions.slice(0, more < 0 ? actions.length : more),
                  {
                      id: "ai",
                      label: aiOpen ? "Close AI" : "Build with AI",
                      icon: "multi-star",
                      active: aiOpen,
                      expanded: aiOpen,
                      onClick: () => setWorldScripts({ panelOpen: !aiOpen }),
                  },
                  ...(more < 0 ? [] : actions.slice(more)),
              ]
            : actions;
    return (
        <main
            data-framed-world
            style={{
                position: "fixed",
                inset: 0,
                background: baseTokens.color.frame,
            }}
        >
            <WorldFrameView
                key={attempt}
                title={title}
                spaceId={spaceId}
                src={src}
                frame={frame}
                visitor={visitor}
                onFailed={() => {
                    setFailed(true);
                    // On a trip from the lobby, the lobby says so.
                    failLobbyDestination(
                        "This world didn't load.",
                        "world-load-failed"
                    );
                }}
                onLoaded={() => setFailed(false)}
                onVisitorChanged={reload}
                onLocation={follow}
                onTravel={travel}
                identify={(label) => authority.current.identify(label)}
                moderates={(label) => authority.current.moderates(label)}
                account={account}
                onDock={(actions, line) => {
                    // Until the next world is in, the dock keeps the
                    // buttons it had: a world still loading has none.
                    if (actions.length || !arriving.current) setDock(actions);
                    setConnection(line);
                }}
                onVoice={setVoice}
                onStalled={(now) => {
                    // A world script runs on the world's thread
                    // (features/world-scripts/inWorld): a world that froze
                    // while one ran is loaded again at once, and skips the
                    // script that froze it (features/world-scripts/frozen).
                    if (now && scriptRuntime.current?.busy()) {
                        scriptRuntime.current.froze();
                        return reload();
                    }
                    setStalled(now);
                }}
                onFile={offers.offerFile}
                onSignIn={signIn}
                onAvatarPicker={avatars.open}
                onScript={(kind, data) =>
                    scriptRuntime.current?.receive(kind, data)
                }
                onLink={offers.offerLink}
                gated={isGated(gate)}
                controls={world}
            />
            {trip && <TravelCover trip={trip} />}
            {trip && <TravelChat />}
            {avatars.picker}
            {scripted && (
                <PageWorldScripts
                    key={attempt}
                    space={scripts}
                    send={(kind, data) => world.current?.send(kind, data)}
                    heard={scriptRuntime}
                />
            )}
            <PhoneDock>
                <ExperienceShell
                    // The world's search panel and the page's avatar picker
                    // own the bottom of the screen, as they do unframed.
                    dockAway={
                        avatars.isOpen ||
                        dock.some(
                            (action) =>
                                action.id === "search" && action.expanded
                        )
                    }
                    title={elsewhere ? elsewhere.title : title}
                    spaceId={elsewhere ? elsewhere.spaceId : spaceId}
                    onExit={() => void router.push("/")}
                    actions={docked}
                    connection={
                        connection && !elsewhere
                            ? {
                                  state: connection.state,
                                  count: connection.count,
                                  reason: connection.reason,
                                  action: connection.action
                                      ? {
                                            label: connection.action,
                                            onClick: () =>
                                                world.current?.press(
                                                    CONNECTION_ACTION
                                                ),
                                        }
                                      : undefined,
                              }
                            : connection
                            ? {
                                  state: connection.state,
                                  count: connection.count,
                              }
                            : undefined
                    }
                    connectionState={connection?.state}
                    notice={
                        failed
                            ? {
                                  message: "This world didn't load.",
                                  onRetry: reload,
                              }
                            : stalled
                            ? {
                                  message: "This world stopped responding.",
                                  onRetry: reload,
                              }
                            : offers.offer
                            ? offers.offer
                            : voice?.error
                            ? { message: voice.error }
                            : undefined
                    }
                />
            </PhoneDock>
        </main>
    );
}

/** The dock on a phone, the same as in the lobby, a space or a game. */
const PhoneDock = styled.div`
    display: contents;
    ${phoneDockStyles}
`;
