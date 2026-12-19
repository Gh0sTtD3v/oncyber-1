/**
 * Walks a placed avatar (a ModelSpaceArtwork) around the space for its AI:
 * plays its walk clip on the way, turns smoothly, and keeps frames drawing
 * while it moves (the world otherwise renders on demand). Only this
 * visitor's copy moves; nothing is saved.
 */
import { Box3, Object3D, Vector3 } from "three";
import Emitter from "@components/_3DExhibit-v2/three/events/emitter";
import Events from "@components/_3DExhibit-v2/three/events/events";
import { RenderDemand } from "@components/_3DExhibit-v2/three/utils/renderDemand";
import {
    Point3,
    TURN_SPEED,
    WALK_SPEED,
    angleDelta,
    getPathPlanner,
    stepAlongPath,
    turnToward,
} from "./avatarMover";

/**
 * Placed avatars face local +Z at yaw 0 (glTF's forward). Change here if a
 * model turns out to walk backwards.
 */
export const ARTWORK_AVATAR_YAW_OFFSET = 0;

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

    constructor(artwork: Object3D & Record<string, any>) {
        this.artwork = artwork;
        this.lift = footOffset(artwork);
        this.yaw = (artwork.rotation?.y ?? 0) - ARTWORK_AVATAR_YAW_OFFSET;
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
        await this.startWalkClip();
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
                WALK_SPEED * dt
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
        if (this.artwork.rotation) {
            this.artwork.rotation.y = yaw + ARTWORK_AVATAR_YAW_OFFSET;
        }
    }

    private async startWalkClip() {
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
    }

    private stopWalkClip() {
        const saved = this.savedClips;
        if (!saved) return;
        this.savedClips = null;
        this.artwork.stopAnimation?.(WALK_CLIP);
        for (const name of saved) this.artwork.playAnimation?.(name);
    }
}
