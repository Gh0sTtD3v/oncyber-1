import { useEffect, useRef, type RefObject } from "react";
import { SpeechBubbles, type SpeechLine } from "@features/lobby/speechBubbles";
import { readGameMessage } from "../contract/gameContract";
import {
    readSpeechAnchors,
    speechIds,
    visitorLines,
    SPEECH_REPEAT_MS,
    type SpeechAnchor,
} from "./speechAnchors";

type Person = { name: string; photo?: string };

/**
 * What visitors write in the chat, over their avatars in the game: the
 * lobby's own name-to-line transition, drawn by the page where the game
 * says each speaker's name tag is. The game is told who, never what.
 */
export function VisitorSpeech(props: {
    game: string;
    /** False while the game is loading, failed or leaving. */
    active: boolean;
    messages: readonly {
        sessionId: string;
        text: string;
        sentAt: number;
        recipientId?: string;
    }[];
    /** The visitor's own room id; empty until the room is joined. */
    self: string;
    selfName?: string;
    selfPhoto?: string;
    /** Everyone else in the room. */
    contacts: readonly { id: string; name: string; avatar?: string }[];
    frame: RefObject<HTMLElement>;
    fromGame(event: MessageEvent): boolean;
    post(kind: string, data: object): void;
}) {
    const now = useRef(props);
    now.current = props;
    const layer = useRef<HTMLDivElement>(null);
    const wake = useRef<() => void>();
    const { active, game } = props;

    useEffect(() => {
        if (!active || !layer.current) return;
        const bubbles = new SpeechBubbles(layer.current);
        let anchors = new Map<string, SpeechAnchor>();
        let lines: Record<string, SpeechLine> = {};
        let said = "";
        let saidAt = 0;
        let frame = 0;
        const person = (id: string): Person | undefined => {
            const p = now.current;
            if (id === p.self)
                return { name: p.selfName || "You", photo: p.selfPhoto };
            const contact = p.contacts.find((c) => c.id === id);
            return contact && { name: contact.name, photo: contact.avatar };
        };
        const hear = (event: MessageEvent) => {
            if (!now.current.fromGame(event)) return;
            if (readGameMessage(event.data?.type, game)?.kind !== "speech-at")
                return;
            anchors = readSpeechAnchors(event.data, (id) => id in lines);
        };
        const draw = () => {
            frame = 0;
            const p = now.current;
            const time = Date.now();
            lines = visitorLines(p.messages, (id) => !!person(id), time);
            const ids = speechIds(lines);
            const key = ids.join(" ");
            const clock = performance.now();
            if (key !== said || (key && clock - saidAt >= SPEECH_REPEAT_MS)) {
                said = key;
                saidAt = clock;
                p.post("speech", { ids });
            }
            if (!ids.length) {
                // Nothing to show: no loop until someone writes again.
                anchors = new Map();
                bubbles.dispose();
                return;
            }
            const box = p.frame.current?.getBoundingClientRect();
            bubbles.update(
                lines,
                (id) => {
                    const at = anchors.get(id);
                    const who = at && box && person(id);
                    if (!who) return undefined;
                    // The point is already on screen: `z` carries the scale
                    // through to the projector below.
                    return {
                        x: box.left + at.x * box.width,
                        y: box.top + at.y * box.height,
                        z: at.scale,
                        name: who.name,
                        photo: who.photo,
                    };
                },
                (point) => ({
                    x: point.x,
                    y: point.y,
                    visible: true,
                    scale: point.z,
                }),
                time
            );
            frame = requestAnimationFrame(draw);
        };
        wake.current = () => {
            if (!frame) frame = requestAnimationFrame(draw);
        };
        window.addEventListener("message", hear);
        wake.current();
        return () => {
            wake.current = undefined;
            window.removeEventListener("message", hear);
            cancelAnimationFrame(frame);
            bubbles.dispose();
            // The game's own name tags come back.
            if (said) now.current.post("speech", { ids: [] });
        };
    }, [active, game]);

    // A new line starts the loop again; it stops itself once all have gone.
    useEffect(() => wake.current?.(), [props.messages, active]);

    return (
        <div
            ref={layer}
            data-visitor-speech=""
            style={{
                position: "fixed",
                inset: 0,
                zIndex: 2,
                pointerEvents: "none",
            }}
        />
    );
}
