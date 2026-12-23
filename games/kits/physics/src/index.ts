/**
 * Physics for Oncyber games and worlds: tumble, deterministic in the
 * browser and on the multiplayer server. See docs/games/physics.md.
 */
export {
    BODY_FLOATS,
    MAX_CATCH_UP,
    SCENE_LIMITS,
    STEP,
    buildScene,
    checkScene,
    createPhysicsWorld,
    unitQuat,
    type BodySpec,
    type Contact,
    type Motion,
    type PhysicsWorld,
    type Quat,
    type RayHit,
    type SceneSpec,
    type ShapeKind,
    type Tumble,
    type Vec3,
    type WorldOptions,
} from "./world.ts";
export { compose, createBodySync } from "./three.ts";
export {
    followServer,
    followPartyPhysics,
    readState,
    type ServerState,
} from "./follow.ts";
export {
    connectServerPhysics,
    type ServerPhysicsLink,
    type ServerPhysicsMessage,
} from "./link.ts";
