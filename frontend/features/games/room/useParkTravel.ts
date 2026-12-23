import { useEffect, useRef, useState } from "react";
import type { LobbySummon } from "@features/lobby/LobbyConnection";
import { roomCommand, type RoomCommand } from "./gameModeration";
import type { GameRoom } from "./gameRoom";

const SUMMON = "SUMMON_COMMAND";
const COOLDOWN = 10_000;
type Offer = LobbySummon & { room: GameRoom; self: string };

export function useParkTravel(
    room: GameRoom | null,
    post: (kind: string, data: object) => void
) {
    const [available, setAvailable] = useState(false);
    const [offer, setOffer] = useState<Offer | null>(null);
    const [message, say] = useState("");
    const sent = useRef(0);
    const received = useRef(0);
    const enabled = available && room?.state.status === "connected";
    const session = enabled ? room.sessionId : "";
    const summon =
        session &&
        offer?.room === room &&
        offer.self === session &&
        room.state.contacts.some((p) => p.id === offer.sessionId && p.mod)
            ? offer
            : null;
    const stay = () => setOffer(null);
    useEffect(() => {
        if (offer && !summon) setOffer(null);
    }, [offer, summon]);
    useEffect(() => {
        if (!message) return;
        const timer = window.setTimeout(() => say(""), 2500);
        return () => window.clearTimeout(timer);
    }, [message]);
    useEffect(() => {
        if (!summon) return;
        // Never move someone who couldn't see the choice.
        const away = () => {
            if (document.hidden) setOffer(null);
        };
        document.addEventListener("visibilitychange", away);
        return () => document.removeEventListener("visibilitychange", away);
    }, [summon]);

    function visit(id: string, group = false) {
        if (!session || session !== room?.sessionId || document.hidden) return;
        const destination = room.parkDestination(id, group);
        if (!destination) return say("That visitor is unavailable.");
        post("park-teleport", destination);
    }

    // GameRoom already checks the server-owned moderator bit. Never trust
    // a name, an id or a pose supplied in a chat packet.
    const receive = useRef<
        (source: GameRoom, from: string, cmd: RoomCommand) => void
    >(() => {});
    receive.current = (source, from, cmd) => {
        const now = Date.now();
        if (
            cmd.type !== SUMMON ||
            cmd.data.place !== "luna-luna-1987" ||
            !session ||
            source !== room ||
            session !== source.sessionId ||
            document.hidden ||
            now < received.current ||
            !source.parkDestination(from, true)
        )
            return;
        const sender = source.state.contacts.find(
            (p) => p.id === from && p.mod
        );
        if (!sender) return;
        received.current = now + COOLDOWN;
        // Let a visitor using mouse look reach Stay here immediately.
        if (document.pointerLockElement) document.exitPointerLock?.();
        setOffer({
            room: source,
            self: session,
            sessionId: from,
            name: sender.name,
            avatar: sender.avatar,
            receivedAt: now,
        });
    };
    function summonAll() {
        if (!room?.state.moderator || !session || session !== room.sessionId)
            return;
        if (Date.now() < sent.current)
            return say("Please wait before calling everyone again.");
        if (!room.broadcast(roomCommand(SUMMON, { place: "luna-luna-1987" })))
            return say("Couldn’t reach the room.");
        sent.current = Date.now() + COOLDOWN;
        say("Visitors have five seconds to stay here or join you.");
    }
    return {
        setAvailable,
        receive,
        summon,
        stay,
        message: room ? message : "",
        goTo: session ? (id: string) => visit(id) : undefined,
        summonAll: session && room?.state.moderator ? summonAll : undefined,
        go(id: string) {
            stay();
            if (
                summon?.sessionId === id &&
                Date.now() - summon.receivedAt < 6500
            )
                visit(id, true);
        },
    };
}
