import type { AnimationClip, AnimationMixer, Object3D } from "three/webgpu";

/** What the space loader hands a world's mod once the world's sky is set up. */
export type WorldModContext = {
    /** The world's slug (destination), lower case. */
    slug: string;
    /** What BackgroundFactory.get returned for the world's sky, if any. */
    background: Object3D | null;
    /** Phones and tablets: draw a lighter version. */
    mobile: boolean;
};

/** What the space loader hands a world's mod once the room is built. */
export type WorldRoomContext = WorldModContext & {
    /** The space: the room's model plus what the engine added (water, ...). */
    space: Object3D & { water?: Object3D | null };
    /** The room file's own scene, inside `space`. */
    model: Object3D;
    /**
     * The meshes visitors collide with. The walking controls are built from
     * this list after the hook returns, so add or remove entries in place.
     */
    colliders: Object3D[];
    animations: AnimationClip[];
    /** Plays every clip of the room, already started. */
    mixer: AnimationMixer;
    /** The world's settings (water, fog, heights, ...). */
    roomParameters: Record<string, any>;
    /** Which file arrived; `source` is "mod" for a rebuilt room. */
    modelSource: { url?: string; quality?: string; source?: string };
};

/**
 * Custom code for one world. Every hook is optional, runs after the engine
 * has done its own work, and must leave the world as it was if it fails.
 */
export type WorldMod = {
    /** Called with the world's sky once BackgroundFactory has made it. */
    onBackground?: (context: WorldModContext) => Promise<unknown> | unknown;
    /**
     * Called once the room is built and before visitors can move in it. May
     * return a function that undoes what it set up; it runs when the space
     * is disposed.
     */
    onRoom?: (
        context: WorldRoomContext
    ) => Promise<void | (() => void)> | void | (() => void);
};
