import { useEffect, useState } from "react";
import styled from "styled-components";
import {
    actionButton,
    outlineAction,
    blueAction,
    pillAction,
} from "@styles/brand";
import api from "@api/gamePublish/_api";
import type { MyGame } from "./model";

type History = Awaited<ReturnType<typeof api.versions>>;
type Update = "republish" | "pin" | "unpin" | "promote" | "rollback";

export default function Versions({
    games,
    close,
}: {
    games: MyGame[];
    close: () => void;
}) {
    const [selected, setSelected] = useState(games[0].id);
    const game = games.find((g) => g.id === selected) ?? games[0];
    return (
        <Library aria-label="Game versions">
            <header>
                <Button autoFocus onClick={close}>
                    ← My games
                </Button>
                <h1>Versions</h1>
            </header>
            {games.length > 1 && (
                <nav aria-label="Choose game">
                    {games.map((g) => (
                        <Button
                            key={g.id}
                            aria-pressed={game.id === g.id}
                            onClick={() => setSelected(g.id)}
                        >
                            {g.title}
                        </Button>
                    ))}
                </nav>
            )}
            <HistoryList key={game.id} game={game} />
        </Library>
    );
}
function HistoryList({ game }: { game: MyGame }) {
    const [book, setBook] = useState<History | null>(null);
    const [attempt, retry] = useState(0);
    const [error, setError] = useState(false);
    const [busy, setBusy] = useState(false);
    const [confirm, setConfirm] = useState<number | null>(null);
    const [message, setMessage] = useState("");
    useEffect(() => {
        let active = true;
        setBook(null);
        setError(false);
        setConfirm(null);
        setMessage("");
        api.versions({ id: game.id }).then(
            (value) => {
                if (active) setBook(value);
            },
            () => {
                if (active) setError(true);
            }
        );
        return () => {
            active = false;
        };
    }, [game.id, attempt]);
    async function change(action: Update, revision: number) {
        if (!book || busy) return;
        setBusy(true);
        setMessage("");
        try {
            const updated = await api.setVersion({
                id: game.id,
                generation: book.generation,
                action,
                revision,
            });
            setBook(updated);
            setMessage(
                action === "pin"
                    ? "Version protected."
                    : action === "unpin"
                    ? "Pin removed."
                    : "Live version updated to v" + updated.live + "."
            );
        } catch {
            setError(true);
        } finally {
            setConfirm(null);
            setBusy(false);
        }
    }
    if (error)
        return (
            <p role="alert">
                Couldn’t confirm the latest versions.{" "}
                <Button onClick={() => retry((n) => n + 1)}>
                    Refresh history
                </Button>
            </p>
        );
    if (!book) return <p role="status">Loading versions…</p>;
    const online = book.status !== "unpublished";
    return (
        <>
            <header>
                <h2>{game.title}</h2>
                <small>
                    {online ? "Live" : "Taken down"} · v{book.live}
                </small>
            </header>
            {!book.active && (
                <p>
                    In your published project, review{" "}
                    <code>oncyber push --dry-run</code> and save a shared
                    starting point with{" "}
                    <code>oncyber push -m "Initial source"</code> before
                    branching.
                </p>
            )}
            <output aria-live="polite">{message}</output>
            <ol>
                {book.rows.map((row) => {
                    const live = row.number === book.live;
                    const heads = Object.keys(book.heads).filter(
                        (name) => book.heads[name] === row.number
                    );
                    const behind = !row.ancestors.includes(book.live);
                    const canPromote =
                        heads.length > 0 &&
                        !behind &&
                        !row.missingFeatures.length;
                    const action = !online
                        ? "republish"
                        : canPromote
                        ? "promote"
                        : "rollback";
                    const when = new Date(row.created);
                    return (
                        <li key={row.number}>
                            <div className="cover">
                                {online && row.thumbnail ? (
                                    <img
                                        alt=""
                                        loading="lazy"
                                        src={row.thumbnail}
                                    />
                                ) : (
                                    <code>v{row.number}</code>
                                )}
                            </div>
                            <div className="summary">
                                <small>
                                    v{row.number}
                                    {live && online ? " · Live" : ""}
                                    {row.pinned ? " · Pinned" : ""} ·{" "}
                                    {row.branch}
                                    {heads.length ? " · Branch tip" : ""}
                                </small>
                                <h3>{row.message}</h3>
                                <p>
                                    <time dateTime={row.created}>
                                        {when.toLocaleString()}
                                    </time>{" "}
                                    · {(row.bytes / 1048576).toFixed(1)} MiB ·{" "}
                                    {row.source
                                        ? "Private source"
                                        : "Build only"}
                                </p>
                                {row.hostFeatures?.length > 0 && (
                                    <p>SDK · {row.hostFeatures.join(" · ")}</p>
                                )}
                                {!live &&
                                    heads.length > 0 &&
                                    !behind &&
                                    row.missingFeatures.length > 0 && (
                                        <p>
                                            Restore support for{" "}
                                            {row.missingFeatures.join(" and ")}{" "}
                                            before publishing.
                                        </p>
                                    )}
                                {!live &&
                                    heads.length > 0 &&
                                    behind &&
                                    row.source && (
                                        <p>
                                            To include live v{book.live}, run{" "}
                                            <code>oncyber merge live</code> on{" "}
                                            {row.branch} and push a new preview.
                                        </p>
                                    )}
                                {row.source && (
                                    <details>
                                        <summary>Restore source</summary>
                                        <code>
                                            oncyber pull {game.id} --revision v
                                            {row.number} --into {game.id}-v
                                            {row.number}
                                        </code>
                                    </details>
                                )}
                                {confirm === row.number && (
                                    <p role="alert">
                                        {online
                                            ? `Replace live v${book.live} with v${row.number} for new visits?`
                                            : `Republish v${row.number} as an unlisted game?`}{" "}
                                        Existing saves will stay in place.
                                    </p>
                                )}
                            </div>
                            <div className="controls">
                                {confirm === row.number ? (
                                    <>
                                        <Button
                                            disabled={busy}
                                            onClick={() => setConfirm(null)}
                                        >
                                            Cancel
                                        </Button>
                                        <Primary
                                            disabled={busy}
                                            onClick={() =>
                                                change(action, row.number)
                                            }
                                        >
                                            Confirm v{row.number}
                                        </Primary>
                                    </>
                                ) : (
                                    <>
                                        {online && (
                                            <Play
                                                href={row.url}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                aria-label={
                                                    "Preview version " +
                                                    row.number +
                                                    " in a new tab"
                                                }
                                            >
                                                Preview ↗
                                            </Play>
                                        )}
                                        {book.active && (
                                            <Button
                                                disabled={busy}
                                                aria-label={
                                                    (row.pinned
                                                        ? "Unpin"
                                                        : "Pin") +
                                                    " version " +
                                                    row.number
                                                }
                                                onClick={() =>
                                                    change(
                                                        row.pinned
                                                            ? "unpin"
                                                            : "pin",
                                                        row.number
                                                    )
                                                }
                                            >
                                                {row.pinned ? "Unpin" : "Pin"}
                                            </Button>
                                        )}
                                        {!online &&
                                            book.active &&
                                            (live || canPromote) && (
                                                <Button
                                                    disabled={busy}
                                                    onClick={() =>
                                                        setConfirm(row.number)
                                                    }
                                                >
                                                    Republish
                                                </Button>
                                            )}
                                        {online &&
                                            !live &&
                                            (canPromote || row.wasLive) && (
                                                <Button
                                                    disabled={busy}
                                                    onClick={() =>
                                                        setConfirm(row.number)
                                                    }
                                                >
                                                    {canPromote
                                                        ? "Make live"
                                                        : "Roll back"}
                                                </Button>
                                            )}
                                    </>
                                )}
                            </div>
                        </li>
                    );
                })}
            </ol>
        </>
    );
}
const Button = styled.button`
    ${actionButton}${outlineAction}${pillAction}
`;
const Primary = styled.button`
    ${actionButton}${blueAction}${pillAction}
`;
const Play = styled.a`
    ${actionButton}${outlineAction}${pillAction}
`;
const Library = styled.section`
    margin-inline: auto;
    width: min(100%, 1080px);
    height: 100svh;
    overflow-y: auto;
    padding: clamp(18px, 5vw, 56px);
    font: 400 14px/1.5 var(--oc-font);
    header,
    nav,
    .controls {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
    }
    header {
        justify-content: space-between;
        margin: 0 0 24px;
        gap: 14px;
    }
    nav {
        margin-bottom: 32px;
    }
    nav button[aria-pressed="true"] {
        background: var(--oc-surface);
        border-color: var(--oc-ink);
    }
    h1,
    h2,
    h3,
    p {
        margin: 0;
        overflow-wrap: anywhere;
    }
    h1,
    h3 {
        font-size: 16px;
        font-weight: 500;
    }
    h2 {
        font-size: clamp(22px, 4vw, 32px);
        font-weight: 500;
    }
    h3 {
        margin: 4px 0;
    }
    p,
    details {
        color: var(--oc-secondary);
    }
    p[role="alert"] {
        margin: 12px 0;
        color: var(--oc-ink);
    }
    summary {
        cursor: pointer;
        margin-top: 6px;
    }
    code,
    small {
        font: 400 12px/1.5 var(--oc-mono);
        overflow-wrap: anywhere;
    }
    small {
        color: var(--oc-secondary);
    }
    output:not(:empty) {
        display: block;
        margin-block: 12px;
    }
    ol {
        list-style: none;
        padding: 0;
        margin: 20px 0;
    }
    li {
        display: grid;
        grid-template-columns: minmax(94px, 18%) 1fr auto;
        align-items: center;
        gap: 18px;
        padding: 22px 0;
        border-top: 1px solid var(--oc-line);
    }
    .cover {
        align-self: start;
        aspect-ratio: 16/10;
        display: grid;
        place-items: center;
        overflow: hidden;
        border-radius: var(--oc-radius-inset);
        background: var(--oc-surface);
        color: var(--oc-muted);
    }
    img {
        width: 100%;
        height: 100%;
        object-fit: cover;
    }
    .summary {
        min-width: 0;
    }
    @media (max-width: 820px) {
        li {
            grid-template-columns: 26% 1fr;
            gap: 12px;
        }
        .controls {
            grid-column: 1/-1;
        }
    }
`;
