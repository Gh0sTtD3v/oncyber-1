import { useEffect, useId, useRef, useState, type RefObject } from "react";
import styled from "styled-components";
import GameLiveService from "@api/gameLive/_api";
import { GAME_MESSAGE_PREFIX, readGameMessage } from "../contract/gameContract";
import { gameChrome } from "../interface/gameChrome";
import { GameChip, GameGlass } from "../interface/gameControls";
import { LIVE_PULL_MS, liveEditingAllowed, liveWhere } from "./gameLive";
import {
    liveNotice,
    noticeOpenMs,
    noticeOpens,
    type NoticeDraft,
    type NoticeSwap,
} from "./liveNotice";

/**
 * Live editing on this page (docs/games/live.md): on a site where it runs
 * (a preview or a development server), for a signed-in visitor, the page asks for the signed-in account's newest draft of
 * this game every `LIVE_PULL_MS`, hands its address to the frame, which
 * swaps it in through the lifecycle, and shows how that went. A frame that
 * loads again (a reload, a crash) is handed the newest draft when it greets
 * the page.
 *
 * A chip in the page's band always says which draft runs. As a draft lands
 * a card opens beside it with what changed (the pusher's note and the
 * files) and how the swap went, then folds away; pressing the chip opens
 * it again. The page also tells the site, so the command that pushed the
 * draft can say so too (`oncyber live`).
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
    // On a site where it runs, a signed-in owner's page follows their
    // drafts by itself. `?live` only matters to ask for it signed out
    // (the page then says to sign in) or to show the chip before a draft.
    const [site, setSite] = useState({ allowed: false, asked: false });
    const live = site.allowed && (site.asked || options.signedIn);
    const [draft, setDraft] = useState<NoticeDraft | null>(null);
    const [status, setStatus] = useState<NoticeSwap | null>(null);
    const [problem, setProblem] = useState("");
    useEffect(() => {
        setSite({
            allowed: liveEditingAllowed(),
            asked: new URLSearchParams(window.location.search).has("live"),
        });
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
                // Not this account's game: a visitor's page stays quiet.
                if (!site.asked) {
                    stopped = true;
                    return;
                }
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
                        // Where in the draft: the pusher's tool names the
                        // file and line from its source map.
                        ...(liveWhere(data.where)
                            ? { where: liveWhere(data.where) }
                            : {}),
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
    }, [live, site.asked, game]);

    // News of a draft opens the card; it folds by itself after a while, so
    // nothing stays over the game. The chip opens and folds it too.
    const notice = liveNotice({ draft, swap: status, problem });
    const [open, setOpen] = useState(false);
    const folding = useRef<ReturnType<typeof setTimeout>>();
    const cardId = useId();
    useEffect(() => {
        if (!noticeOpens(notice)) {
            setOpen(false);
            return;
        }
        setOpen(true);
        folding.current = setTimeout(
            () => setOpen(false),
            noticeOpenMs(notice)
        );
        return () => clearTimeout(folding.current);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [notice.title, notice.note, notice.files, notice.error, notice.tone]);

    // Unasked, nothing shows until the owner has pushed a draft.
    if (!live || (!site.asked && !draft)) return null;
    const dot =
        notice.tone === "bad"
            ? gameChrome.color.error
            : notice.tone === "good"
            ? gameChrome.color.good
            : gameChrome.color.muted;
    return (
        <>
            <LiveChip
                data-live-tone={notice.tone}
                aria-expanded={open}
                aria-controls={cardId}
                title={notice.title}
                onClick={(event) => {
                    // The visitor's own choice now: no timer folds it.
                    clearTimeout(folding.current);
                    setOpen((was) => !was);
                    // A press with a pointer leaves the keys with the game.
                    if (event.detail > 0) latest.current.frame.current?.focus();
                }}
            >
                <span
                    aria-hidden
                    style={{
                        flex: "none",
                        width: 8,
                        height: 8,
                        borderRadius: gameChrome.radius.pill,
                        background: dot,
                    }}
                />
                <span data-live-title>{notice.title}</span>
            </LiveChip>
            <div id={cardId} role="status" aria-live="polite">
                {open && (
                    <LiveCard data-live-card data-live-tone={notice.tone}>
                        {notice.note && (
                            <div
                                data-live-note
                                style={{
                                    font: gameChrome.font.text,
                                    color: gameChrome.color.ink,
                                }}
                            >
                                {notice.note}
                            </div>
                        )}
                        {notice.files && (
                            <div data-live-files>Changed: {notice.files}</div>
                        )}
                        {notice.error && (
                            <pre
                                data-live-error
                                style={{
                                    margin: 0,
                                    whiteSpace: "pre-wrap",
                                    font: "inherit",
                                    maxHeight: 160,
                                    overflow: "hidden",
                                }}
                            >
                                {notice.error}
                            </pre>
                        )}
                        {notice.hint && <div data-live-hint>{notice.hint}</div>}
                    </LiveCard>
                )}
            </div>
        </>
    );
}

const GAP = 8;

// The dock spans the bottom on phones. Put the draft under the header there.
const LIVE_CHIP = { right: 12, bottom: 10, phoneTop: 72 };
const LiveChip = styled(GameChip)`
    position: fixed;
    right: ${LIVE_CHIP.right}px;
    bottom: ${LIVE_CHIP.bottom}px;
    z-index: 30;
    display: flex;
    align-items: center;
    gap: 6px;
    max-width: min(340px, calc(100vw - ${LIVE_CHIP.right * 2}px));
    [data-live-title] {
        overflow: hidden;
        text-overflow: ellipsis;
    }
    @media (max-width: 680px) {
        top: calc(env(safe-area-inset-top) + ${LIVE_CHIP.phoneTop}px);
        right: auto;
        bottom: auto;
        left: ${LIVE_CHIP.right}px;
    }
`;

/**
 * The card: the lobby's glass, opening from the chip over the game for as
 * long as it has news. It is its developer's own, seen by nobody else, and
 * reserves no band of the game: neither it nor the chip carries
 * `data-game-overlay`, so a draft landing never moves the HUD it may be
 * about. Nothing in it is pressed, and the game under it still is.
 */
const LiveCard = styled(GameGlass)`
    position: fixed;
    right: ${LIVE_CHIP.right}px;
    bottom: ${LIVE_CHIP.bottom + 28 + GAP}px;
    z-index: 30;
    box-sizing: border-box;
    display: grid;
    gap: 4px;
    max-width: min(380px, calc(100vw - ${LIVE_CHIP.right * 2}px));
    padding: 10px 14px 12px;
    border-radius: ${gameChrome.radius.panel}px;
    font: ${gameChrome.font.note};
    color: ${gameChrome.color.muted};
    overflow-wrap: anywhere;
    pointer-events: none;
    @media (max-width: 680px) {
        top: calc(
            env(safe-area-inset-top) + ${LIVE_CHIP.phoneTop + 28 + GAP}px
        );
        right: ${LIVE_CHIP.right}px;
        bottom: auto;
        left: ${LIVE_CHIP.right}px;
        max-width: none;
    }
`;
