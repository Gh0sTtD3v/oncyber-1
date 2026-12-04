import { useEffect, useRef, useState, type RefObject } from "react";
import type { GameEntry } from "../catalog";
import { GAME_MESSAGE_PREFIX, readGameMessage } from "../contract/gameContract";
import { holdGamePause } from "../contract/gamePause";
import { CONTROLS_PLACEMENT } from "../contract/safeArea";
import { GameControl, GameGlass } from "../interface/gameControls";
import { gameChrome } from "../interface/gameChrome";
import {
    CAMERA_FRAME_KIND,
    FACE_KIND,
    MEDIA_ASK_KIND,
    MEDIA_OFF,
    MEDIA_STATE_KIND,
    MEDIA_STOP_KIND,
    MICROPHONE_AUDIO_KIND,
    answeredStates,
    declaredMedia,
    frameSize,
    mediaPromise,
    mediaWords,
    readMediaAsk,
    refusalState,
    sharingWords,
    type MediaAsk,
    type MediaStates,
} from "./gameMedia";
import {
    faceLandmarker,
    poseLandmarker,
    readFace,
    readShoulders,
} from "./faceTracker";

/** The page's worklet that hands it the microphone's samples. */
const PCM_TAP = "/game-media/pcm-tap.js";

/**
 * The visitor's camera and microphone for a game (docs/games/media.md).
 * The page owns both: the game's frame may open neither. A game that lists
 * `page.media` asks (`media-ask`); the page asks the visitor in its own
 * panel and, while they share, hands the game camera frames
 * (`camera-frame`, an ImageBitmap), microphone samples
 * (`microphone-audio`) or, tracked here, what the face is doing (`face`,
 * faceTracker.ts: no picture), and tells it where each stands (`media`). The page
 * shows that the visitor is sharing, with Stop, the whole time; it stops
 * when the game asks (`media-stop`), when the frame loads another document, and when the
 * visitor leaves. Consent lasts the visit: a second ask in it is not asked
 * again.
 *
 * Returns what to draw: the panel, and the indicator.
 */
export function useGameMedia(options: {
    game: GameEntry;
    frame: RefObject<HTMLIFrameElement>;
    fromGame(event: MessageEvent): boolean;
    /** Grows each time the frame loads a document. */
    documentId(): number;
}) {
    const latest = useRef(options);
    latest.current = options;
    const [asking, setAsking] = useState<{
        ask: MediaAsk;
        refused: MediaStates;
    } | null>(null);
    const [states, setStates] = useState<MediaStates>(MEDIA_OFF);
    const live = useRef<{ stop(): void } | null>(null);
    const granted = useRef(false);
    const { id: game } = options.game;

    // To the frame's window only; its origin is opaque, so no target
    // origin can name it (as GamePage's send).
    const post = (kind: string, data: object, transfer: Transferable[] = []) =>
        latest.current.frame.current?.contentWindow?.postMessage(
            { type: GAME_MESSAGE_PREFIX + kind, ...data },
            "*",
            transfer
        );
    const tell = (next: MediaStates) => {
        setStates(next);
        post(MEDIA_STATE_KIND, { state: next });
    };
    const stop = () => {
        live.current?.stop();
        live.current = null;
        setAsking(null);
        tell(MEDIA_OFF);
    };
    const stopRef = useRef(stop);
    stopRef.current = stop;

    async function start(ask: MediaAsk, refused: MediaStates) {
        live.current?.stop();
        live.current = null;
        const document = latest.current.documentId();
        tell(answeredStates(ask, "asking", refused));
        let stream: MediaStream;
        try {
            stream = await navigator.mediaDevices.getUserMedia({
                video:
                    ask.camera || ask.face
                        ? {
                              width: { ideal: ask.camera?.width ?? 640 },
                              facingMode: "user",
                          }
                        : false,
                audio: ask.microphone
                    ? { echoCancellation: true, noiseSuppression: true }
                    : false,
            });
        } catch (error) {
            tell(answeredStates(ask, refusalState(error), refused));
            return;
        }
        // The frame moved on while the visitor answered.
        if (latest.current.documentId() !== document) {
            stream.getTracks().forEach((track) => track.stop());
            return;
        }
        granted.current = true;
        const stoppers: (() => void)[] = [
            () => stream.getTracks().forEach((track) => track.stop()),
        ];
        const current = () => latest.current.documentId() === document;
        let stopped = false;
        live.current = {
            stop: () => {
                stopped = true;
                stoppers.forEach((stop) => stop());
            },
        };
        if (ask.microphone) stoppers.push(await sendMicrophone(stream));
        // The visitor can end it from the browser too.
        stream
            .getTracks()
            .forEach((track) =>
                track.addEventListener("ended", () => stopRef.current())
            );
        const on = answeredStates(ask, "on", refused);
        if (ask.face) on.face = "asking";
        if (!stopped) tell(on);
        let tracker: Awaited<ReturnType<typeof faceLandmarker>> | null = null;
        let poser: Awaited<ReturnType<typeof poseLandmarker>> | null = null;
        if (ask.face) {
            try {
                tracker = await faceLandmarker();
            } catch {
                tracker = null;
            }
            // The body is extra: without it the face still runs.
            if (tracker && ask.face.body)
                poser = await poseLandmarker().catch(() => null);
            if (stopped) return;
            tell({ ...on, face: tracker ? "on" : "unavailable" });
        }
        if (ask.camera || tracker)
            stoppers.push(
                sendVideo(
                    stream,
                    ask,
                    tracker && ask.face
                        ? { tracker, poser, fps: ask.face.fps }
                        : null,
                    current
                )
            );
    }

    function sendVideo(
        stream: MediaStream,
        ask: MediaAsk,
        face: {
            tracker: Awaited<ReturnType<typeof faceLandmarker>>;
            poser: Awaited<ReturnType<typeof poseLandmarker>> | null;
            fps: number;
        } | null,
        current: () => boolean
    ) {
        const camera = ask.camera;
        const video = document.createElement("video");
        video.muted = true;
        video.playsInline = true;
        video.srcObject = stream;
        void video.play().catch(() => {});
        let busy = false;
        let last = 0;
        let lastFace = 0;
        let lastBody = 0;
        let body: ReturnType<typeof readShoulders> = null;
        let found = true;
        let stopped = false;
        const tick = async () => {
            if (stopped) return;
            const now = performance.now();
            const ready = video.readyState >= 2 && current();
            // The face first, on the page: the game gets what it says, or
            // null once when the face is lost.
            if (face && ready && now - lastFace >= 1000 / face.fps - 2) {
                // Its clock must only move forward.
                const at = Math.max(lastFace + 1, Math.round(now));
                lastFace = at;
                try {
                    const reading = readFace(
                        face.tracker.detectForVideo(video, at),
                        ask.face?.lips
                            ? {
                                  width: video.videoWidth,
                                  height: video.videoHeight,
                              }
                            : null
                    );
                    // The shoulders, at most 15 times a second: they move
                    // slower than a face, and the tracker costs as much.
                    if (face.poser && at - lastBody >= 66) {
                        lastBody = at;
                        body = readShoulders(
                            face.poser.detectForVideo(video, at)
                        );
                    }
                    if (reading && body) reading.body = body;
                    if (reading || found)
                        post(FACE_KIND, { face: reading, at: now });
                    found = !!reading;
                } catch {
                    // A frame the tracker could not read is skipped.
                }
            }
            if (
                camera &&
                !busy &&
                now - last >= 1000 / camera.fps - 2 &&
                ready
            ) {
                busy = true;
                last = now;
                try {
                    const size = frameSize(camera.width, video);
                    const frame = await createImageBitmap(video, {
                        resizeWidth: size.width,
                        resizeHeight: size.height,
                        resizeQuality: "medium",
                    });
                    if (stopped || !current()) frame.close();
                    else post(CAMERA_FRAME_KIND, { frame, at: now }, [frame]);
                } catch {
                    // A frame that could not be read is skipped.
                } finally {
                    busy = false;
                }
            }
            next();
        };
        const withFrames = video as HTMLVideoElement & {
            requestVideoFrameCallback?: (callback: () => void) => number;
        };
        let timer = 0;
        const next = () => {
            if (stopped) return;
            if (withFrames.requestVideoFrameCallback)
                withFrames.requestVideoFrameCallback(() => void tick());
            else
                timer = window.setTimeout(
                    () => void tick(),
                    1000 / Math.max(camera?.fps ?? 0, face?.fps ?? 0, 1)
                );
        };
        next();
        return () => {
            stopped = true;
            window.clearTimeout(timer);
            video.srcObject = null;
        };
    }

    async function sendMicrophone(stream: MediaStream) {
        const audio = new AudioContext();
        try {
            await audio.audioWorklet.addModule(PCM_TAP);
        } catch {
            void audio.close();
            return () => {};
        }
        const source = audio.createMediaStreamSource(stream);
        const tap = new AudioWorkletNode(audio, "oncyber-pcm-tap");
        tap.port.onmessage = (event) => {
            const samples = event.data as Float32Array;
            post(
                MICROPHONE_AUDIO_KIND,
                { samples, rate: audio.sampleRate, at: performance.now() },
                [samples.buffer]
            );
        };
        // Silent: the tap's output goes nowhere audible.
        const mute = audio.createGain();
        mute.gain.value = 0;
        source.connect(tap).connect(mute).connect(audio.destination);
        return () => {
            tap.port.onmessage = null;
            source.disconnect();
            void audio.close();
        };
    }

    useEffect(() => {
        const receive = (event: MessageEvent) => {
            if (!latest.current.fromGame(event)) return;
            const kind = readGameMessage(event.data?.type, game)?.kind;
            if (kind === MEDIA_STOP_KIND) return stopRef.current();
            if (kind !== MEDIA_ASK_KIND) return;
            const read = readMediaAsk(
                event.data,
                declaredMedia(latest.current.game)
            );
            if (!read) {
                tell({
                    camera: event.data?.camera ? "unavailable" : "off",
                    microphone:
                        event.data?.microphone === true ? "unavailable" : "off",
                    face: event.data?.face ? "unavailable" : "off",
                });
                return;
            }
            if (granted.current) void start(read.ask, read.refused);
            else {
                document.exitPointerLock?.();
                tell(answeredStates(read.ask, "asking", read.refused));
                setAsking(read);
            }
        };
        window.addEventListener("message", receive);
        return () => {
            window.removeEventListener("message", receive);
            live.current?.stop();
            live.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [game]);

    // A new document in the frame is a new game: what was shared stops.
    useEffect(() => {
        const frame = options.frame.current;
        if (!frame) return;
        const loaded = () => {
            if (!live.current && !asking) return;
            live.current?.stop();
            live.current = null;
            setAsking(null);
            setStates(MEDIA_OFF);
        };
        frame.addEventListener("load", loaded);
        return () => frame.removeEventListener("load", loaded);
    });

    // The panel holds the game's pause, as every panel over a game does.
    useEffect(() => {
        if (!asking) return;
        const resume = holdGamePause();
        return () => {
            resume();
            latest.current.frame.current?.focus();
        };
    }, [asking]);

    const sharing = sharingWords(states);
    const panel = asking ? (
        <GameGlass
            role="dialog"
            aria-labelledby="game-media-title"
            style={{
                position: "fixed",
                left: "50%",
                top: "50%",
                transform: "translate(-50%, -50%)",
                zIndex: 40,
                width: "min(360px, calc(100vw - 32px))",
                padding: 20,
                borderRadius: gameChrome.radius.panel,
                display: "flex",
                flexDirection: "column",
                gap: 12,
            }}
        >
            <div id="game-media-title" style={{ font: gameChrome.font.title }}>
                {options.game.title} would like to use {mediaWords(asking.ask)}
            </div>
            <div
                style={{
                    font: gameChrome.font.note,
                    color: gameChrome.color.muted,
                }}
            >
                {mediaPromise(asking.ask)} The page shows when it is on, and you
                can stop it at any time.
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "end" }}>
                <GameControl
                    onClick={() => {
                        setAsking(null);
                        tell(
                            answeredStates(asking.ask, "denied", asking.refused)
                        );
                    }}
                >
                    Not now
                </GameControl>
                <GameControl
                    autoFocus
                    onClick={() => {
                        const { ask, refused } = asking;
                        setAsking(null);
                        void start(ask, refused);
                    }}
                >
                    Allow
                </GameControl>
            </div>
        </GameGlass>
    ) : null;
    const indicator = sharing ? (
        <GameGlass
            role="status"
            data-game-overlay="media"
            data-game-overlay-edge="top"
            style={{
                position: "fixed",
                // Under the page's header, where its own controls start.
                top: CONTROLS_PLACEMENT.top,
                left: "50%",
                transform: "translateX(-50%)",
                zIndex: 30,
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "4px 4px 4px 14px",
                borderRadius: gameChrome.radius.pill,
            }}
        >
            <span
                aria-hidden
                style={{
                    width: 8,
                    height: 8,
                    borderRadius: gameChrome.radius.pill,
                    background: gameChrome.color.error,
                }}
            />
            <span>{sharing}</span>
            <GameControl onClick={() => stopRef.current()}>Stop</GameControl>
        </GameGlass>
    ) : null;
    return {
        node: (
            <>
                {panel}
                {indicator}
            </>
        ),
        states,
    };
}
