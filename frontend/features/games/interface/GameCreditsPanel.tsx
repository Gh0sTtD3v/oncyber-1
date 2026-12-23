import { useEffect, useRef, useState } from "react";
import {
    groupGameCredits,
    loadGameCredits,
    type GameCredits as Credits,
} from "./gameCredits";
import { gameChrome } from "./gameChrome";
import { ActionButton, GameDialog, GameLink, GameScrim } from "./gameControls";

const FONT = gameChrome.family;

/** The page owns both the Credits row in More and its published sources. */
export function useGameCredits({
    game,
    title,
    base,
    onClose,
}: {
    game?: string;
    title: string;
    /** The folder the game's frame loads from; the committed build's when not given. */
    base?: string;
    /** Called when the panel closes, e.g. to give the game its focus back. */
    onClose?: () => void;
}) {
    const [credits, setCredits] = useState<Credits | null>(null);
    const [open, setOpen] = useState(false);
    const closeButton = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        setOpen(false);
        setCredits(null);
        if (!game) return;
        const controller = new AbortController();
        void loadGameCredits(game, controller.signal, undefined, base).then(
            (loaded) => {
                if (!controller.signal.aborted) setCredits(loaded);
            }
        );
        return () => controller.abort();
    }, [game, base]);

    const close = () => {
        setOpen(false);
        onClose?.();
    };

    useEffect(() => {
        if (!open) return;
        closeButton.current?.focus();
        // Close this panel before another surface consumes Escape.
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            event.stopPropagation();
            close();
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    const show = credits?.credits.length ? () => setOpen(true) : undefined;
    if (!open || !credits) return { show, panel: null };
    const groups = groupGameCredits(credits.credits);

    return {
        show,
        panel: (
            <GameScrim
                // Covers the frame, so it reserves no band.
                data-game-overlay="credits-panel"
                onClick={close}
            >
                <GameDialog
                    role="dialog"
                    aria-modal="true"
                    aria-label={`Credits for ${title}`}
                    onClick={(event) => event.stopPropagation()}
                    onKeyDown={(event) => {
                        if (event.key !== "Tab") return;
                        const controls =
                            event.currentTarget.querySelectorAll<HTMLElement>(
                                "button, a[href]"
                            );
                        const first = controls[0];
                        const last = controls[controls.length - 1];
                        if (event.target === (event.shiftKey ? first : last)) {
                            event.preventDefault();
                            (event.shiftKey ? last : first).focus();
                        }
                    }}
                >
                    <header
                        style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 12,
                        }}
                    >
                        <h2
                            style={{
                                margin: 0,
                                font: `${gameChrome.weight.medium} 18px/1.2 ${FONT}`,
                            }}
                        >
                            Credits · {title}
                        </h2>
                        <ActionButton
                            ref={closeButton}
                            $shape="pill"
                            onClick={close}
                        >
                            Close
                        </ActionButton>
                    </header>
                    {groups.map((group) => (
                        <div key={group.kind}>
                            <h3
                                style={{
                                    margin: "20px 0 6px",
                                    font: `${gameChrome.weight.medium} ${gameChrome.size.xs}px/1 ${FONT}`,
                                    letterSpacing: "0.08em",
                                    textTransform: "uppercase",
                                    opacity: 0.6,
                                }}
                            >
                                {group.label}
                            </h3>
                            <ul
                                style={{
                                    margin: 0,
                                    padding: 0,
                                    listStyle: "none",
                                }}
                            >
                                {group.credits.map((credit) => (
                                    <li
                                        key={`${credit.title}:${credit.author}`}
                                        style={{ padding: "6px 0" }}
                                    >
                                        <div>
                                            {credit.source ? (
                                                <GameLink
                                                    href={credit.source}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    style={{
                                                        fontWeight:
                                                            gameChrome.weight
                                                                .medium,
                                                    }}
                                                >
                                                    {credit.title}
                                                </GameLink>
                                            ) : (
                                                <strong>{credit.title}</strong>
                                            )}
                                            {credit.author &&
                                                ` by ${credit.author}`}
                                        </div>
                                        <div style={{ opacity: 0.75 }}>
                                            {credit.licenseHref ? (
                                                <GameLink
                                                    href={credit.licenseHref}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                >
                                                    {credit.licenseName}
                                                </GameLink>
                                            ) : (
                                                credit.licenseName
                                            )}
                                            {!credit.confirmed &&
                                                " (used under its own terms)"}
                                        </div>
                                        {credit.note && (
                                            <div style={{ opacity: 0.55 }}>
                                                {credit.note}
                                            </div>
                                        )}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    ))}
                </GameDialog>
            </GameScrim>
        ),
    };
}
