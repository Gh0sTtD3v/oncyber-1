/** @jest-environment jsdom */
import {
    beginWorldTravel,
    finishWorldTravel,
    pendingWorldTravel,
} from "@utils/nativeWorldTravel";
import { WORLD_ARRIVAL_COVER_MS, claimWorldArrival } from "./worldArrival";

jest.mock("@utils/artworkPresentation", () => ({
    holdArtworkPresentation: () => () => {},
}));

const view: any = {
    cameraOffset: { x: 0, y: 2, z: -4.6 },
    cameraTargetOffset: { x: 0, y: 1.05, z: 0 },
    avatarRotation: 0,
    avatarLift: 0,
    fov: 50,
};
const cover = () => document.querySelector("[data-world-travel]");

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
    finishWorldTravel();
    jest.useRealTimers();
});

describe("a game as the destination of a trip from another world", () => {
    it("has nothing to claim on a direct visit", () => {
        expect(claimWorldArrival(false)).toBeNull();
    });

    it("keeps the trip's last frame over the page until the game is staged", async () => {
        beginWorldTravel(view);
        expect(cover()).not.toBeNull();
        const arrival = claimWorldArrival(false);
        expect(arrival.view).toBe(view);
        expect(pendingWorldTravel().claimed).toBe(true);
        // Nobody else takes it.
        expect(claimWorldArrival(false)).toBeNull();
        expect(cover()).not.toBeNull();
        // jsdom has no animations: the cover goes at once.
        arrival.lift();
        expect(cover()).toBeNull();
        expect(pendingWorldTravel()).toBeUndefined();
        arrival.lift();
    });

    it("fades the cover where the browser can, and lets clicks through meanwhile", async () => {
        beginWorldTravel(view);
        let finish = () => {};
        const animate = jest.fn(() => ({
            finished: new Promise<void>((resolve) => (finish = resolve)),
        }));
        (cover() as any).animate = animate;
        const arrival = claimWorldArrival(false);
        arrival.lift();
        expect(animate).toHaveBeenCalledTimes(1);
        expect(cover()).not.toBeNull();
        expect((cover() as HTMLElement).style.pointerEvents).toBe("none");
        finish();
        await Promise.resolve();
        await Promise.resolve();
        expect(cover()).toBeNull();
    });

    it("never leaves the cover over a game that fails or never loads", () => {
        beginWorldTravel(view);
        (cover() as any).animate = jest.fn();
        const failed = claimWorldArrival(false);
        failed.lift(true);
        expect(cover()).toBeNull();

        beginWorldTravel(view);
        claimWorldArrival(false);
        jest.advanceTimersByTime(WORLD_ARRIVAL_COVER_MS - 1);
        expect(cover()).not.toBeNull();
        jest.advanceTimersByTime(1);
        expect(cover()).toBeNull();
    });

    it("leaves a trip inside the lobby's journey, or one without a view, alone", () => {
        beginWorldTravel(view);
        expect(claimWorldArrival(true)).toBeNull();
        expect(cover()).toBeNull();
        beginWorldTravel(undefined);
        expect(claimWorldArrival(false)).toBeNull();
        expect(cover()).toBeNull();
    });
});
