// Talking with the townsfolk through the lobby's chat: each townsperson in
// reach is a person one can DM, and walking up and pressing T opens that DM.
// Their answers come from the server (a model, in character) for signed-in
// visitors, and from their own written lines otherwise. While they answer
// they turn to the visitor; while they say it, they speak with head, hands
// and mouth (world/conversation.ts).
import { useCallback, useRef, useState } from "react";
import type { LobbyMessage } from "@features/lobby/LobbyConnection";
import TownsfolkApi from "@api/townsfolk/_api";
import { speakingSeconds, writtenLine, type Persona } from "./townsfolk";
import type { World } from "./world/world";
import type { Townsperson } from "./world/npcs";

export type TownsfolkContact = { id: string; name: string; avatar: string };

const contactFor = (person: Townsperson): TownsfolkContact => ({
    id: person.id,
    name: `${person.persona.name}, ${person.persona.role}`,
    avatar: "",
});

/** A pause before a written line, so it reads as an answer and not an echo. */
const WRITTEN_DELAY = 700;

export function useTownsfolk(options: {
    world: React.MutableRefObject<World | null>;
    /** This visitor's id in the chat. */
    sessionId: string;
    name: string;
    avatar: string;
    signedIn: boolean;
}) {
    const [near, setNear] = useState<Townsperson[]>([]);
    const [messages, setMessages] = useState<LobbyMessage[]>([]);
    const [request, setRequest] = useState<{ id: string; nonce: number }>();
    /** Everyone spoken with this visit, so their DMs stay in the list. */
    const known = useRef(new Map<string, Townsperson>());
    const turns = useRef(
        new Map<
            string,
            Array<{ from: "visitor" | "townsperson"; text: string }>
        >()
    );
    const live = useRef(options);
    live.current = options;
    const sequence = useRef(0);

    const push = useCallback((message: Omit<LobbyMessage, "id">) => {
        const id = `townsfolk-${Date.now()}-${sequence.current++}`;
        setMessages((list) => [...list, { ...message, id }].slice(-200));
    }, []);

    const answer = useCallback(
        (person: Townsperson, text: string) => {
            const { world, sessionId } = live.current;
            push({
                sessionId: person.id,
                recipientId: sessionId,
                name: person.persona.name,
                avatar: "",
                text,
                sentAt: Date.now(),
            });
            const history = turns.current.get(person.id) || [];
            history.push({ from: "townsperson", text });
            turns.current.set(person.id, history.slice(-12));
            world.current?.speak(person.id, speakingSeconds(text));
        },
        [push]
    );

    /** Write to a townsperson. False when `id` is nobody in reach. */
    const send = useCallback(
        (id: string, text: string) => {
            const person = known.current.get(id);
            if (!person) return false;
            const { world, sessionId, name, avatar, signedIn } = live.current;
            push({
                sessionId,
                recipientId: id,
                name,
                avatar,
                text,
                sentAt: Date.now(),
            });
            world.current?.attend(id, true);
            const history = turns.current.get(id) || [];
            history.push({ from: "visitor", text });
            turns.current.set(id, history.slice(-12));
            const fallback = (persona: Persona) =>
                setTimeout(
                    () => answer(person, writtenLine(persona, history.length)),
                    WRITTEN_DELAY
                );
            if (!signedIn) {
                fallback(person.persona);
                return true;
            }
            TownsfolkApi.opts({ timeout: 20_000 })
                .say({ cast: person.persona.cast, turns: history.slice(-10) })
                .then((reply: any) =>
                    reply?.text
                        ? answer(person, reply.text)
                        : fallback(person.persona)
                )
                .catch(() => fallback(person.persona));
            return true;
        },
        [push, answer]
    );

    /** T near someone: they turn to the visitor, and the DM opens. */
    const talk = useCallback(
        (person: Townsperson) => {
            known.current.set(person.id, person);
            live.current.world.current?.attend(person.id, true);
            setRequest({ id: person.id, nonce: Date.now() });
            // The first word is theirs, as it would be.
            if (!turns.current.get(person.id)?.length)
                setTimeout(
                    () => answer(person, writtenLine(person.persona, 0)),
                    250
                );
        },
        [answer]
    );

    const onNear = useCallback((people: Townsperson[]) => {
        for (const person of people) known.current.set(person.id, person);
        setNear(people);
    }, []);

    // In the list: those in reach, and anyone already spoken with.
    const spoken = [...known.current.values()].filter((person) =>
        turns.current.has(person.id)
    );
    const contacts = [
        ...new Map(
            [...near, ...spoken].map((person) => [
                person.id,
                contactFor(person),
            ])
        ).values(),
    ];

    return { contacts, messages, send, talk, onNear, request };
}
