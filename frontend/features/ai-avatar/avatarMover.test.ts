import {
    angleDelta,
    getPathPlanner,
    setPathPlanner,
    stepAlongPath,
    straightLinePlanner,
    turnToward,
} from "./avatarMover";

describe("stepAlongPath", () => {
    const path = [
        { x: 0, y: 0, z: 2 },
        { x: 2, y: 0, z: 2 },
    ];

    it("moves part of the way and heads toward the waypoint", () => {
        const step = stepAlongPath({ x: 0, y: 0, z: 0 }, path, 0, 1);
        expect(step.position).toEqual({ x: 0, y: 0, z: 1 });
        expect(step.index).toBe(0);
        expect(step.heading).toBeCloseTo(0);
        expect(step.done).toBe(false);
    });

    it("passes waypoints and turns the corner in one step", () => {
        const step = stepAlongPath({ x: 0, y: 0, z: 0 }, path, 0, 3);
        expect(step.position.x).toBeCloseTo(1);
        expect(step.position.z).toBeCloseTo(2);
        expect(step.index).toBe(1);
        expect(step.heading).toBeCloseTo(Math.PI / 2);
    });

    it("finishes at the last waypoint", () => {
        const step = stepAlongPath({ x: 0, y: 0, z: 0 }, path, 0, 10);
        expect(step.position).toEqual({ x: 2, y: 0, z: 2 });
        expect(step.done).toBe(true);
    });

    it("doesn't move for no time", () => {
        const step = stepAlongPath({ x: 0, y: 0, z: 0 }, path, 0, 0);
        expect(step.position).toEqual({ x: 0, y: 0, z: 0 });
        expect(step.done).toBe(false);
    });
});

describe("turning", () => {
    it("takes the short way round", () => {
        expect(angleDelta(3, -3)).toBeCloseTo(2 * Math.PI - 6);
        expect(turnToward(0, Math.PI / 2, 0.5)).toBeCloseTo(0.5);
        expect(turnToward(0, 0.2, 0.5)).toBeCloseTo(0.2);
        expect(turnToward(3, -3, 0.1)).toBeCloseTo(3.1);
    });
});

describe("planners", () => {
    afterEach(() => setPathPlanner());

    it("walks straight by default and can be replaced", () => {
        expect(
            straightLinePlanner.plan({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 1 })
        ).toEqual([{ x: 1, y: 0, z: 1 }]);
        const custom = { plan: () => [] };
        setPathPlanner(custom);
        expect(getPathPlanner()).toBe(custom);
        setPathPlanner();
        expect(getPathPlanner()).toBe(straightLinePlanner);
    });
});
