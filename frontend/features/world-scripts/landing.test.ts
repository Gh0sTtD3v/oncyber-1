import { waitForLanding } from "./landing";

/** A clock that moves only when the wait pauses. */
function clock(step = 50) {
    let t = 0;
    return {
        now: () => t,
        pause: async () => {
            t += step;
        },
    };
}

describe("waitForLanding", () => {
    it("waits while the player falls, then until they hold still", async () => {
        const c = clock();
        // Falls from 2.8 m to the floor over 700 ms, then stands.
        const height = () => Math.max(0, 2.8 - c.now() * 0.004);
        await waitForLanding({ height, ...c });
        expect(c.now()).toBeGreaterThanOrEqual(1000);
        expect(c.now()).toBeLessThan(1200);
        expect(height()).toBe(0);
    });

    it("starts soon for a player already standing", async () => {
        const c = clock();
        await waitForLanding({ height: () => 0, ...c });
        expect(c.now()).toBe(300);
    });

    it("gives up after a few seconds", async () => {
        const c = clock();
        await waitForLanding({ height: () => -c.now(), ...c });
        expect(c.now()).toBe(3000);
    });

    it("waits for a player that is not there yet", async () => {
        const c = clock();
        await waitForLanding({
            height: () => (c.now() < 500 ? null : 0),
            ...c,
        });
        expect(c.now()).toBe(800);
    });

    it("stops when told", async () => {
        const c = clock();
        await waitForLanding({
            height: () => -c.now(),
            stop: () => true,
            ...c,
        });
        expect(c.now()).toBe(0);
    });
});
