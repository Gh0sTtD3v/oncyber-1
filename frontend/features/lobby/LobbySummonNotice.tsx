import React, { useEffect, useRef, useState } from "react";
import { TravelCard } from "@features/social/TravelAllNotice";
import PersonPortrait from "./PersonPortrait";
import type { LobbySummon } from "./LobbyConnection";

/** Same as spaces: five seconds to stay put, then you go. */
export const SUMMON_COUNTDOWN_S = 5;

/**
 * An admin's "bring everyone here", as a notice beside party invites. Like
 * the summon card in spaces it counts down and then takes you there, unless
 * you choose to stay.
 */
export default function LobbySummonNotice({
    summon,
    onGo,
    onStay,
    standalone = false,
}: {
    summon: LobbySummon | null;
    onGo(sessionId: string): void;
    onStay(): void;
    standalone?: boolean;
}) {
    const [left, setLeft] = useState(SUMMON_COUNTDOWN_S);
    // The page can reconnect or change scenes during the countdown.
    const latest = useRef(onGo);
    latest.current = onGo;
    const id = summon?.sessionId,
        at = summon?.receivedAt;
    useEffect(() => {
        if (!id) return;
        const tick = () => {
            const remaining = Math.max(
                0,
                Math.ceil(SUMMON_COUNTDOWN_S - (Date.now() - at) / 1000)
            );
            setLeft(remaining);
            if (!remaining) {
                window.clearInterval(timer);
                latest.current(id);
            }
        };
        const timer = window.setInterval(tick, 250);
        tick();
        return () => window.clearInterval(timer);
    }, [id, at]);
    if (!summon) return null;
    const Notice = standalone ? TravelCard : "article";
    return (
        <Notice
            className={
                standalone ? undefined : "group-notice voice-request-notice"
            }
            role={standalone ? "alertdialog" : undefined}
            data-travel-all={standalone || undefined}
            aria-label={`${summon.name} is bringing everyone to them`}
        >
            <small>ADMIN · GOING IN {left}S</small>
            <p>
                <PersonPortrait
                    name={summon.name}
                    avatar={summon.avatar}
                    size={24}
                />
                <span>
                    <strong>{summon.name}</strong> is bringing everyone to them.
                </span>
            </p>
            <div>
                <button
                    type="button"
                    className={
                        standalone ? "primary notice-primary" : "notice-primary"
                    }
                    onClick={() => onGo(summon.sessionId)}
                >
                    Go now
                </button>
                <button type="button" onClick={onStay}>
                    Stay here
                </button>
            </div>
        </Notice>
    );
}
