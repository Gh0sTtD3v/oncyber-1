import React, { useEffect, useRef, useState } from "react";
import styled from "styled-components";
import { baseTokens as base, lobbyTokens as lobby } from "@styles/tokens";
import { lobbyPanelSurface } from "@features/lobby/lobbyPanelStyles";
import {
    TRAVEL_ALL_COUNTDOWN_S,
    type TravelAll,
    type TravelDestination,
} from "./travelAll";

/**
 * A moderator is taking everyone to another world: holds the notice and
 * its countdown, and leaves when it runs out unless the visitor stays.
 * The countdown runs here, not in the card, so the trip happens even
 * where the card can't be shown.
 */
export function useTravelAll(
    onTravel: (destination: TravelDestination) => void
) {
    const [travel, setTravel] = useState<TravelAll | null>(null);
    const [left, setLeft] = useState(TRAVEL_ALL_COUNTDOWN_S);
    const leave = useRef(onTravel);
    leave.current = onTravel;
    const go = () => {
        if (!travel) return;
        setTravel(null);
        leave.current(travel.destination);
    };
    const latest = useRef(go);
    latest.current = go;
    useEffect(() => {
        if (!travel) return;
        const tick = () => {
            const remaining = Math.max(
                0,
                Math.ceil(
                    TRAVEL_ALL_COUNTDOWN_S -
                        (Date.now() - travel.receivedAt) / 1000
                )
            );
            setLeft(remaining);
            if (remaining) return;
            // Once: a second tick can land before this one's render.
            window.clearInterval(timer);
            latest.current();
        };
        const timer = window.setInterval(tick, 250);
        tick();
        return () => window.clearInterval(timer);
    }, [travel]);
    return {
        travel,
        left,
        /** A newer one replaces the one counting down. */
        offer: setTravel,
        go,
        stay: () => setTravel(null),
    };
}

/**
 * The card for it: who is moving everyone, where to, and five seconds to
 * stay. Same wording and choices as "bring everyone here" in the lobby.
 */
export default function TravelAllNotice({
    travel,
    left,
    onGo,
    onStay,
    inline = false,
}: {
    travel: TravelAll | null;
    left: number;
    onGo(): void;
    onStay(): void;
    /** Among the lobby's notices, in their look, instead of a card of
     * its own over the world. */
    inline?: boolean;
}) {
    if (!travel) return null;
    const Notice = inline ? "article" : TravelCard;
    return (
        <Notice
            className={inline ? "group-notice voice-request-notice" : undefined}
            role="alertdialog"
            aria-label={
                travel.own
                    ? `You are taking everyone to ${travel.destination.title}`
                    : `${travel.name} is taking everyone to ${travel.destination.title}`
            }
            data-travel-all
        >
            <small>
                {inline ? "ADMIN" : "MODERATOR"} · GOING IN {left}S
            </small>
            <p>
                {travel.avatar && (
                    <img
                        src={travel.avatar}
                        alt=""
                        aria-hidden="true"
                        referrerPolicy="no-referrer"
                    />
                )}
                <span>
                    {travel.own ? (
                        "You are taking everyone to "
                    ) : (
                        <>
                            <strong>{travel.name}</strong> is taking everyone to{" "}
                        </>
                    )}
                    <strong>{travel.destination.title}</strong>.
                </span>
            </p>
            <div>
                <button
                    type="button"
                    className="primary notice-primary"
                    onClick={onGo}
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

export const TravelCard = styled.article`
    ${lobbyPanelSurface}
    position: fixed;
    z-index: 40;
    top: max(72px, calc(env(safe-area-inset-top) + 64px));
    right: max(20px, env(safe-area-inset-right));
    width: min(320px, calc(100vw - 40px));
    padding: 12px;
    color: ${lobby.color.noticeInk};
    font: 12px/1.5 var(--oc-font, sans-serif);
    pointer-events: auto;
    > small {
        color: ${lobby.color.metaSoft};
        font-size: 9px;
        letter-spacing: 0.8px;
    }
    p {
        display: flex;
        align-items: center;
        gap: 8px;
        margin: 7px 0 10px;
    }
    span {
        min-width: 0;
        overflow-wrap: anywhere;
    }
    img {
        flex: none;
        width: 24px;
        height: 24px;
        border-radius: 50%;
        object-fit: cover;
    }
    strong {
        font-weight: 500;
        color: ${lobby.color.noticeStrong};
    }
    > div {
        display: flex;
        gap: 7px;
    }
    button {
        font: inherit;
        font-size: 11px;
        border: 0;
        border-radius: 8px;
        padding: 6px 9px;
        color: ${lobby.color.noticeMuted};
        background: transparent;
        cursor: pointer;
    }
    button.primary {
        color: ${lobby.color.noticeAction};
        background: ${base.color.line.faint};
    }
    button:hover {
        color: ${lobby.color.noticeStrong};
        background: ${base.color.line.faint};
    }
    button:focus-visible {
        outline: 2px solid var(--oc-accent);
        outline-offset: 2px;
    }
`;
