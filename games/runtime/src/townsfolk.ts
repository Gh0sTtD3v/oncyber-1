import { GAME_MESSAGE_PREFIX } from "./contract.ts";
import { pageOrigin } from "./pageOrigin.ts";

export type Attitude = "idle" | "listening" | "thinking" | "speaking";

/** Discrete, non-identifying observations, never an instruction or text. */
export type CharacterFocus = {
    /** The game already renders this person's name at the offered point. */
    inWorldTag?: boolean;
    /** Width of the single in-world conversation target in label ems. */
    talkWidth?: number;
    facing?: boolean;
    activity?: string;
    pixelsPerMetre?: number;
};

/** Offer a visible character to the page. Only acting cues come back. */
export function connectTownsfolk(
    options: { window?: Window; redraw?: () => void } = {}
) {
    const win = options.window ?? window;
    const origin = pageOrigin(win.location);
    let cast = "",
        x = 0,
        y = 0,
        last = -Infinity;
    let phase: Attitude = "idle",
        beat = 0;
    let closed = false,
        bubbleVisible = false;
    let focus: CharacterFocus = {};
    function cue(event: MessageEvent) {
        const d = event.data;
        if (
            closed ||
            !cast ||
            event.source !== win.parent ||
            event.origin !== origin ||
            d?.type !== GAME_MESSAGE_PREFIX + "character-cue" ||
            d.cast !== cast
        )
            return;
        if (!["idle", "listening", "thinking", "speaking"].includes(d.phase))
            return;
        phase = d.phase;
        bubbleVisible = d.bubble === true;
        if (phase === "speaking" && d.beat === true) beat++;
        options.redraw?.();
    }
    if (win.parent !== win) win.addEventListener("message", cue);
    function offer(
        id = "",
        left = 0,
        top = 0,
        observed: CharacterFocus = {},
        open = false
    ) {
        if (closed || win.parent === win) return;
        const now = performance.now();
        if (
            id === cast &&
            !open &&
            (!id ||
                (observed.inWorldTag === focus.inWorldTag &&
                    observed.talkWidth === focus.talkWidth &&
                    observed.facing === focus.facing &&
                    observed.activity === focus.activity &&
                    (now - last < 40 ||
                        (now - last < 1000 &&
                            Math.abs(left - x) * win.innerWidth < 1 &&
                            Math.abs(top - y) * win.innerHeight < 1))))
        )
            return;
        if (id !== cast) {
            phase = "idle";
            beat = 0;
            bubbleVisible = false;
        }
        focus = {
            inWorldTag: observed.inWorldTag,
            ...(observed.talkWidth !== undefined && {
                talkWidth: observed.talkWidth,
            }),
            facing: observed.facing,
            activity: observed.activity,
            pixelsPerMetre: observed.pixelsPerMetre,
        };
        cast = id;
        x = left;
        y = top;
        last = now;
        win.parent.postMessage(
            {
                type: GAME_MESSAGE_PREFIX + "character-near",
                cast,
                x,
                y,
                open,
                ...focus,
            },
            origin
        );
    }
    return {
        offer,
        get phase() {
            return phase;
        },
        get bubbleVisible() {
            return bubbleVisible;
        },
        get beat() {
            return beat;
        },
        open() {
            if (cast && focus.facing !== false) offer(cast, x, y, focus, true);
        },
        dispose() {
            offer();
            closed = true;
            win.removeEventListener("message", cue);
        },
    };
}
