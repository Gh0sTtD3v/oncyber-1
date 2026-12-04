import { useEffect, useRef, useState, type RefObject } from "react";
import GameLiveService from "@api/gameLive/_api";
import { GAME_MESSAGE_PREFIX, readGameMessage } from "../contract/gameContract";
import { gameChrome } from "../interface/gameChrome";
import { LIVE_PULL_MS, liveEditingAllowed } from "./gameLive";

/** What the frame said about the last draft it was handed (runtime live.ts). */
interface LiveStatus {
    version: string;
    state: "applied" | "failed" | "rolled-back";
    ms: number;
    error?: string;
}

/**
 * Live editing on this page (docs/games/live.md): with `?live`, on a site
 * where it runs, the page asks for the signed-in account's newest draft of
 * this game every `LIVE_PULL_MS`, hands its address to the frame, which
 * swaps it in through the lifecycle, and shows how that went. A frame that
 * loads again (a reload, a crash) is handed the newest draft when it greets
 * the page.
 *
 * Returns the status pill to draw, or null when the page is not live.
 */
export function useGameLive(options: {
    game: string;
    frame: RefObject<HTMLIFrameElement>;
    fromGame(event: MessageEvent): boolean;
    signedIn: boolean;
}) {
    const { game } = options;
    const latest = useRef(options);
    latest.current = options;
    const [live, setLive] = useState(false);
    const [draft, setDraft] = useState<{ version: number; at: number } | null>(
        null
    );
    const [status, setStatus] = useState<LiveStatus | null>(null);
    const [problem, setProblem] = useState("");
    useEffect(() => {
        setLive(
            liveEditingAllowed() &&
                new URLSearchParams(window.location.search).has("live")
        );
    }, []);

    useEffect(() => {
        if (!live) return;
        let version = 0;
        let url = "";
        let stopped = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const hand = () => {
            const target = latest.current.frame.current?.contentWindow;
            if (!target || !url) return;
            // The address is the permission for this one draft; the frame
            // checks it is this site's (games/runtime/src/live.ts).
            target.postMessage(
                {
                    type: `${GAME_MESSAGE_PREFIX}live-code`,
                    version: String(version),
                    url: new URL(url, window.location.origin).href,
                },
                "*"
            );
        };
        const pull = async (after: number) => {
            if (!latest.current.signedIn) {
                setProblem("Sign in to see your live drafts");
                return;
            }
            try {
                const next = await GameLiveService.pull({ game, after });
                setProblem("");
                if (!next) return;
                setDraft({ version: next.version, at: next.at });
                if (next.url) {
                    version = next.version;
                    url = next.url;
                    hand();
                }
            } catch (error) {
                setProblem(
                    error instanceof Error ? error.message : String(error)
                );
            }
        };
        const loop = async () => {
            if (stopped) return;
            if (document.visibilityState === "visible") await pull(version);
            timer = setTimeout(loop, LIVE_PULL_MS);
        };
        loop();
        const receive = (event: MessageEvent) => {
            if (!latest.current.fromGame(event)) return;
            const kind = readGameMessage(event.data?.type, game)?.kind;
            // A frame that greets the page is a new document: it runs the
            // build, so it is handed the newest draft, at a fresh address.
            if (kind === "hello" && version) {
                const was = version;
                version = 0;
                pull(was - 1);
            }
            if (kind === "live-status") {
                const data = event.data;
                setStatus({
                    version: String(data.version ?? ""),
                    state:
                        data.state === "applied" || data.state === "rolled-back"
                            ? data.state
                            : "failed",
                    ms: Number(data.ms) || 0,
                    error:
                        typeof data.error === "string"
                            ? data.error.slice(0, 2000)
                            : undefined,
                });
            }
        };
        window.addEventListener("message", receive);
        return () => {
            stopped = true;
            clearTimeout(timer);
            window.removeEventListener("message", receive);
        };
    }, [live, game]);

    if (!live) return null;
    const failed = status && status.state !== "applied";
    const line = problem
        ? problem
        : !draft
        ? "Live: waiting for a draft"
        : status && status.version === String(draft.version)
        ? status.state === "applied"
            ? `Live: draft ${status.version} in ${status.ms} ms`
            : `Live: draft ${status.version} ${
                  status.state === "rolled-back" ? "rolled back" : "failed"
              }; the last good one runs`
        : `Live: draft ${draft.version} arriving`;
    return (
        <div
            role="status"
            aria-live="polite"
            data-game-overlay="live"
            data-game-overlay-edge="bottom"
            style={{
                position: "fixed",
                left: 16,
                bottom: 16,
                maxWidth: "min(560px, calc(100vw - 32px))",
                padding: "8px 14px",
                borderRadius: gameChrome.radius.pill,
                background: gameChrome.color.panel,
                backdropFilter: `blur(${gameChrome.blur}px)`,
                color: gameChrome.color.ink,
                font: gameChrome.font.note,
                fontFamily: gameChrome.family,
                border: `1px solid ${
                    failed || problem
                        ? gameChrome.color.error
                        : gameChrome.color.line
                }`,
                pointerEvents: "none",
                zIndex: 30,
            }}
        >
            <div>{line}</div>
            {failed && status?.error && (
                <pre
                    style={{
                        margin: "6px 0 0",
                        whiteSpace: "pre-wrap",
                        font: "inherit",
                        color: gameChrome.color.muted,
                    }}
                >
                    {status.error}
                </pre>
            )}
        </div>
    );
}
