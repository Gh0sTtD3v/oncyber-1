/**
 * Walks a placed avatar (a ModelSpaceArtwork) around the space for its AI:
 * plays its walk clip on the way, turns smoothly, and keeps frames drawing
 * while it moves (the world otherwise renders on demand). Only this
 * visitor's copy moves; nothing is saved.
 */
import { Box3, Object3D, Quaternion, Vector3 } from "three";
import Emitter from "@components/_3DExhibit-v2/three/events/emitter";
import Events from "@components/_3DExhibit-v2/three/events/events";
import { RenderDemand } from "@components/_3DExhibit-v2/three/utils/renderDemand";
import { normalizeAiAvatar } from "./aiAvatarSettings";
import { UNITS_PER_METRE } from "./navmesh/navmeshConfig";
import {
    Point3,
    TURN_SPEED,
    angleDelta,
    getPathPlanner,
    stepAlongPath,
    turnToward,
} from "./avatarMover";

const UP = new Vector3(0, 1, 0);

/**
 * The turn about the vertical an object's rotation holds (0 = facing +Z).
 * Not `rotation.y`: Studio may save an upright turn as X and Z of 180°
 * with Y mirrored, where a larger Y turns it the other way.
 */
export function yawOf(object: any): number {
    const q = object?.quaternion;
    if (!q) return object?.rotation?.y ?? 0;
    const forward = new Vector3(0, 0, 1).applyQuaternion(q);
    if (Math.hypot(forward.x, forward.z) < 1e-6) return 0;
    return Math.atan2(forward.x, forward.z);
}

/** A rotation's turn about the vertical, as a quaternion. */
function yawQuaternion(yaw: number) {
    return new Quaternion().setFromAxisAngle(UP, yaw);
}

/**
 * Which way a placed avatar faces at yaw 0, measured from its skeleton: a
 * body facing +Z has its left shoulder toward +X. Models differ (VRM 0.x
 * and 1.0 face opposite ways, and loaders may already turn some around), so
 * the bones are the only sure answer. Snapped to a quarter turn; 0 (glTF's
 * +Z) when it has no shoulders to measure.
 */
export function modelYawOffset(artwork: any): number {
    try {
        let left: any = null;
        let right: any = null;
        artwork.traverse?.((o: any) => {
            if (!o.isBone) return;
            const name = String(o.name).toLowerCase();
            if (
                !left &&
                /left.?(shoulder|upperarm)|l.?(shoulder|upperarm)$/.test(name)
            )
                left = o;
            if (
                !right &&
                /right.?(shoulder|upperarm)|r.?(shoulder|upperarm)$/.test(name)
            )
                right = o;
        });
        if (!left || !right) return 0;
        artwork.updateWorldMatrix?.(true, true);
        const l = left.getWorldPosition(new Vector3());
        const r = right.getWorldPosition(new Vector3());
        const dx = l.x - r.x;
        const dz = l.z - r.z;
        if (Math.hypot(dx, dz) < 1e-4) return 0;
        // The world yaw it faces now, and so what its rotation adds.
        const facing = Math.atan2(-dz, dx);
        const offset = yawOf(artwork) - facing;
        const quarter = Math.PI / 2;
        const snapped = Math.round(offset / quarter) * quarter;
        // Within (-PI, PI].
        return Math.atan2(Math.sin(snapped), Math.cos(snapped));
    } catch {
        return 0;
    }
}

/** An ordinary avatar's height in world units (1.8 m). */
const PERSON_UNITS = 1.8 * UNITS_PER_METRE;
/**
 * The pace the walk clip is made for, in metres per second for a person
 * 1.8 m tall: at it, played at its own rate, the feet don't slide.
 */
export const WALK_CLIP_PACE = 1.4;

/**
 * Its walking speed in world units per second: the setting is for a
 * person-sized avatar, and a bigger or smaller one covers ground in
 * proportion, as its legs are longer or shorter.
 */
export function walkUnitsPerSecond(walkSpeed: number, height: number) {
    const size =
        height > 0 ? Math.min(4, Math.max(0.25, height / PERSON_UNITS)) : 1;
    return walkSpeed * UNITS_PER_METRE * size;
}

/**
 * How fast to play the walk clip for that speed: its own rate at
 * WALK_CLIP_PACE, faster or slower in step with the speed (the size cancels
 * out: bigger legs, longer steps), times the avatar's stride setting.
 */
export function walkClipRate(walkSpeed: number, stride: number) {
    return (walkSpeed / WALK_CLIP_PACE) * stride;
}

const WALK_CLIP = "avatar:walk";

type Phase =
    | { type: "idle" }
    | {
          type: "walk";
          path: Point3[];
          index: number;
          face: number | null;
          done: (arrived: boolean) => void;
      }
    | { type: "turn"; yaw: number; done: (arrived: boolean) => void };

const tmp = new Vector3();

/**
 * How far the avatar's origin sits above its feet. Placed avatars are
 * centred on their bounds, so the origin is mid-body, while routes and guide
 * spots are on the floor.
 */
/** The avatar's height in world units (0 when it can't be measured). */
export function avatarHeight(artwork: any): number {
    try {
        const target = artwork.renderMesh ?? artwork.scene ?? artwork;
        artwork.updateWorldMatrix?.(true, true);
        const box = new Box3().setFromObject(target);
        const height = box.max.y - box.min.y;
        return Number.isFinite(height) && height > 0 ? height : 0;
    } catch {
        return 0;
    }
}

export function footOffset(artwork: any): number {
    try {
        const target = artwork.renderMesh ?? artwork.scene ?? artwork;
        artwork.updateWorldMatrix?.(true, true);
        const box = new Box3().setFromObject(target);
        const y = artwork.getWorldPosition(new Vector3()).y;
        const offset = y - box.min.y;
        return Number.isFinite(offset) && offset > 0 ? offset : 0;
    } catch {
        return 0;
    }
}

export class AvatarWalker {
    readonly artwork: any;
    readonly home: { position: Vector3; yaw: number };
    private phase: Phase = { type: "idle" };
    private yaw: number;
    private savedClips: string[] | null = null;
    private readonly demandKey: string;
    private disposed = false;
    private readonly lift: number;
    private readonly height: number;
    private readonly yawOffset: number;
    /** Whatever its placed rotation holds besides the turn (a tilt). */
    private readonly tilt: Quaternion | null;
    private speed = 0;

    constructor(artwork: Object3D & Record<string, any>) {
        this.artwork = artwork;
        this.lift = footOffset(artwork);
        this.height = avatarHeight(artwork);
        this.yawOffset = modelYawOffset(artwork);
        const placedYaw = yawOf(artwork);
        this.tilt = artwork.quaternion
            ? yawQuaternion(-placedYaw).multiply(artwork.quaternion)
            : null;
        this.yaw = placedYaw - this.yawOffset;
        this.home = { position: this.position, yaw: this.yaw };
        this.demandKey = `ai-avatar-${artwork.userData?.id ?? artwork.uuid}`;
        Emitter.on(Events.UPDATE, this.tick);
    }

    get isMoving() {
        return this.phase.type !== "idle";
    }

    /** World position of its feet. */
    get position() {
        const feet = this.artwork.getWorldPosition(new Vector3());
        feet.y -= this.lift;
        return feet;
    }

    /**
     * Walks to `target` (world space, feet), then turns to `faceYaw` (a world
     * yaw, 0 = +Z) when given. Resolves true on arrival, false if stopped or
     * no route was found.
     */
    async walkTo(target: Point3, faceYaw: number | null = null) {
        this.stop();
        const path = await getPathPlanner().plan(this.position, target);
        if (this.disposed || !path) return false;
        const settings = normalizeAiAvatar(this.artwork.userData?.ai);
        this.speed = walkUnitsPerSecond(settings.walkSpeed, this.height);
        await this.startWalkClip(
            walkClipRate(settings.walkSpeed, settings.stride)
        );
        if (this.disposed) return false;
        return new Promise<boolean>((done) => {
            this.phase = { type: "walk", path, index: 0, face: faceYaw, done };
            RenderDemand.setContinuous(this.demandKey, true);
        });
    }

    /** Turns on the spot toward a world point. */
    faceToward(point: Point3) {
        const here = this.position;
        const dx = point.x - here.x;
        const dz = point.z - here.z;
        if (Math.hypot(dx, dz) < 1e-3) return Promise.resolve(true);
        return this.turnTo(Math.atan2(dx, dz));
    }

    /** Turns on the spot to a world yaw. */
    turnTo(yaw: number) {
        if (this.phase.type === "walk") return Promise.resolve(false);
        this.finish(false);
        return new Promise<boolean>((done) => {
            this.phase = { type: "turn", yaw, done };
            RenderDemand.setContinuous(this.demandKey, true);
        });
    }

    /** Walks back to where it was placed. */
    goHome() {
        return this.walkTo(this.home.position, this.home.yaw);
    }

    /** Stops where it is. */
    stop() {
        this.finish(false);
    }

    /** Stops, puts the avatar back where it was placed, and detaches. */
    dispose() {
        if (this.disposed) return;
        this.stop();
        this.setWorldPosition(this.home.position);
        this.setYaw(this.home.yaw);
        this.disposed = true;
        Emitter.off(Events.UPDATE, this.tick);
    }

    private tick = (delta: number) => {
        const phase = this.phase;
        if (phase.type === "idle" || !(delta > 0)) return;
        // A long hitch (a hidden tab) shouldn't teleport it.
        const dt = Math.min(delta, 0.1);
        if (phase.type === "walk") {
            const step = stepAlongPath(
                this.position,
                phase.path,
                phase.index,
                this.speed * dt
            );
            phase.index = step.index;
            this.setWorldPosition(step.position);
            if (step.heading != null) {
                this.setYaw(
                    turnToward(this.yaw, step.heading, TURN_SPEED * dt)
                );
            }
            if (!step.done) return;
            this.stopWalkClip();
            if (phase.face == null) {
                this.finish(true);
                return;
            }
            this.phase = { type: "turn", yaw: phase.face, done: phase.done };
            return;
        }
        this.setYaw(turnToward(this.yaw, phase.yaw, TURN_SPEED * dt));
        if (Math.abs(angleDelta(this.yaw, phase.yaw)) < 1e-3) this.finish(true);
    };

    private finish(arrived: boolean) {
        const phase = this.phase;
        this.phase = { type: "idle" };
        this.stopWalkClip();
        RenderDemand.setContinuous(this.demandKey, false);
        if (phase.type !== "idle") phase.done(arrived);
    }

    private setWorldPosition(point: Point3) {
        tmp.set(point.x, point.y + this.lift, point.z);
        this.artwork.parent?.worldToLocal(tmp);
        this.artwork.position.copy(tmp);
    }

    private setYaw(yaw: number) {
        this.yaw = yaw;
        const turn = yaw + this.yawOffset;
        if (this.tilt && this.artwork.quaternion) {
            this.artwork.quaternion.copy(
                yawQuaternion(turn).multiply(this.tilt)
            );
        } else if (this.artwork.rotation) {
            this.artwork.rotation.y = turn;
        }
    }

    private async startWalkClip(rate: number) {
        const artwork = this.artwork;
        if (!artwork.isAvatarModel || this.savedClips) return;
        try {
            await artwork.prepareAnimations?.({ [WALK_CLIP]: true });
        } catch {
            // Glides instead of walking.
            return;
        }
        this.savedClips = Object.keys(artwork.activeAnimations || {}).filter(
            (name) => name !== WALK_CLIP
        );
        for (const name of this.savedClips) artwork.stopAnimation?.(name);
        artwork.playAnimation?.(WALK_CLIP);
        const action = artwork.actions?.[WALK_CLIP];
        if (action) action.timeScale = rate;
    }

    private stopWalkClip() {
        const saved = this.savedClips;
        if (!saved) return;
        this.savedClips = null;
        const action = this.artwork.actions?.[WALK_CLIP];
        if (action) action.timeScale = 1;
        this.artwork.stopAnimation?.(WALK_CLIP);
        for (const name of saved) this.artwork.playAnimation?.(name);
    }
}
