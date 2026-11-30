// One scene every side steps: this kit's tests, the server's
// (multiplayer/test/Physics_test.ts) and the browser check
// (scripts/physics-parity.mjs). Its hash after 240 steps is recorded: a
// new engine build that moves it is a change to look at, not to wave by.
export const PILE = {
    bodies: [
        {
            id: "floor",
            shape: "box",
            size: [30, 1, 30],
            motion: "static",
            position: [0, -0.5, 0],
        },
        {
            id: "ramp",
            shape: "box",
            size: [4, 0.4, 6],
            motion: "static",
            position: [6, 1, 0],
            rotation: [0, 0, 0.2588190451, 0.9659258263],
        },
        ...Array.from({ length: 24 }, (_, i) => ({
            id: `crate-${i}`,
            shape: "box",
            size: [0.8, 0.8, 0.8],
            position: [
                (i % 4) * 0.82 - 1.2,
                0.4 + Math.floor(i / 8) * 0.82,
                (Math.floor(i / 4) % 2) * 0.82,
            ],
        })),
        {
            id: "ball",
            shape: "sphere",
            radius: 0.5,
            position: [-6, 0.5, 0.4],
            velocity: [14, 0, 0],
            bounce: 0.3,
            fast: true,
        },
        {
            id: "barrel",
            shape: "cylinder",
            radius: 0.4,
            height: 1,
            position: [6, 5, 0],
        },
        {
            id: "pill",
            shape: "capsule",
            radius: 0.3,
            height: 1.4,
            position: [5.5, 7, 0.5],
            rotation: [0.3826834324, 0, 0, 0.9238795325],
        },
    ],
};
export const PILE_HASH_AFTER_240 = 1179317854;
