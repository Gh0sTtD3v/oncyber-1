import React, { useEffect } from "react";
import { useRouter } from "next/router";
import { useEventCallback } from "@components/hooks/useEventCallback";
import { useMultiplayer } from "@components/_3DExhibit-v2/context/MultiplayerProvider";
import TravelAllNotice, {
    useTravelAll,
} from "@features/social/TravelAllNotice";
import {
    TRAVEL_ALL_COMMAND,
    TRAVEL_ALL_COUNTDOWN_S,
    TRAVEL_ALL_OWN_EVENT,
    readTravelAll,
    readTravelDestination,
} from "@features/social/travelAll";
import { goToExperience } from "@utils/experienceNavigation";
import type { SpacePlayer } from "./spacePeople";

/**
 * A space's side of "take everyone to another world": hears a moderator's
 * command, shows the countdown and leaves with everyone unless the
 * visitor stays. The room's server relays the command from moderators
 * only; the sender is checked against the room's moderators here too.
 *
 * The room leaves together: while the countdown runs, everyone else is
 * loaded as a travel companion (three/utils/worldTravelParty.ts), and the
 * moderator counts down here too instead of leaving first, so each screen
 * shows the whole room clap at once.
 */
const party = () => import("@3/three/utils/worldTravelParty");

export default function SpaceTravelAll() {
    const { MultiplayerService, room, chat } = useMultiplayer();
    const router = useRouter();
    const travelAll = useTravelAll((destination) =>
        goToExperience(destination.href, (href) => router.push(href))
    );
    const receive = useEventCallback(
        (data: unknown, senderSessionId: string) => {
            const moderator = ((chat.admins || []) as SpacePlayer[]).find(
                (player) => player?.sessionId === senderSessionId
            );
            const travel = readTravelAll(
                data,
                {
                    sessionId: senderSessionId,
                    self: room.sessionId,
                    moderator: !!moderator,
                },
                {
                    name: moderator?.userData?.username || "",
                    avatar: moderator?.userData?.avatar || "",
                },
                window.location.pathname
            );
            if (travel) travelAll.offer(travel);
        },
        [room?.sessionId]
    );
    // The moderator's own countdown (NativeExperienceChrome sends it).
    useEffect(() => {
        const own = (event: Event) => {
            const destination = readTravelDestination(
                (event as CustomEvent).detail
            );
            if (!destination) return;
            event.preventDefault();
            travelAll.offer({
                own: true,
                sessionId: room?.sessionId || "",
                name: "",
                avatar: "",
                destination,
                receivedAt: Date.now(),
            });
        };
        window.addEventListener(TRAVEL_ALL_OWN_EVENT, own);
        return () => window.removeEventListener(TRAVEL_ALL_OWN_EVENT, own);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [room?.sessionId]);
    // Companions load out of sight while the countdown runs. The trip takes
    // them when it starts; a visitor who stays lets them go.
    const counting = !!travelAll.travel;
    useEffect(() => {
        if (!counting) return;
        void party()
            .then((module) =>
                module.prepareWorldTravelParty(TRAVEL_ALL_COUNTDOWN_S * 1000)
            )
            .catch(() => undefined);
    }, [counting]);
    useEffect(
        () => () => {
            void party()
                .then((module) => module.cancelWorldTravelParty())
                .catch(() => undefined);
        },
        []
    );
    const stay = () => {
        travelAll.stay();
        void party()
            .then((module) => module.cancelWorldTravelParty())
            .catch(() => undefined);
    };
    useEffect(() => {
        const service = MultiplayerService?.current;
        if (!room?.id || !service) return;
        service.onCommand(TRAVEL_ALL_COMMAND, receive);
        return () => service.offCommand(TRAVEL_ALL_COMMAND, receive);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [room?.id]);
    return (
        <TravelAllNotice
            travel={travelAll.travel}
            left={travelAll.left}
            onGo={travelAll.go}
            onStay={stay}
        />
    );
}
