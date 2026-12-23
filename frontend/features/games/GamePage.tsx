import { useContext, useEffect, useRef, useState } from "react";
import styled from "styled-components";
import { fromFrame } from "../frame/frameOrigin";
import {
    CONTENT_PERMISSIONS,
    CONTENT_SANDBOX,
} from "@features/content-host/security";
import { UserContext } from "@components/context/UserContext";
import { useRouter } from "next/router";
import { goToExperience } from "@utils/experienceNavigation";
import TravelChoiceNotice from "@features/social/TravelChoice";
import TravelAllNotice, {
    useTravelAll,
} from "@features/social/TravelAllNotice";
import {
    TRAVEL_ALL_COMMAND,
    readTravelAll,
    travelAllCommand,
} from "@features/social/travelAll";
import {
    failLobbyDestination,
    isLobbyDestination,
    lobbyDestinationPrepared,
    registerLobbyDestinationEntry,
    requestLobbyDestinationBack,
    waitForLobbyDestinationEntry,
} from "@utils/lobbyDestinationBridge";
import {
    readVisitorIdentity as readGameIdentity,
    type VisitorIdentity as GameIdentity,
} from "../frame/gameIdentity";
import { accountIdentity } from "../frame/accountIdentity";
import {
    GameRoom,
    voiceAreaName,
    type GamePose,
    type GameRoomState,
} from "./room/gameRoom";
import type { GameEntry } from "./catalog";
import { useGameCredits } from "./interface/GameCreditsPanel";
import { readGameMenu, type GameMenuItem } from "./contract/gameMenu";
import { readGameSettings, type GameSetting } from "./contract/gameSettings";
import { isGamePhoto, photoRequest } from "./interface/gamePhoto";
import { useGameDockPanels } from "./interface/useGameDockPanels";
import {
    committedFrame,
    frameBase,
    type GameFrame,
} from "./publish/gameRelease";
import {
    developmentParty,
    gameParty,
    partyRoomLabel,
    type GameParty,
} from "./room/gameParty";
import { readLobbyGroupCohort } from "@utils/lobbyGroupContext";
import {
    contractNotice,
    contractSupport,
    enterMessage,
    gameMessageTypes,
    gameName as nameForGame,
    gameTrip,
    readGameDeclaration,
    readGameMessage,
    tripKey,
    type GameDialect,
    type GameRoomMember,
} from "./contract/gameContract";
import { useWorkerTalk } from "./townsfolk/WorkerTalk";
import { VisitorSpeech } from "./social/VisitorSpeech";
import LobbySummonNotice from "@features/lobby/LobbySummonNotice";
import { useParkTravel } from "./room/useParkTravel";
import { PARK } from "./townsfolk/parkCast";
import {
    LUNA_TURN_DELAY_MS,
    LUNA_TURN_ON,
    lunaArrivalAvatar,
    lunaPickerHides,
} from "./lunaAvatars";
import { AVATAR_KIND, avatarMessage } from "@features/avatar-picker/pageAvatar";
import { useGameSocial } from "./social/useGameSocial";
import { CHAT_TEXT_MAX } from "./social/gameSocial";
import ExperienceShell from "@features/content-host/ExperienceShell";
import { phoneDockStyles } from "@features/content-host/phoneDock";
import { nativePhoneControlsQuery } from "@features/content-host/experienceChrome";
import { useMediaQuery } from "@components/hooks/useMediaQuery";
import { WorldStars } from "@features/worlds/WorldStars";
import { GAME_CHAT_ATTRIBUTE } from "./contract/gameInput";
import GameInputLayer from "./interface/GameInputLayer";
import { bridgeGameSafeArea } from "./contract/safeArea";
import { useGameDeparture } from "./room/useGameDeparture";
import { claimWorldArrival } from "./room/worldArrival";
import { readPartyLeave } from "./room/gamePartyLeave";
import { MatchBridge, matchSeatKey, type PageRoster } from "./room/gameMatch";
import { TablesBridge, tableActivity } from "./room/gameTables";
import { useGameResults } from "./results/useGameResults";
import { releaseAssetResponder } from "./loading/releaseAssets";
import { watchGameStartup } from "./loading/watchGameStartup";
import { useGameLoading } from "./loading/GameLoadingCover";
import { gamePauseHeld, useGamePause } from "./contract/gamePause";
import { useGameAudio } from "./interface/GameSound";
import { soundStore } from "./contract/gameAudio";
import { MOTION_OFFER, useGameMotion } from "./motion/useGameMotion";
import { attachSavedData, signedInAccount } from "./saved/savedDataBridge";
import { createRemoteSavedStore } from "./saved/savedDataRemote";
import { joinedParty, rememberGameParty } from "./room/gamePartyJoin";
import { useGameHealth } from "./health/gameHealth";
import { useGameAvatar } from "./interface/useGameAvatar";
import { useGameLive } from "./live/useGameLive";
import { useGameMedia } from "./media/useGameMedia";
import {
    MovementHint,
    movementHints,
    type MovementMode,
} from "./interface/MovementHint";
import { gameChrome } from "./interface/gameChrome";
import { ActionButton, GameNotice } from "./interface/gameControls";

const PEER_INTERVAL = 100;
/** How long "a moderator removed you" stays up before leaving. */
const REMOVED_NOTICE_MS = 2500;

// Per-page guest id: duplicate ids evict each other's sessions in the room.
let guestId: string;
const getGuestId = () =>
    (guestId ||= `guest-${
        globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2)
    }`);

function readPose(value: any): GamePose | null {
    const pose = {
        x: value?.x,
        y: value?.y,
        z: value?.z,
        h: value?.h,
        a: value?.a,
    };
    if (!Object.values(pose).every(Number.isFinite)) return null;
    if (
        Math.abs(pose.x) > 1e5 ||
        Math.abs(pose.z) > 1e5 ||
        Math.abs(pose.y) > 1e4
    )
        return null;
    return { ...pose, a: Math.max(0, Math.min(31, Math.round(pose.a))) };
}

/**
 * A game from public/game-builds/<id> in a sandboxed frame. The page owns identity,
 * the shared room, voice and the game's saved values; the game renders
 * everything, avatars included. Messages are `oncyber:game:<kind>` on both
 * sides (docs/games/contract.md; every kind is listed in
 * games/runtime/messages.json); a build from before that still says
 * `<id>:<kind>` and is answered the same way.
 */
export default function GamePage({
    game,
    frame: gameFrame,
}: {
    game: GameEntry;
    /** Where the frame loads from; the committed build when not given. */
    frame?: GameFrame;
}) {
    const { id: GAME, room: sharedRoom, title: gameName, crowdLabel } = game;
    const preview = gameFrame?.preview;
    const branchRoom =
        gameFrame?.source === "branch" ? gameFrame.branchRoom : undefined;
    const isolated = !!preview || !!branchRoom;
    // A branch build keeps its saves in this browser, under the branch's
    // name so the next build of the branch reads them.
    const savedNamespace = branchRoom
        ? gameFrame?.savedNamespace ?? branchRoom
        : undefined;
    const title = `${game.title} · ${game.tagline}`;
    const { userData, user, authenticated, isAnonymous, token } =
        useContext(UserContext);
    const profile = useRef({
        userData,
        user,
        authenticated,
        isAnonymous,
        token,
    });
    profile.current = { userData, user, authenticated, isAnonymous, token };
    const router = useRouter();
    // A moderator can take everyone in the room to another world.
    const travelAll = useTravelAll((destination) =>
        goToExperience(destination.href, (href) => router.push(href))
    );
    const offerTravel = useRef(travelAll.offer);
    offerTravel.current = travelAll.offer;
    const frame = useRef<HTMLIFrameElement>(null);
    const documentGeneration = useRef(0);
    const cancelPhoto = useRef<(() => void) | null>(null);
    const accountId = signedInAccount(profile.current);
    const [menuItems, setMenuItems] = useState<GameMenuItem[]>([]);
    // What the game lets a visitor set, shown under Settings in More.
    const [gameSettings, setGameSettings] = useState<GameSetting[]>([]);
    const [ready, setReady] = useState(false);
    const [movement, setMovement] = useState<MovementMode | null>(null);
    const [error, setError] = useState("");
    const [stalled, setStalled] = useState(false);
    const [identity, setIdentity] = useState<GameIdentity | null>(null);
    // A party that travelled here together plays in a room of its own,
    // with the relay on so its members can run matches between them.
    const [party, setParty] = useState<GameParty | null>(null);
    const partyRef = useRef<GameParty | null>(null);
    // A game with no room of its own still has one for chat and voice; the
    // game hears nothing of who is in it.
    const roomLabel = preview
        ? null
        : party
        ? partyRoomLabel(branchRoom ?? GAME, party.id)
        : sharedRoom ?? game.socialRoom ?? null;
    // An experience that is one place for everyone (`together`) hears who
    // is in its social room too, so visitors outside a party see each other.
    const playsInRoom = !!(party || sharedRoom || game.together);
    const relay = party ? true : game.relay;
    const [room, setRoom] = useState<GameRoom | null>(null);
    const [roomState, setRoomState] = useState<GameRoomState | null>(null);
    // The frame's origin is opaque, so no target origin can name it; the
    // message goes to this frame's window only, and carries public fields.
    // The form the game greeted with; until then both forms go out.
    const dialect = useRef<GameDialect | null>(null);
    // The one way out to the game. A message typed `<id>:<kind>` (how the
    // page's helpers name kinds) goes out in the form the game speaks, so a
    // contract game only ever hears `oncyber:game:<kind>`.
    const send = useRef((message: object, reply?: MessagePort) => {
        const target = frame.current?.contentWindow;
        if (!target) return;
        const kind = readGameMessage((message as any)?.type, GAME)?.kind;
        if (!kind) return target.postMessage(message, "*");
        for (const type of gameMessageTypes(GAME, kind, dialect.current)) {
            if (reply && dialect.current === "contract")
                target.postMessage({ ...message, type }, "*", [reply]);
            else target.postMessage({ ...message, type }, "*");
        }
    });
    const postGame = useRef((kind: string, data: object = {}) =>
        send.current({ type: `${GAME}:${kind}`, ...data })
    );
    const kindOf = (event: MessageEvent) =>
        readGameMessage(event.data?.type, GAME)?.kind;
    // The party as the game sees it: the lobby's members plus the party
    // room's facts (the visitor's room id, who has arrived, and the room's
    // roster: arrival order, the host, seats, who dropped).
    const roomFacts = useRef({
        self: "",
        arrived: [] as GameRoomMember[],
        roster: null as PageRoster | null,
    });
    const sentIdentityRef = useRef(false);
    // The avatar the visitor chose in the page's picker during this visit
    // (useGameAvatar.tsx). From then on it is the avatar of the identity
    // the page hands a game, and of the room's seat.
    const wornAvatar = useRef<string | null>(null);
    const roomNow = useRef<GameRoom | null>(null);
    const tripNow = () =>
        gameTrip(
            partyRef.current,
            partyRef.current
                ? partyRoomLabel(branchRoom ?? GAME, partyRef.current.id)
                : "",
            roomFacts.current.self,
            roomFacts.current.arrived,
            roomFacts.current.roster
        );
    const lastTrip = useRef("");
    const announceTrip = useRef((force = false) => {
        const trip = tripNow();
        if (!sentIdentityRef.current) return;
        if (!force && tripKey(trip) === lastTrip.current) return;
        lastTrip.current = tripKey(trip);
        postGame.current("party", { party: trip });
    });
    const fromGame = (event: MessageEvent) => fromFrame(event, frame.current);
    // Progress and the first frame (gameLoading.ts): a cover until the game
    // has drawn. Dock panels pause a solo game under them (gamePause.ts).
    const loading = useGameLoading(GAME, frame);
    useGamePause(GAME, frame, (message) => send.current(message));
    // Match results: validated, recorded and shown by the page.
    const results = useGameResults({
        game: GAME,
        // A registered game's results are not recorded yet, unless it is
        // one of the site's own.
        recorded: !isolated && (!game.registered || game.house === true),
        fromGame,
        send: (message) => send.current(message),
        signedIn: () =>
            Boolean(
                profile.current.authenticated &&
                    !profile.current.isAnonymous &&
                    profile.current.user?.id
            ),
        selfName: () => identity?.name,
        roster: () => roomFacts.current.roster,
        partyRoom: party && room ? room : null,
    });
    // What breaks and how fast it runs on real visits (gameHealth.ts): it
    // only listens, and times the first frame by the loading signal above.
    const roomHealth = useGameHealth(
        isolated ? null : GAME,
        frame,
        gameFrame?.release,
        ready && !error && playsInRoom
            ? party
                ? "party"
                : "social"
            : undefined
    );
    // Chat and voice are the page's: carried from the lobby, in this room.
    const social = useGameSocial({
        game: GAME,
        send,
        fromGame,
        selfName: identity?.name,
        selfAvatar: identity?.pfp,
        room,
        roomState,
    });
    // Sound (docs/games/sound.md): the page's one setting, the first
    // gesture, and the game lowered while someone else in the room talks.
    const [workerSpeaking, setWorkerSpeaking] = useState(false);
    useGameAudio({
        game: GAME,
        fromGame,
        send: (message) => send.current(message),
        speaking:
            workerSpeaking ||
            !!social.state?.talking?.some((id) => id !== room?.sessionId),
    });
    // Enter is the page's key for chat (docs/games/keys-focus.md).
    const [chatOpen, setChatOpen] = useState(false);
    // More can put the chat away, as in a space.
    const [chatShown, setChatShown] = useState(true);
    const chatInput = useRef<HTMLInputElement>(null);
    // The page's sound setting, for the dock's button.
    const [muted, setMuted] = useState(false);
    useEffect(() => {
        setMuted(soundStore().get().muted);
        return soundStore().subscribe((setting) => setMuted(setting.muted));
    }, []);
    // Every way out asks the game for its last frame first (gameDeparture.ts).
    const departure = useGameDeparture({
        game: GAME,
        frame,
        post: (kind, data) => postGame.current(kind, data),
        ready,
        room,
        inParty: !!party,
        name: identity?.name || "Someone",
    });
    const parkTravel = useParkTravel(
        GAME === PARK &&
            playsInRoom &&
            ready &&
            !preview &&
            !error &&
            !departure.leaving &&
            !travelAll.travel
            ? room
            : null,
        postGame.current
    );
    const leave = useRef(departure.leave);
    useEffect(
        () => () => cancelPhoto.current?.(),
        [GAME, gameFrame?.src, error, departure.leaving]
    );
    // Changing avatar is the page's (docs/games/avatar-kit.md): the game
    // asks for the picker, the page shows the lobby's, saves the choice
    // and tells the game, which wears it and plays on.
    const avatarPicker = useGameAvatar({
        game: GAME,
        frame,
        fromGame,
        post: (kind, data) => postGame.current(kind, data),
        allowed: () => sentIdentityRef.current && !error,
        pickerHides: GAME === PARK ? lunaPickerHides : undefined,
        onChosen: (avatarUrl) => {
            wornAvatar.current = avatarUrl;
            // Everyone else in the room sees it too.
            roomNow.current?.setAvatar(avatarUrl);
        },
    });

    // The lobby's own walk, run, jump and emotes: a game carries no copy,
    // the page hands them over when it asks (docs/games/avatar-kit.md).
    useGameMotion({
        game: GAME,
        fromGame,
        post: (kind, data) => postGame.current(kind, data),
    });

    // The visitor's camera and microphone, which the page owns and hands
    // the game while they share (docs/games/media.md).
    const media = useGameMedia({
        game,
        frame,
        fromGame,
        documentId: () => documentGeneration.current,
    });

    // Live editing (docs/games/live.md): on a development or preview site,
    // a signed-in owner's drafts of this game swap in as they push them.
    const liveStatus = useGameLive({
        game: GAME,
        frame,
        fromGame,
        signedIn: !isolated && !!accountId,
    });

    // The game keeps its HUD clear of whatever this page floats over it.
    useEffect(
        () =>
            bridgeGameSafeArea(frame.current, GAME, {
                post: (kind, data) => postGame.current(kind, data),
                kindOf: (data: any) => readGameMessage(data?.type, GAME)?.kind,
            }),
        []
    );

    // Lifecycle and identity: the game says hello, gets the identity, then says ready.
    useEffect(() => {
        let disposed = false;
        let greeted = false;
        let sentIdentity = false;
        let sentEnter = false;
        // What a contract game declared in hello; null waits as before.
        let walkable: boolean | null = null;
        let prepared = false;
        let failed = false;
        let contractReported = false;
        let approved: GameIdentity | null = null;
        const inJourney = isLobbyDestination();
        // Arriving from another world (a gallery's search, a portal): the
        // trip's last frame covers the page (utils/nativeWorldTravel.ts)
        // and its view is the one the visitor crouched in. The game is
        // staged in that view under the cover, exactly as the lobby stages
        // it, and the cover lifts on the game standing them up.
        const worldTrip = claimWorldArrival(inJourney);
        const onTrip = inJourney || !!worldTrip;
        let revealed = !onTrip;
        let announcedEntry = false;
        let hints: ReturnType<typeof movementHints> | undefined;
        let focusFrame = 0;
        const entryLifetime = new AbortController();
        const asset = releaseAssetResponder(
            GAME,
            gameFrame,
            entryLifetime.signal
        );
        const post = postGame.current;
        const announceParty = (next: GameParty | null) => {
            if (preview) return;
            partyRef.current = next;
            setParty(next);
            // So the lobby can offer the way back in (gamePartyJoin.ts).
            if (next) rememberGameParty(GAME, next.id);
            announceTrip.current();
        };
        // The page's part of the lifecycle's enter() data, once per visit:
        // with the identity on a direct visit, with the lobby's final view
        // on a trip.
        const sendEnter = (view?: unknown) => {
            if (sentEnter || !sentIdentity || dialect.current === "legacy")
                return;
            sentEnter = true;
            post("enter", enterMessage(onTrip, view, tripNow()));
        };
        announceParty(
            gameParty(readLobbyGroupCohort()) ??
                joinedParty(window.location.search) ??
                developmentParty(window.location.search)
        );
        const deliverIdentity = () => {
            if (!disposed && greeted && approved && !sentIdentity) {
                sentIdentity = sentIdentityRef.current = true;
                // The name as a game gets it (gameContract.ts): the same
                // length the runtime keeps.
                post("identity", {
                    ...approved,
                    name: nameForGame(approved.name) || approved.name,
                    avatarUrl: wornAvatar.current ?? approved.avatarUrl,
                    // The lobby's clips are the page's to hand over.
                    ...MOTION_OFFER,
                });
                announceTrip.current(true);
                if (!onTrip) sendEnter();
                setIdentity(approved);
            }
        };
        const announceEntry = () => {
            if (disposed || failed || !prepared || !revealed || announcedEntry)
                return;
            announcedEntry = true;
            focusFrame = requestAnimationFrame(() => {
                focusFrame = 0;
                if (disposed || failed || entryLifetime.signal.aborted) return;
                // A page panel may already have taken focus after ready.
                if (
                    !gamePauseHeld() &&
                    document.activeElement === document.body
                )
                    frame.current?.focus();
                sendEnter();
                post("entered");
                if (GAME === PARK && LUNA_TURN_ON) turnIntoRegular();
                if (!window.matchMedia?.("(pointer: coarse)")?.matches) {
                    hints = movementHints(
                        GAME,
                        signedInAccount(profile.current),
                        setMovement
                    );
                    if (GAME === PARK) hints.show("walk");
                }
            });
        };
        // Luna Luna: a visitor who arrives as anything but one of the
        // Regulars turns into one, a moment after they are seen
        // (lunaAvatars.ts). The game plays the change with the
        // camera-collision fade where it knows `transition`.
        let regularTimer: ReturnType<typeof setTimeout> | undefined;
        const turnIntoRegular = () => {
            const regular = lunaArrivalAvatar(
                wornAvatar.current ?? approved?.avatarUrl
            );
            if (!regular) return;
            regularTimer = setTimeout(() => {
                if (disposed || failed || wornAvatar.current) return;
                wornAvatar.current = regular.url;
                roomNow.current?.setAvatar(regular.url);
                post(AVATAR_KIND, {
                    ...avatarMessage(regular),
                    transition: "collision",
                });
            }, LUNA_TURN_DELAY_MS);
        };
        const disposeGame = () => {
            if (disposed) return;
            clearTimeout(regularTimer);
            disposed = true;
            entryLifetime.abort();
            cancelAnimationFrame(focusFrame);
            post("dispose");
        };
        // Just before the lobby reveals the game it sends its final
        // third-person view. The game gets it in `enter` (`arrival` for
        // older builds), may stand the visitor in the same framing and
        // answers `arrival-ready`. Games that declared they aren't walkable
        // are revealed at once; silent ones after a short wait.
        let arrivalStaged: (() => void) | null = null;
        const stageArrival = (options: { travelView?: unknown }) =>
            new Promise<void>((resolve) => {
                const timer = setTimeout(done, 1500);
                function done() {
                    clearTimeout(timer);
                    arrivalStaged = null;
                    resolve();
                }
                arrivalStaged = done;
                const view = options?.travelView as
                    | { peers?: unknown }
                    | undefined;
                // The trip's final view carries the members the lobby showed.
                if (partyRef.current && !partyRef.current.late && view?.peers) {
                    const next = gameParty(partyRef.current.id, view.peers);
                    if (next) announceParty(next);
                }
                sendEnter(view);
                if (dialect.current !== "contract")
                    post("arrival", { view: view ?? null });
                if (dialect.current === "contract" && walkable === false)
                    done();
            });
        const unregister = registerLobbyDestinationEntry(
            async () => {},
            disposeGame,
            { prepareReveal: stageArrival, depart: departure.depart }
        );
        if (inJourney) {
            void waitForLobbyDestinationEntry(entryLifetime.signal)
                .then(() => {
                    revealed = true;
                    announceEntry();
                })
                .catch(() => {});
        }
        const fail = (message: string, code: string) => {
            failed = true;
            worldTrip?.lift(true);
            watchdog.stop();
            setStalled(false);
            setError(message);
            failLobbyDestination(message, code);
        };
        const receive = (event: MessageEvent) => {
            if (disposed) return;
            if (
                inJourney &&
                event.origin === window.location.origin &&
                event.source === window.parent &&
                event.data?.type === `${GAME}:lobby-identity`
            ) {
                const lobby = readGameIdentity(event.data);
                if (lobby && !sentIdentity) {
                    approved = lobby;
                    deliverIdentity();
                }
                return;
            }
            if (!fromGame(event)) return;
            const message = readGameMessage(event.data?.type, GAME);
            const type = message?.kind;
            if (type === "movement-hint") {
                const { mode, moved } = event.data;
                if (mode === "walk" || mode === "flight" || mode === null)
                    hints?.show(mode, moved === true);
                return;
            }
            if (
                type === "pose" &&
                GAME === PARK &&
                (event.data.a === 1 || event.data.a === 2) &&
                readPose(event.data)
            )
                hints?.walkPose();
            if (type === "release-asset") {
                void asset(event.data.path, event.ports?.[0]);
                return;
            }
            if (type === "hello" || type === "first-frame") watchdog.activity();
            else if (type === "progress") watchdog.activity(event.data.value);
            if (type === "arrival-ready") {
                arrivalStaged?.();
            } else if (type === "hello") {
                if (message.dialect === "contract") {
                    // The contract the build was made for decides whether
                    // it runs here (gameContract.ts, `contractSupport`).
                    const declared = readGameDeclaration(event.data);
                    const support = contractSupport(declared.contract);
                    if (frame.current) {
                        frame.current.dataset.contract = `${declared.contract}`;
                        frame.current.dataset.contractSupport = support;
                    }
                    if (support !== "current" && !contractReported) {
                        contractReported = true;
                        console.warn(contractNotice(GAME, declared.contract));
                    }
                    if (support === "too-old" || support === "too-new") {
                        if (!failed && !prepared)
                            fail(
                                `${gameName} was built for another version of Oncyber and can’t run here yet.`,
                                `${GAME}-contract-${support}`
                            );
                        return;
                    }
                    walkable = declared.walkable;
                }
                if (greeted && dialect.current !== message.dialect) {
                    cancelPhoto.current?.();
                    setMenuItems([]);
                    setGameSettings([]);
                }
                greeted = true;
                dialect.current = message.dialect;
                deliverIdentity();
            } else if (
                type === "park-teleport" &&
                GAME === PARK &&
                greeted &&
                !failed &&
                dialect.current === "contract" &&
                message.dialect === "contract"
            ) {
                parkTravel.setAvailable(event.data.available === true);
            } else if (
                type === "menu" &&
                greeted &&
                !failed &&
                dialect.current === "contract" &&
                message.dialect === "contract"
            ) {
                const items = readGameMenu(event.data.items);
                if (!items) return;
                if (!items.some(isGamePhoto)) cancelPhoto.current?.();
                setMenuItems(items);
                post("menu-ready", { ids: items.map(({ id }) => id) });
            } else if (
                type === "settings" &&
                greeted &&
                !failed &&
                dialect.current === "contract" &&
                message.dialect === "contract"
            ) {
                // The game's list is the truth: its values replace the
                // panel's, so a change the game refused shows as refused.
                const list = readGameSettings(event.data.settings);
                if (!list) return;
                setGameSettings(list);
                post("settings-ready", { ids: list.map(({ id }) => id) });
            } else if (type === "ready" && !prepared && !failed) {
                prepared = true;
                watchdog.stop();
                setStalled(false);
                setError("");
                setReady(true);
                lobbyDestinationPrepared();
                if (worldTrip && !revealed) {
                    // The lobby would ask for this once the game is ready.
                    void stageArrival({ travelView: worldTrip.view }).then(
                        () => {
                            if (disposed) return;
                            revealed = true;
                            worldTrip.lift();
                            announceEntry();
                        }
                    );
                } else announceEntry();
            } else if (type === "exit" && greeted) {
                leave.current();
            } else if (type === "error" && greeted && !prepared) {
                fail(
                    `${gameName} couldn’t load. It needs a browser with WebGPU or WebGL 2.`,
                    `${GAME}-load-failed`
                );
            }
        };
        window.addEventListener("message", receive);
        // The lobby may have a newer, unsaved carousel selection than the account.
        if (inJourney)
            window.parent.postMessage(
                { type: `${GAME}:identity-request` },
                window.location.origin
            );
        const fallback = setTimeout(
            async () => {
                if (disposed || approved) return;
                const next = await accountIdentity(profile.current.userData);
                if (disposed || approved) return;
                approved = next;
                deliverIdentity();
            },
            inJourney ? 250 : 0
        );
        const watchdog = watchGameStartup(
            frame.current,
            !inJourney,
            (obstacle) => {
                if (disposed || prepared || failed) return;
                const message =
                    obstacle === "checkpoint"
                        ? `A browser security check stopped ${gameName} from opening. Try again or return to the lobby.`
                        : obstacle === "unavailable"
                        ? `This version of ${gameName} is unavailable. Try again to load the latest version.`
                        : "";
                if (inJourney) {
                    fail(
                        message ||
                            `${gameName} is taking too long to load. Return to the lobby and try again.`,
                        `${GAME}-load-${obstacle ?? "timeout"}`
                    );
                    return;
                }
                // A direct visit has no lobby trip to cancel. Accept a late
                // ready from this frame until the visitor chooses to retry.
                worldTrip?.lift(true);
                setStalled(true);
                setError(
                    message || `${gameName} is taking longer than expected.`
                );
            }
        );
        return () => {
            disposeGame();
            worldTrip?.lift(true);
            clearTimeout(fallback);
            watchdog.stop();
            window.removeEventListener("message", receive);
            unregister();
        };
    }, []);

    // Saved data: the keys the game declared (docs/games/saved-data.md).
    useEffect(
        () =>
            attachSavedData({
                game: GAME,
                // A published game's keys ride on its entry; a catalogued
                // game's are the page's own list.
                published: preview ? undefined : game.saved,
                house: game.house === true,
                remote: isolated ? null : createRemoteSavedStore(),
                localNamespace: savedNamespace,
                documentId: () => documentGeneration.current,
                fromGame,
                send: (message) => send.current(message),
                account: () => signedInAccount(profile.current),
                // A party's values are kept under the trip's id: the same
                // id the game reads from the trip in `enter` and `party`.
                party: () => tripNow()?.id ?? null,
            }),
        [GAME, accountId, gameFrame?.src, savedNamespace]
    );

    // A game can ask about its tables before the room below exists (it
    // loads ahead of the visitor's identity): what it asked about is kept
    // from the start, and the room answers it on connecting.
    const askedTables = useRef(new Set<string>());
    useEffect(() => {
        const asked = askedTables.current;
        asked.clear();
        const receive = (event: MessageEvent) => {
            if (!fromGame(event) || kindOf(event) !== "table") return;
            const activity = tableActivity(event.data);
            if (activity !== null && asked.size < 16) asked.add(activity);
        };
        window.addEventListener("message", receive);
        return () => window.removeEventListener("message", receive);
    }, [GAME]);

    // One shared room per visit, joined with the identity the game shows.
    useEffect(() => {
        if (!identity || !roomLabel) return;
        const {
            user: account,
            authenticated: signedIn,
            isAnonymous: anon,
            token: session,
        } = profile.current;
        let introduced = "";
        const gameRoom = new GameRoom(
            {
                userId:
                    signedIn && !anon && account?.id
                        ? account.id
                        : getGuestId(),
                name: identity.name,
                pfp: identity.pfp,
                avatarUrl: wornAvatar.current ?? identity.avatarUrl,
                // A seat held through a drop: a party's roster, and any
                // room's matchmaking tables.
                matchKey: matchSeatKey(),
                // Lets the room name this account a moderator.
                proof:
                    signedIn && !anon && account?.id && session
                        ? session
                        : undefined,
            },
            (state) => {
                roomHealth?.current?.connection(state.status);
                setRoomState(state);
                // Relaying games need their own room id to tell packets apart.
                if (relay && state.status === "connected") {
                    const id = gameRoom.sessionId;
                    if (id && id !== introduced) {
                        introduced = id;
                        postGame.current("self", { id });
                        if (party) {
                            roomFacts.current.self = id;
                            announceTrip.current();
                        }
                    }
                }
            },
            roomLabel,
            game.peers
        );
        if (relay)
            gameRoom.onRelay(
                (from, data) =>
                    departure.relayed(from, data) ||
                    results.fromParty(data, from) ||
                    postGame.current("net", { from, data })
            );
        // A party's room also carries its roster and the match channel. The
        // roster is part of the trip: the game hears it through `party`.
        const match = party
            ? new MatchBridge((kind, data) => {
                  if (kind !== "roster") return postGame.current(kind, data);
                  roomFacts.current.roster = (data as any).roster ?? null;
                  announceTrip.current();
              })
            : null;
        // Matchmaking works in any game room, public or a party's.
        const tables = new TablesBridge((kind, data) =>
            postGame.current(kind, data)
        );
        tables.watch(askedTables.current);
        gameRoom.onRoom = (joined) => {
            match?.attach(joined);
            tables.attach(joined);
        };
        // The room passes on a moderator's commands only.
        gameRoom.onCommand = (from, command) => {
            if (command.type !== TRAVEL_ALL_COMMAND) {
                parkTravel.receive.current(gameRoom, from, command);
                return;
            }
            const sender = gameRoom.state.contacts.find(
                (contact) => contact.id === from
            );
            const travel = readTravelAll(
                command.data,
                { sessionId: from, self: gameRoom.sessionId, moderator: true },
                { name: sender?.name || "", avatar: sender?.avatar || "" },
                window.location.pathname
            );
            if (travel) offerTravel.current(travel);
        };
        roomNow.current = gameRoom;
        setRoom(gameRoom);
        void gameRoom.connect();
        const receive = (event: MessageEvent) => {
            if (!fromGame(event)) return;
            const kind = kindOf(event);
            if (match && kind === "match") {
                match.send(event.data);
                return;
            }
            if (match && kind === "physics") {
                match.physics(event.data);
                return;
            }
            if (kind === "table") {
                tables.request(event.data);
                return;
            }
            if (kind === "table-data") {
                tables.data(event.data);
                return;
            }
            if (relay && kind === "net") {
                // Party notices are the page's to send, not the game's.
                if (!readPartyLeave(event.data.data))
                    gameRoom.relay(event.data.data);
                return;
            }
            if (kind !== "pose") return;
            const pose = readPose(event.data);
            if (pose) gameRoom.setPose(pose);
        };
        window.addEventListener("message", receive);
        // Deliver motion on the patch that carries it. Keep a heartbeat
        // for voice and roster changes even when the room is standing still.
        let lastSample = -Infinity;
        const publishPeers = () => {
            lastSample = performance.now();
            const players = gameRoom.samplePeers();
            roomHealth?.current?.sample(players, gameRoom.state.players);
            if (playsInRoom) postGame.current("peers", { players });
            // In a party's room, the roster is who has arrived.
            if (party) {
                roomFacts.current.arrived = gameRoom.arrived;
                announceTrip.current();
            }
        };
        if (playsInRoom) gameRoom.onPatch = publishPeers;
        const timer = setInterval(() => {
            if (performance.now() - lastSample >= PEER_INTERVAL - 5)
                publishPeers();
        }, PEER_INTERVAL);
        return () => {
            roomHealth?.current?.reset();
            gameRoom.onPatch = null;
            clearInterval(timer);
            window.removeEventListener("message", receive);
            postGame.current("peers", { players: [] });
            roomFacts.current = { self: "", arrived: [], roster: null };
            if (roomNow.current === gameRoom) roomNow.current = null;
            setRoom(null);
            setRoomState(null);
            void gameRoom.close();
        };
    }, [identity, roomLabel, relay, playsInRoom]);

    // Removed by a moderator: say so, then back to where they came from.
    const removed = !!roomState?.removed;
    useEffect(() => {
        if (!removed) return;
        const timer = setTimeout(() => leave.current(), REMOVED_NOTICE_MS);
        return () => clearTimeout(timer);
    }, [removed]);
    const voiceLive = roomState?.voiceState === "live";
    const connected = roomState?.status === "connected";
    const voiceConnecting = roomState?.voiceState === "connecting";
    const canCancel = voiceConnecting && !!roomState?.voiceError;
    const micStatus =
        voiceConnecting || (voiceLive && !!roomState?.voiceError)
            ? ("pending" as const)
            : voiceLive
            ? ("live" as const)
            : ("off" as const);
    // The voice area the visitor is in, beside the head count.
    const areaName = roomState?.voiceArea
        ? voiceAreaName(roomState.voiceArea.id)
        : "";
    const areaLabel = areaName
        ? ` · ${areaName} (${roomState.voiceArea.count})`
        : "";
    const backToGame = () => frame.current?.focus();
    // On a phone the chat is a dock button already (ExperienceShell).
    const phone = useMediaQuery(nativePhoneControlsQuery);
    const credits = useGameCredits({
        game: ready && !error ? GAME : undefined,
        title: game.title,
        base: frameBase(GAME, gameFrame),
        onClose: backToGame,
    });
    const dockPanels = useGameDockPanels({
        users: roomLabel
            ? {
                  status: roomState?.status ?? "connecting",
                  self: {
                      id: room?.sessionId ?? "",
                      name: identity?.name || "Guest",
                      avatar: identity?.pfp || "",
                  },
                  contacts: roomState?.contacts ?? [],
                  goTo: parkTravel.goTo,
                  talking: social.state?.talking ?? [],
                  // Only once the room plans voice; older rooms connect everyone.
                  hearing: roomState?.voiceHeard
                      ? { people: roomState.voiceHeard, area: areaName }
                      : null,
                  moderation:
                      room && roomState?.moderator
                          ? {
                                summonAll: parkTravel.summonAll,
                                mute: (id) => room.mute(id),
                                remove: (id) => room.remove(id),
                                travelAll: (destination) =>
                                    room.broadcast(
                                        travelAllCommand(destination)
                                    ),
                            }
                          : null,
              }
            : undefined,
        menu: {
            items: menuItems,
            select: (id) => {
                if (
                    id !== "photo" ||
                    !menuItems.some(isGamePhoto) ||
                    dialect.current !== "contract" ||
                    typeof MessageChannel === "undefined" ||
                    typeof ImageBitmap === "undefined"
                )
                    return postGame.current("menu-action", { id });
                if (
                    !ready ||
                    error ||
                    departure.leaving ||
                    !frame.current?.contentWindow
                )
                    return;
                cancelPhoto.current?.();
                const request = photoRequest(gameName);
                cancelPhoto.current = request.cancel;
                try {
                    send.current(
                        { type: GAME + ":menu-action", id },
                        request.reply
                    );
                } catch {
                    request.cancel();
                    postGame.current("menu-action", { id });
                }
            },
        },
        settings: {
            items: gameSettings,
            change: (id, value) => {
                // Show it at once; the game applies it and may answer
                // with its own list.
                setGameSettings((list) =>
                    list.map((setting) =>
                        setting.id === id
                            ? ({ ...setting, value } as GameSetting)
                            : setting
                    )
                );
                postGame.current("setting-change", { id, value });
            },
        },
        onCredits: credits.show,
        chat:
            ready && !error && roomLabel && !phone
                ? { shown: chatShown, setShown: setChatShown }
                : undefined,
        onClosed: backToGame,
        gameId: game.id,
    });
    // The dock, as a space has it (features/content-host/ExperienceShell):
    // the page's own buttons over every game.
    const actions = [
        ...(roomLabel
            ? [
                  {
                      id: "voice",
                      micStatus,
                      label: canCancel
                          ? "Cancel microphone reconnect"
                          : voiceLive
                          ? "Mute microphone"
                          : voiceConnecting
                          ? "Connecting voice…"
                          : "Enable microphone",
                      icon: voiceLive ? "mic" : "mic-off",
                      active: voiceLive,
                      shortcut: "KeyM",
                      disabled:
                          !room ||
                          (!canCancel && (!connected || voiceConnecting)),
                      onClick: () => {
                          void room?.toggleVoice();
                          backToGame();
                      },
                  },
              ]
            : []),
        {
            id: "avatar",
            label: "Avatars",
            icon: "user",
            onClick: () => {
                document.exitPointerLock?.();
                avatarPicker.open();
            },
        },
        {
            id: "sound",
            label: muted ? "Turn sound on" : "Turn sound off",
            icon: muted ? "volume-x" : "volume-2",
            active: !muted,
            onClick: () => {
                soundStore().set({ muted: !muted });
                backToGame();
            },
        },
        // Search worlds and More, as a space has them.
        ...dockPanels.actions,
    ];
    const chatHidden =
        (!chatShown && !phone) || !!dockPanels.panel || avatarPicker.isOpen;
    useEffect(() => {
        if (chatHidden) setChatOpen(false);
    }, [chatHidden]);
    const staff = useWorkerTalk({
        active:
            !preview && GAME === PARK && ready && !error && !departure.leaving,
        account: accountId || undefined,
        name: identity?.name,
        avatar: identity?.pfp,
        blocked: !!dockPanels.panel || avatarPicker.isOpen || !!credits.panel,
        fromGame,
        post: postGame.current,
        roomMic: voiceLive,
        speaking: setWorkerSpeaking,
        conversation: social.conversation,
        chatOpen: chatOpen && !chatHidden,
        showChat: () => setChatShown(true),
    });
    const chat =
        ready && !error && (roomLabel || GAME === PARK)
            ? {
                  social: staff.social,
                  directRequest: staff.directRequest,
                  onDirectChange:
                      GAME === PARK ? staff.onDirectChange : undefined,
                  open: chatOpen && !chatHidden,
                  onOpenChange: setChatOpen,
                  hidden: chatHidden,
                  spaceLabel: party ? "party" : "game",
                  maxMessageLength: CHAT_TEXT_MAX,
                  // The game already shows voice activity on avatar badges.
                  notices: (
                      <>
                          <TravelChoiceNotice />
                          {staff.notice}
                      </>
                  ),
                  inputRef: chatInput,
                  inputAttributes: { [GAME_CHAT_ATTRIBUTE]: "" },
                  returnFocusRef: frame,
              }
            : undefined;

    return (
        <main
            style={{
                position: "fixed",
                inset: 0,
                background: gameChrome.color.frame,
                color: gameChrome.color.ink,
            }}
        >
            {preview && (
                <span
                    role="status"
                    style={{
                        position: "absolute",
                        zIndex: 1,
                        top: "1rem",
                        left: "50%",
                        transform: "translateX(-50%)",
                        color: gameChrome.color.ink,
                        background: gameChrome.color.frame,
                        padding: "0.4em 0.8em",
                        borderRadius: "1em",
                        pointerEvents: "none",
                    }}
                >
                    Preview · v{preview}
                </span>
            )}
            <iframe
                ref={frame}
                src={gameFrame?.src ?? committedFrame(GAME).src}
                data-release={gameFrame?.release ?? undefined}
                title={title}
                sandbox={CONTENT_SANDBOX}
                onLoad={() => {
                    cancelPhoto.current?.();
                    if (documentGeneration.current++ && GAME === PARK) {
                        parkTravel.setAvailable(false);
                        postGame.current("park-teleport", { probe: true });
                    }
                }}
                referrerPolicy="no-referrer"
                allow={`${CONTENT_PERMISSIONS}; gamepad *`}
                {...({ credentialless: "" } as any)}
                style={{
                    width: "100%",
                    height: "100%",
                    border: 0,
                    display: "block",
                }}
            />
            {/* One loading screen for every world, a game's too: the
                host's stars until it has drawn. */}
            {!error && (
                <WorldStars
                    phase={loading.phase === "loading" ? "loading" : "ready"}
                    gated={false}
                />
            )}
            {movement &&
                !error &&
                !departure.leaving &&
                !chatOpen &&
                !dockPanels.panel &&
                !avatarPicker.isOpen &&
                !credits.panel &&
                !media.prompting &&
                !results.card && <MovementHint mode={movement} />}
            {staff.node}
            {/* What visitors write, over their avatars (voice-chat.md). */}
            <VisitorSpeech
                game={GAME}
                active={ready && !error && !departure.leaving}
                messages={social.conversation.messages}
                self={room?.sessionId || ""}
                selfName={identity?.name}
                selfPhoto={identity?.pfp}
                contacts={roomState?.contacts ?? []}
                frame={frame}
                fromGame={fromGame}
                post={postGame.current}
            />
            {departure.offer}
            {!departure.leaving && (
                <PhoneDock data-dock-panel={dockPanels.panel || undefined}>
                    <ExperienceShell
                        // M comes through the game's input layer here.
                        soundKey={false}
                        // The avatar picker owns the bottom of the screen
                        // while it is open, as over a space.
                        dockAway={avatarPicker.isOpen}
                        title={gameName}
                        onExit={() => leave.current()}
                        onBack={() => leave.current()}
                        status={
                            error
                                ? "Could not load"
                                : loading.phase === "loading"
                                ? "Loading…"
                                : undefined
                        }
                        connection={
                            roomLabel
                                ? {
                                      state: connected
                                          ? "connected"
                                          : roomState?.status === "error"
                                          ? "offline"
                                          : "connecting",
                                      count: roomState?.players ?? 0,
                                      label: connected
                                          ? `${roomState.players} ${
                                                party
                                                    ? "in your party"
                                                    : crowdLabel
                                            }${areaLabel}`
                                          : undefined,
                                  }
                                : undefined
                        }
                        actions={ready && !error ? actions : []}
                        chat={chat}
                        notice={
                            removed
                                ? {
                                      message:
                                          "A moderator removed you from this world.",
                                  }
                                : parkTravel.message
                                ? { message: parkTravel.message }
                                : roomState?.voiceError && ready && !error
                                ? { message: roomState.voiceError }
                                : undefined
                        }
                    >
                        {ready && !error && dockPanels.node}
                    </ExperienceShell>
                </PhoneDock>
            )}
            {ready && !error && credits.panel}
            {parkTravel.summon && (
                <LobbySummonNotice
                    standalone
                    summon={parkTravel.summon}
                    onGo={parkTravel.go}
                    onStay={parkTravel.stay}
                />
            )}
            <TravelAllNotice
                travel={travelAll.travel}
                left={travelAll.left}
                onGo={travelAll.go}
                onStay={travelAll.stay}
            />
            {!error && (
                <GameInputLayer
                    choosingAvatar={avatarPicker.isOpen}
                    tabToChat={
                        GAME === PARK &&
                        !!chat &&
                        !chat.open &&
                        !preview &&
                        !results.card &&
                        !departure.leaving
                    }
                    panelOpen={
                        !!dockPanels.panel ||
                        !!credits.panel ||
                        media.prompting ||
                        !!parkTravel.summon
                    }
                    game={GAME}
                    frame={frame}
                    send={send.current}
                    fromGame={fromGame}
                    onChat={() => {
                        if (
                            !chat ||
                            dockPanels.panel ||
                            avatarPicker.isOpen ||
                            document.documentElement.hasAttribute(
                                "data-party-chat-open"
                            )
                        )
                            return;
                        setChatShown(true);
                        setChatOpen(true);
                    }}
                />
            )}
            {ready && !error && results.card}
            {!error && avatarPicker.node}
            {liveStatus}
            {media.node}
            {error && (
                <GameNotice role="status">
                    <p style={{ margin: 0 }}>{error}</p>
                    {stalled && (
                        <ActionButton
                            $variant="white"
                            $shape="pill"
                            onClick={() => window.location.reload()}
                        >
                            Try again
                        </ActionButton>
                    )}
                    <ActionButton
                        as="a"
                        $variant="white"
                        $shape="pill"
                        href="/?lobby=1"
                        onClick={(event) => {
                            if (requestLobbyDestinationBack())
                                event.preventDefault();
                        }}
                    >
                        Back to lobby
                    </ActionButton>
                </GameNotice>
            )}
        </main>
    );
}

/** The dock over a game, on a phone, as over a space (phoneDock.ts). */
const PhoneDock = styled.div`
    display: contents;
    ${phoneDockStyles}
    /* Search owns the bottom of the screen, as in a space. */
    &[data-dock-panel="search"] .experience-dock {
        visibility: hidden;
        pointer-events: none;
    }
`;
