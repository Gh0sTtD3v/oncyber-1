import { useEffect, useRef, useState, type RefObject } from "react";
import GameLiveService from "@api/gameLive/_api";
import { GAME_MESSAGE_PREFIX, readGameMessage } from "../contract/gameContract";
import { gameChrome } from "../interface/gameChrome";
import { LIVE_PULL_MS, liveEditingAllowed } from "./gameLive";
import {
    NOTICE_OPEN_MS,
    liveNotice,
    type NoticeDraft,
    type NoticeSwap,
} from "./liveNotice";

/**
 * Live editing on this page (docs/games/live.md): with `?live`, on a site
 * where it runs, the page asks for the signed-in account's newest draft of
 * this game every `LIVE_PULL_MS`, hands its address to the frame, which
 * swaps it in through the lifecycle, and shows how that went. A frame that
 * loads again (a reload, a crash) is handed the newest draft when it greets
 * the page.
 *
 * As a draft lands, a notice says what changed (the pusher's note and the
 * files) and how the swap went; the page also tells the site, so the
 * command that pushed it can say so too (`oncyber live`). A draft that ran
 * folds to one line after a few seconds; one that failed stays open with
 * its error.
 *
 * Returns the notice to draw, or null when the page is not live.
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
    const [draft, setDraft] = useState<NoticeDraft | null>(null);
    const [status, setStatus] = useState<NoticeSwap | null>(null);
    const [problem, setProblem] = useState("");
    const [folded, setFolded] = useState(false);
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
                setDraft((was) =>
                    was?.version === next.version &&
                    was.note === next.note &&
                    was.files?.join() === next.files?.join()
                        ? was
                        : {
                              version: next.version,
                              at: next.at,
                              note: next.note,
                              files: next.files,
                          }
                );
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
                const swap: NoticeSwap = {
                    version: String(data.version ?? ""),
                    state:
                        data.state === "applied" || data.state === "rolled-back"
                            ? data.state
                            : "failed",
                    ms: Math.round(Number(data.ms) || 0),
                    error:
                        typeof data.error === "string"
                            ? data.error.slice(0, 2000)
                            : undefined,
                };
                setStatus(swap);
                // The command that pushed it waits to hear (oncyber live).
                const reported = Number(swap.version);
                if (Number.isInteger(reported) && reported > 0)
                    GameLiveService.report({
                        game,
                        version: reported,
                        state: swap.state,
                        ms: swap.ms,
                        ...(swap.error ? { error: swap.error } : {}),
                    }).catch(() => {
                        // The page still says it; only the command misses it.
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

    // A new draft, or a new word on it, opens the notice again; one that
    // ran folds after a while, one that failed stays open.
    const notice = liveNotice({ draft, swap: status, problem });
    useEffect(() => {
        setFolded(false);
        if (notice.tone !== "good") return;
        const timer = setTimeout(() => setFolded(true), NOTICE_OPEN_MS);
        return () => clearTimeout(timer);
    }, [notice.title, notice.note, notice.files, notice.tone]);

    if (!live) return null;
    const open = !folded;
    const edge =
        notice.tone === "bad"
            ? gameChrome.color.error
            : notice.tone === "good"
            ? gameChrome.color.good
            : gameChrome.color.line;
    return (
        <div
            role="status"
            aria-live="polite"
            data-game-overlay="live"
            data-game-overlay-edge="bottom"
            data-live-tone={notice.tone}
            style={{
                position: "fixed",
                left: 16,
                bottom: 16,
                maxWidth: "min(420px, calc(100vw - 32px))",
                padding: open ? "10px 14px 12px" : "8px 14px",
                borderRadius: open
                    ? gameChrome.radius.panel
                    : gameChrome.radius.pill,
                background: gameChrome.color.panel,
                backdropFilter: `blur(${gameChrome.blur}px)`,
                color: gameChrome.color.ink,
                font: gameChrome.font.note,
                fontFamily: gameChrome.family,
                border: `1px solid ${edge}`,
                transition: `border-radius ${gameChrome.motion.fade}, padding ${gameChrome.motion.fade}`,
                pointerEvents: "none",
                zIndex: 30,
            }}
        >
            <div style={{ font: gameChrome.font.note }}>{notice.title}</div>
            {open && notice.note && (
                <div
                    data-live-note
                    style={{
                        marginTop: 6,
                        font: gameChrome.font.text,
                        color: gameChrome.color.ink,
                    }}
                >
                    {notice.note}
                </div>
            )}
            {open && notice.files && (
                <div
                    data-live-files
                    style={{
                        marginTop: 4,
                        color: gameChrome.color.muted,
                        overflowWrap: "anywhere",
                    }}
                >
                    Changed: {notice.files}
                </div>
            )}
            {open && notice.error && (
                <pre
                    style={{
                        margin: "6px 0 0",
                        whiteSpace: "pre-wrap",
                        font: "inherit",
                        color: gameChrome.color.muted,
                        maxHeight: 160,
                        overflow: "hidden",
                    }}
                >
                    {notice.error}
                </pre>
            )}
        </div>
    );
}
