import { holdArtworkPresentation } from "./artworkPresentation";
import type { LobbyTravelView } from "@features/lobby/lobbyJourneyProtocol";
export const WORLD_TRAVEL_READY = "oncyber:world-travel-ready";
export type WorldTravel = {
    view?: LobbyTravelView;
    /**
     * The departure's last frame, for a page that draws its own cover
     * (a framed world's page keeps its dock and chat above it).
     */
    cover?: HTMLCanvasElement;
    ready: boolean;
    claimed: boolean;
    finish(): void;
    /** Settles once the trip is over, arrived or not. */
    done: Promise<void>;
};
// A GPU drawing buffer may be cleared after presentation. Capture synchronously
// with the final render, before routing tears down the source canvas.
const departureFrames = new WeakMap<LobbyTravelView, HTMLCanvasElement>();
export function captureWorldTravelFrame(
    view: LobbyTravelView,
    source: HTMLCanvasElement,
    render: () => void
) {
    if (!view || !source) return;
    const frame = document.createElement("canvas");
    frame.width = source.width;
    frame.height = source.height;
    const context = frame.getContext("2d");
    if (!context) return;
    render();
    context.drawImage(source, 0, 0);
    departureFrames.set(view, frame);
}
/**
 * The frame captured for a departure, for whoever shows it next: a framed
 * world hands it to the page around it (features/worlds), which holds it
 * while the next world loads. Taken once.
 */
export function takeWorldTravelFrame(
    view: LobbyTravelView | undefined | void
): HTMLCanvasElement | undefined {
    if (!view) return undefined;
    const frame = departureFrames.get(view);
    departureFrames.delete(view);
    return frame;
}
let active: WorldTravel | undefined;
export const pendingWorldTravel = () => active;
export function finishWorldTravel(travel = active) {
    travel?.finish();
}
export function markWorldTravelReady() {
    if (!active) return;
    active.ready = true;
    window.dispatchEvent(new Event(WORLD_TRAVEL_READY));
}
/** Keep the last presented avatar frame across a Next route replacing its canvas.
 * Reveal it only after the new room has staged and rendered its matching pose. */
export function beginWorldTravel(
    view?: LobbyTravelView | void,
    source?: HTMLCanvasElement,
    options: {
        /**
         * The page around a framed world already holds the departure's
         * frame over it: the world arrives under that, drawing no cover.
         */
        covered?: boolean;
        /** With `covered`: the frame the page's own cover shows. */
        cover?: HTMLCanvasElement;
    } = {}
) {
    active?.finish();
    let settle = () => {};
    const done = new Promise<void>((resolve) => (settle = resolve));
    if (options.covered) {
        const travel: WorldTravel = {
            view: view || undefined,
            cover: options.cover,
            ready: false,
            claimed: false,
            done,
            finish() {
                settle();
                if (active === travel) active = undefined;
            },
        };
        active = travel;
        return travel;
    }
    const releaseArtwork = holdArtworkPresentation();
    const overlay = document.createElement("div");
    overlay.dataset.worldTravel = "loading";
    overlay.setAttribute("role", "status");
    overlay.setAttribute("aria-label", "Travelling to space");
    Object.assign(overlay.style, {
        position: "fixed",
        inset: "0",
        zIndex: "2147483100",
        background: "#000",
    });
    const canvas = document.createElement("canvas");
    source = (view && departureFrames.get(view)) || source;
    if (view) departureFrames.delete(view);
    source ||= Array.from(document.querySelectorAll("canvas")).sort(
        (a, b) =>
            b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight
    )[0];
    if (source) {
        canvas.width = source.width;
        canvas.height = source.height;
        Object.assign(canvas.style, {
            width: "100%",
            height: "100%",
            display: "block",
        });
        try {
            canvas.getContext("2d")?.drawImage(source, 0, 0);
            overlay.append(canvas);
        } catch {}
    }
    const label = document.createElement("span");
    label.textContent = "Opening space…";
    Object.assign(label.style, {
        position: "absolute",
        bottom: "32px",
        left: "0",
        right: "0",
        textAlign: "center",
        color: "#c2c2bd",
        font: "12px sans-serif",
    });
    overlay.append(label);
    document.body.append(overlay);
    const pulse = !window.matchMedia?.("(prefers-reduced-motion: reduce)")
        .matches
        ? label.animate?.(
              [{ opacity: 0.4 }, { opacity: 1 }, { opacity: 0.4 }],
              { duration: 1600, iterations: Infinity }
          )
        : undefined;
    const travel: WorldTravel = {
        view: view || undefined,
        ready: false,
        claimed: false,
        done,
        finish() {
            settle();
            releaseArtwork();
            pulse?.cancel();
            overlay.remove();
            if (active === travel) active = undefined;
        },
    };
    active = travel;
    return travel;
}
/** Real painted frames even outside the lobby's optional loading scheduler. */
export const yieldWorldTravelWork = () =>
    new Promise<void>((resolve) =>
        requestAnimationFrame(() => setTimeout(resolve, 0))
    );
