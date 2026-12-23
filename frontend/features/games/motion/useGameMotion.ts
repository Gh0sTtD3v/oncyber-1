import { useEffect, useRef } from "react";
import { readGameMessage } from "../contract/gameContract";
import {
    kitLocomotion,
    LOBBY_MOTION_FILES,
    MOTION_SETS,
    type LobbyClips,
    type MotionSet,
} from "./lobbyClips";

/** What a game says to ask for a set of clips, and what the page answers with. */
export const MOTION_KIND = "motion";

/**
 * What the page adds to the `identity` it sends a game: it hands the
 * lobby's clips over, so the game may ask (games/runtime/src/motion.ts).
 */
export const MOTION_OFFER = { motion: true } as const;

type Fetch = (url: string) => Promise<Response>;

/**
 * The lobby's clips for one set, from the files the lobby itself loads (so
 * they are in the visitor's cache already when they came through the
 * lobby, and stay there for the next game).
 */
export async function loadLobbyMotion(
    set: MotionSet,
    fetchFile: Fetch = (url) => fetch(url)
): Promise<LobbyClips> {
    const file = async (url: string) => {
        const response = await fetchFile(url);
        if (!response.ok) throw new Error(`MOTION_HTTP_${response.status}`);
        return response;
    };
    if (set === "emotes") return (await file(LOBBY_MOTION_FILES.emotes)).json();
    const [{ decodeCC0LocomotionPack }, native, ...packs] = await Promise.all([
        import("@features/lobby/cc0LocomotionPack"),
        file(LOBBY_MOTION_FILES.native).then((r) => r.json()),
        ...LOBBY_MOTION_FILES.packs.map((url) =>
            file(url).then((r) => r.arrayBuffer())
        ),
    ]);
    return kitLocomotion(
        Object.assign(
            {},
            ...packs.map(
                (bytes) =>
                    decodeCC0LocomotionPack(bytes)
                        .clips as unknown as LobbyClips
            )
        ),
        native
    );
}

/**
 * The lobby's own animations for a game (docs/games/avatar-kit.md). A game
 * carries no copy of Oncyber's clips: it asks, and the page hands them over.
 *
 *   game -> page  `motion`  `{ set: "locomotion" | "emotes", nonce }`
 *   page -> game  `motion`  `{ set, nonce, clips }`: the clips by name, or
 *                           null when the set could not be loaded
 *
 * Each set is loaded once per visit, the first time a game asks for it.
 */
export function useGameMotion(options: {
    game: string;
    /** Vouches that a message came from the game's frame. */
    fromGame(event: MessageEvent): boolean;
    /** GamePage's way out to the game, by kind. */
    post(kind: string, data?: object): void;
    /** For tests: how a file of the site is fetched. */
    fetchFile?: Fetch;
}) {
    const latest = useRef(options);
    latest.current = options;
    const { game } = options;
    useEffect(() => {
        const loaded = new Map<MotionSet, Promise<LobbyClips | null>>();
        let disposed = false;
        const receive = (event: MessageEvent) => {
            if (!latest.current.fromGame(event)) return;
            const kind = readGameMessage(event.data?.type, game)?.kind;
            if (kind !== MOTION_KIND) return;
            const { set, nonce } = event.data;
            if (typeof nonce !== "number") return;
            const answer = (clips: LobbyClips | null) =>
                !disposed &&
                latest.current.post(MOTION_KIND, { set, nonce, clips });
            if (!MOTION_SETS.includes(set)) return void answer(null);
            let pending = loaded.get(set);
            if (!pending) {
                pending = loadLobbyMotion(set, latest.current.fetchFile).catch(
                    () => {
                        // A failed load may be asked for again.
                        loaded.delete(set);
                        return null;
                    }
                );
                loaded.set(set, pending);
            }
            void pending.then(answer);
        };
        window.addEventListener("message", receive);
        return () => {
            disposed = true;
            window.removeEventListener("message", receive);
        };
    }, [game]);
}
