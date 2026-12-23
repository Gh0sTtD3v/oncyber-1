import { useEffect, useRef, type MutableRefObject } from "react";
import { SpeechBubbles, SPEECH_SHOW_MS } from "@features/lobby/speechBubbles";
import type { Worker } from "./address";

export type Anchor = { x: number; y: number; scale: number };
export type Answer = {
    person: Worker;
    text: string;
    at: number;
    /** One bubble each, in order, in place of splitting `text` by length. */
    lines?: readonly string[];
};

/** Keep each line below the shared bubble's 140-character limit. */
export function phrases(text: string) {
    const words = Array.from(text.trim());
    const parts: string[] = [];
    while (words.length > 0) {
        let n = Math.min(130, words.length);
        if (n < words.length) {
            while (n > 0 && !/\s/.test(words[n])) n--;
            if (!n) n = 130;
        }
        parts.push(words.splice(0, n).join("").trim());
    }
    return parts;
}

// Render through the lobby's own name-to-speech transition. One short-lived
// layer for the speaking worker, never a loop while strolling in the park.
export function WorkerSpeech({
    answer,
    anchor,
}: {
    answer: Answer;
    anchor: MutableRefObject<Anchor>;
}) {
    const layer = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const bubbles = new SpeechBubbles(layer.current);
        const { person, text, at } = answer;
        const lines = answer.lines ?? phrases(text);
        let frame: number;
        const draw = () => {
            const now = Date.now();
            const part = Math.floor((now - at) / SPEECH_SHOW_MS);
            if (part >= lines.length) {
                bubbles.dispose();
                return;
            }
            const { x, y, scale } = anchor.current;
            const pad = Math.min(155, window.innerWidth / 2);
            bubbles.update(
                {
                    [person.id]: {
                        text: lines[part],
                        at: at + part * SPEECH_SHOW_MS,
                    },
                },
                () => ({
                    x: 0,
                    y: 0,
                    z: 0,
                    name: person.name,
                    photo: person.avatar,
                }),
                () => ({
                    x: Math.min(
                        window.innerWidth - pad,
                        Math.max(pad, x * window.innerWidth)
                    ),
                    // Leave room for the local player's name on the
                    // third-person rig directly below the reply.
                    y: Math.max(
                        98,
                        y * window.innerHeight - (scale < 110 ? 46 : 24)
                    ),
                    visible: true,
                    scale,
                }),
                now
            );
            frame = requestAnimationFrame(draw);
        };
        draw();
        return () => {
            cancelAnimationFrame(frame);
            bubbles.dispose();
        };
    }, [answer, anchor]);
    return (
        <div
            ref={layer}
            data-worker-speech={answer.person.cast}
            style={{
                position: "fixed",
                inset: 0,
                zIndex: 2,
                pointerEvents: "none",
            }}
        />
    );
}
