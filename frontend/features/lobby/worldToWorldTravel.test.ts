import {
    LINEUP_ROW_DEPTH,
    LINEUP_SPACING,
    WORLD_TRAVEL_CAMERA_MS,
    WORLD_TRAVEL_DEPARTURE_MS,
    WORLD_TRAVEL_MAX_TRAVELLERS,
    lineupExtent,
    lineupOffset,
    sampleWorldTravelCamera,
    worldTravelHeading,
    travelLineup,
    worldTravelCameraMix,
    worldTravelFraming,
} from "./worldToWorldTravel";
import { sampleTravelDeparture } from "./travelAnimationSequence";
import {
    TRAVEL_CLAP_MS,
    TRAVEL_ISOLATE_MS,
    TRAVEL_DEPARTURE_MS,
} from "./worldTravelTiming";

type Point = { x: number; y: number; z: number };

/** Where a point lands in the picture (-1 to 1 each way) for a look-at camera. */
function project(
    camera: Point,
    target: Point,
    point: Point,
    lens: { fov: number; aspect: number }
) {
    const sub = (a: Point, b: Point) => ({
        x: a.x - b.x,
        y: a.y - b.y,
        z: a.z - b.z,
    });
    const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y + a.z * b.z;
    const cross = (a: Point, b: Point) => ({
        x: a.y * b.z - a.z * b.y,
        y: a.z * b.x - a.x * b.z,
        z: a.x * b.y - a.y * b.x,
    });
    const unit = (a: Point) => {
        const length = Math.hypot(a.x, a.y, a.z);
        return { x: a.x / length, y: a.y / length, z: a.z / length };
    };
    const forward = unit(sub(target, camera));
    const right = unit(cross(forward, { x: 0, y: 1, z: 0 }));
    const up = cross(right, forward);
    const local = sub(point, camera);
    const depth = dot(local, forward);
    const half = Math.tan((lens.fov * Math.PI) / 360);
    return {
        x: dot(local, right) / (depth * half * lens.aspect),
        y: dot(local, up) / (depth * half),
        depth,
    };
}

describe("world to world travel", () => {
    it("brings the camera to its place exactly on the clap", () => {
        expect(WORLD_TRAVEL_CAMERA_MS).toBeCloseTo(
            TRAVEL_ISOLATE_MS + TRAVEL_CLAP_MS
        );
        expect(worldTravelCameraMix(0)).toBe(0);
        expect(worldTravelCameraMix(WORLD_TRAVEL_CAMERA_MS)).toBe(1);
        expect(worldTravelCameraMix(WORLD_TRAVEL_CAMERA_MS + 500)).toBe(1);
        let previous = 0;
        for (let ms = 0; ms <= WORLD_TRAVEL_CAMERA_MS; ms += 20) {
            const mix = worldTravelCameraMix(ms);
            expect(mix).toBeGreaterThanOrEqual(previous);
            previous = mix;
        }
        expect(worldTravelCameraMix(0, true)).toBe(1);
        // The clap falls inside the attack the visitor is shown.
        expect(sampleTravelDeparture(WORLD_TRAVEL_CAMERA_MS).name).toBe(
            "TRAVEL_ATTACK"
        );
    });

    it("lasts as long as the lobby's departure and ends crouched", () => {
        expect(WORLD_TRAVEL_DEPARTURE_MS).toBe(TRAVEL_DEPARTURE_MS);
        expect(sampleTravelDeparture(WORLD_TRAVEL_DEPARTURE_MS + 1).name).toBe(
            "TRAVEL_CROUCH_IDLE"
        );
    });

    it("stands the visitor first and at the centre of any line-up", () => {
        for (let count = 1; count <= WORLD_TRAVEL_MAX_TRAVELLERS; count++) {
            const slots = travelLineup(count);
            expect(slots).toHaveLength(count);
            expect(slots[0]).toEqual({ side: 0, row: 0 });
            expect(
                new Set(slots.map((slot) => `${slot.side}:${slot.row}`)).size
            ).toBe(count);
            // Balanced: at most one traveller without a partner on the
            // other side of the visitor.
            const lean = slots.reduce((sum, slot) => sum + slot.side, 0);
            const { halfWidth, ahead, behind } = lineupExtent(slots);
            expect(Math.abs(lean)).toBeLessThanOrEqual(
                halfWidth / LINEUP_SPACING + 1e-9
            );
            expect(Math.abs(ahead - behind)).toBeLessThanOrEqual(
                LINEUP_ROW_DEPTH
            );
            expect(halfWidth).toBeLessThanOrEqual(7 * LINEUP_SPACING);
        }
        expect(travelLineup(0)).toEqual([]);
        expect(travelLineup(500)).toHaveLength(WORLD_TRAVEL_MAX_TRAVELLERS);
    });

    it("keeps one row up to six, as the lobby's parties stand", () => {
        expect(travelLineup(6)).toEqual([
            { side: 0, row: 0 },
            { side: 1, row: 0 },
            { side: -1, row: 0 },
            { side: 2, row: 0 },
            { side: -2, row: 0 },
            { side: 3, row: 0 },
        ]);
    });

    it("never stands anyone on another, or between the visitor and the camera", () => {
        for (const count of [7, 8, 12, 20, 33, 40]) {
            const slots = travelLineup(count);
            const places = slots.map((slot) => lineupOffset(slot, 0));
            for (let a = 0; a < places.length; a++)
                for (let b = a + 1; b < places.length; b++)
                    expect(
                        Math.hypot(
                            places[a].x - places[b].x,
                            places[a].z - places[b].z
                        )
                    ).toBeGreaterThanOrEqual(LINEUP_SPACING - 1e-9);
            for (const slot of slots.slice(1))
                expect(slot.side === 0 && slot.row < 0).toBe(false);
            // Rows stand in each other's gaps.
            for (const slot of slots)
                expect(Number.isInteger(slot.side)).toBe(
                    Math.abs(slot.row) % 2 === 0
                );
        }
    });

    it("turns the line-up with the visitor", () => {
        const right = lineupOffset({ side: 1, row: 0 }, 0);
        expect(right.x).toBeCloseTo(LINEUP_SPACING);
        expect(right.z).toBeCloseTo(0);
        const ahead = lineupOffset({ side: 0, row: 1 }, Math.PI / 2);
        expect(ahead.x).toBeCloseTo(LINEUP_ROW_DEPTH);
        expect(ahead.z).toBeCloseTo(0);
    });

    it("keeps the lobby's framing for a small party", () => {
        const lens = { fov: 50, aspect: 16 / 9 };
        const solo = worldTravelFraming(travelLineup(1), lens);
        expect(solo.distance).toBeCloseTo(4.6);
        expect(solo.height).toBeCloseTo(2);
        expect(solo.focusHeight).toBeCloseTo(1.05);
        const four = worldTravelFraming(travelLineup(4), lens);
        expect(four.distance).toBeCloseTo(4.6 + 3 * 0.44);
        // A taller avatar is framed the same, further back.
        expect(
            worldTravelFraming(travelLineup(1), lens, 3.6).distance
        ).toBeCloseTo(9.2);
    });

    it("fits everyone in the picture, up to forty, on wide and tall screens", () => {
        for (const lens of [
            { fov: 50, aspect: 16 / 9 },
            { fov: 60, aspect: 4 / 3 },
            { fov: 50, aspect: 9 / 16 },
        ])
            for (const count of [1, 2, 6, 7, 8, 13, 24, 40]) {
                const slots = travelLineup(count);
                const framing = worldTravelFraming(slots, lens);
                // The visitor's own camera, off to one side behind them.
                const start = {
                    cameraOffset: { x: 3, y: 2, z: -3 },
                    cameraTargetOffset: { x: 0, y: 1, z: 0 },
                };
                const view = sampleWorldTravelCamera(
                    start,
                    framing,
                    1,
                    Math.max(2, count)
                );
                const heading = worldTravelHeading(start);
                for (const slot of slots) {
                    const feet = lineupOffset(slot, heading);
                    for (const point of [feet, { ...feet, y: 1.8 }]) {
                        const at = project(
                            view.cameraOffset,
                            view.cameraTargetOffset,
                            point,
                            lens
                        );
                        expect(at.depth).toBeGreaterThan(1);
                        expect(Math.abs(at.x)).toBeLessThanOrEqual(0.97);
                        expect(Math.abs(at.y)).toBeLessThanOrEqual(0.97);
                    }
                }
                // The visitor stays near the middle of the picture.
                const self = project(
                    view.cameraOffset,
                    view.cameraTargetOffset,
                    { x: 0, y: 1.05, z: 0 },
                    lens
                );
                expect(Math.abs(self.x)).toBeLessThan(1e-6);
                expect(Math.abs(self.y)).toBeLessThan(0.45);
            }
    });

    it("never moves the camera of a visitor alone in third person", () => {
        const start = {
            cameraOffset: { x: 2.5, y: 1.9, z: -1.5 },
            cameraTargetOffset: { x: 0.2, y: 1.2, z: 0.4 },
        };
        const framing = worldTravelFraming(travelLineup(1), {
            fov: 50,
            aspect: 16 / 9,
        });
        for (const mix of [0, 0.3, 1])
            expect(sampleWorldTravelCamera(start, framing, mix)).toEqual(start);
    });

    it("leaves a camera high overhead where it is, looking down", () => {
        // Nearly above the avatar, but metres from it: it sees the avatar,
        // so it is no first-person view and must not swing level.
        const start = {
            cameraOffset: { x: 0.3, y: 6, z: -0.4 },
            cameraTargetOffset: { x: 0, y: 1, z: 0 },
        };
        const framing = worldTravelFraming(travelLineup(1), {
            fov: 50,
            aspect: 16 / 9,
        });
        for (const mix of [0, 0.5, 1])
            expect(sampleWorldTravelCamera(start, framing, mix)).toEqual(start);
    });

    it("backs away from a party in a straight line, never turning", () => {
        const start = {
            cameraOffset: { x: 2.5, y: 1.9, z: -1.5 },
            cameraTargetOffset: { x: 0.2, y: 1.2, z: 0.4 },
        };
        const framing = worldTravelFraming(travelLineup(24), {
            fov: 50,
            aspect: 16 / 9,
        });
        const heading = worldTravelHeading(start);
        expect(sampleWorldTravelCamera(start, framing, 0, 24)).toEqual(start);
        const last = sampleWorldTravelCamera(start, framing, 1, 24);
        expect(last.cameraOffset.x).toBeCloseTo(
            -Math.sin(heading) * framing.distance
        );
        expect(last.cameraOffset.z).toBeCloseTo(
            -Math.cos(heading) * framing.distance
        );
        expect(last.cameraOffset.y).toBeCloseTo(framing.height);
        expect(last.cameraTargetOffset.y).toBeCloseTo(framing.focusHeight);
        let previous = start.cameraOffset;
        for (let step = 1; step <= 50; step++) {
            const view = sampleWorldTravelCamera(start, framing, step / 50, 24);
            // The same heading at every step: no swing, only a slide.
            expect(worldTravelHeading(view)).toBeCloseTo(heading, 6);
            // And every step goes the same way, away from the party.
            const moved = {
                x: view.cameraOffset.x - previous.x,
                z: view.cameraOffset.z - previous.z,
            };
            const whole = {
                x: last.cameraOffset.x - start.cameraOffset.x,
                z: last.cameraOffset.z - start.cameraOffset.z,
            };
            expect(moved.x * whole.x + moved.z * whole.z).toBeGreaterThan(0);
            expect(moved.x * whole.z - moved.z * whole.x).toBeCloseTo(0, 6);
            previous = view.cameraOffset;
        }
    });

    it("pulls straight back from a first-person view", () => {
        const framing = worldTravelFraming(travelLineup(1), {
            fov: 50,
            aspect: 16 / 9,
        });
        const view = sampleWorldTravelCamera(
            {
                cameraOffset: { x: 0, y: 1.6, z: 0 },
                cameraTargetOffset: { x: 0, y: 1.6, z: 5 },
            },
            framing,
            0.5
        );
        expect(view.cameraOffset.x).toBeCloseTo(0);
        expect(view.cameraOffset.z).toBeLessThan(0);
        expect(worldTravelHeading(view)).toBeCloseTo(0);
    });
});
