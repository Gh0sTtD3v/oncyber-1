import { useEffect, useState, type RefObject } from "react";
import { ActionButton, GameDialog, GameScrim } from "./gameControls";
import { readLinkOffer, type LinkOffer } from "./readLinkOffer";

/**
 * A page outside Oncyber that the game offers the visitor (its `link`
 * message, readLinkOffer.ts). A game's frame cannot open windows; the page
 * asks the visitor, and the visitor's own click opens it in a new tab.
 */
export function useGameLinkOffer({
    hosts,
    fromGame,
    kindOf,
    frame,
}: {
    hosts: readonly string[] | undefined;
    fromGame: (event: MessageEvent) => boolean;
    kindOf: (event: MessageEvent) => string | undefined;
    frame: RefObject<HTMLIFrameElement | null>;
}) {
    const [offer, setOffer] = useState<LinkOffer | null>(null);
    useEffect(() => {
        if (!hosts?.length) return;
        const receive = (event: MessageEvent) => {
            if (!fromGame(event) || kindOf(event) !== "link") return;
            const next = readLinkOffer(event.data, hosts);
            if (next) setOffer(next);
        };
        window.addEventListener("message", receive);
        return () => window.removeEventListener("message", receive);
    }, [hosts?.join(" ")]);
    if (!offer) return null;
    const close = () => {
        setOffer(null);
        frame.current?.focus();
    };
    return (
        <GameScrim data-game-overlay="link-offer" onClick={close}>
            <GameDialog
                role="dialog"
                aria-modal="true"
                aria-label={`Open ${offer.host}`}
                onClick={(event) => event.stopPropagation()}
                onKeyDown={(event) => {
                    if (event.key === "Escape") close();
                }}
                style={{ width: "min(420px, 100%)", textAlign: "center" }}
            >
                <p style={{ margin: "0 0 6px", fontWeight: 500, fontSize: 20 }}>
                    Open {offer.label || offer.host}?
                </p>
                <p style={{ margin: "0 0 20px", opacity: 0.7 }}>
                    It opens {offer.host} in a new tab, outside Oncyber.
                </p>
                <div
                    style={{
                        display: "flex",
                        gap: 12,
                        justifyContent: "center",
                    }}
                >
                    <ActionButton $shape="pill" onClick={close}>
                        Stay here
                    </ActionButton>
                    <ActionButton
                        as="a"
                        $variant="white"
                        $shape="pill"
                        href={offer.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        autoFocus
                        onClick={close}
                    >
                        Open {offer.host} ↗
                    </ActionButton>
                </div>
            </GameDialog>
        </GameScrim>
    );
}
