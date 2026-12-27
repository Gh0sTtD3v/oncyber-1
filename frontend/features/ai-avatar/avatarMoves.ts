/**
 * Where an AI character walks when its bot asks to move: to the visitor
 * talking to it, to an artwork's guide spot, somewhere nearby, or back to
 * where it was placed. The visitor running its voice works out the spot
 * (`planMove`); every visitor's copy then walks there on its own, over its
 * own navmesh (`applyMove`), so only the spot travels through the room.
 */
import type { Object3D } from "three";
import { defaultGuideFor } from "@components/_3DExhibit-v2/three/factory/artwork/guideGhost";
import {
    AVATAR_YAW_OFFSET,
    guideWorldPose,
    normalizeGuide,
} from "@components/_3DExhibit-v2/three/factory/artwork/guideSpot";
import { artworkTitle } from "@components/_3DExhibit-v2/three/factory/border/galleryFrame";
import { MAX_ARTWORK_TITLES } from "./spaceArtworks";
import { AvatarWalker } from "./AvatarWalker";
import type { Point3 } from "./avatarMover";
import { UNITS_PER_METRE } from "./navmesh/navmeshConfig";
import { worldNavmesh } from "./navmesh/worldNavmesh";

/** What the bot may ask for. */
export { MOVE_KINDS } from "./avatarTools";

export interface MoveRequest {
    to: string;
    /** For "artwork": its title, as listed to the bot. */
    artwork?: string;
}

/** What every visitor's copy of the character does. */
export type MovePlan =
    | { type: "walk"; x: number; y: number; z: number; face: number | null }
    | { type: "home" }
    | { type: "stop" };

/** How far from a visitor it stops (units). */
const STAND_OFF = 1.3 * UNITS_PER_METRE;
/** How far from its spot it wanders (units). */
const WANDER_RADIUS = 6 * UNITS_PER_METRE;
/** The most artworks listed to the bot by title. */
export { MAX_ARTWORK_TITLES };

const LIMIT = 1e5;
const finite = (n: unknown): n is number =>
    typeof n === "number" && Number.isFinite(n) && Math.abs(n) < LIMIT;

/** A plan as received from the room, checked; null when unusable. */
export function readMovePlan(raw: unknown): MovePlan | null {
    const it = raw as any;
    if (it?.type === "home" || it?.type === "stop") return { type: it.type };
    if (it?.type !== "walk" || !finite(it.x) || !finite(it.y) || !finite(it.z))
        return null;
    return {
        type: "walk",
        x: it.x,
        y: it.y,
        z: it.z,
        face: finite(it.face) ? it.face : null,
    };
}

/** Artworks it can walk to, by title (avatars and untitled ones left out). */
export function walkableArtworks(artworks: any[]) {
    const seen = new Set<string>();
    const list: { title: string; artwork: any }[] = [];
    for (const artwork of artworks) {
        if (!artwork || artwork.isAvatarModel || artwork.userData?.ai) continue;
        const title = artworkTitle(artwork.userData)?.trim();
        const key = title?.toLowerCase();
        if (!title || seen.has(key)) continue;
        seen.add(key);
        list.push({ title, artwork });
        if (list.length >= MAX_ARTWORK_TITLES) break;
    }
    return list;
}

/** The spot `standOff` short of `target`, coming from `from`. */
export function approach(from: Point3, target: Point3, standOff = STAND_OFF) {
    const dx = from.x - target.x;
    const dz = from.z - target.z;
    const length = Math.hypot(dx, dz);
    const k = length > standOff ? standOff / length : 0;
    const spot = {
        x: target.x + dx * k,
        y: target.y,
        z: target.z + dz * k,
    };
    const face = Math.atan2(target.x - spot.x, target.z - spot.z);
    return { spot, face: Number.isFinite(face) ? face : null };
}

/**
 * The spot for a request, or why there is none. `visitor`: the feet of the
 * visitor it should walk to, when one is near.
 */
export async function planMove(
    avatar: Object3D & Record<string, any>,
    request: MoveRequest,
    context: { visitor: Point3 | null; artworks: any[] }
): Promise<{ plan: MovePlan } | { error: string }> {
    const walker = walkerFor(avatar);
    switch (request?.to) {
        case "stop":
            return { plan: { type: "stop" } };
        case "home":
            return { plan: { type: "home" } };
        case "visitor": {
            if (!context.visitor) return { error: "Nobody is near you" };
            const { spot, face } = approach(walker.position, context.visitor);
            return { plan: { type: "walk", ...spot, face } };
        }
        case "artwork": {
            const wanted = (request.artwork || "").trim().toLowerCase();
            const found = walkableArtworks(context.artworks).find(
                (a) => a.title.toLowerCase() === wanted
            );
            if (!found) return { error: "No artwork with that title" };
            const guide =
                normalizeGuide(found.artwork.userData?.guide) ??
                defaultGuideFor(found.artwork);
            const pose = guideWorldPose(found.artwork, guide);
            return {
                plan: {
                    type: "walk",
                    x: pose.position.x,
                    y: pose.position.y,
                    z: pose.position.z,
                    face: pose.rotationY - AVATAR_YAW_OFFSET,
                },
            };
        }
        case "wander": {
            const home = walker.home.position;
            const navmesh = await worldNavmesh();
            const spot = navmesh?.randomAround(home, WANDER_RADIUS) ?? null;
            if (spot) return { plan: { type: "walk", ...spot, face: null } };
            // No walkable area known: a few steps in some direction.
            const angle = Math.random() * Math.PI * 2;
            const step = 2 * UNITS_PER_METRE;
            return {
                plan: {
                    type: "walk",
                    x: home.x + Math.sin(angle) * step,
                    y: home.y,
                    z: home.z + Math.cos(angle) * step,
                    face: null,
                },
            };
        }
        default:
            return { error: "Not a place to walk to" };
    }
}

/** Walks this visitor's copy of the character. Resolves on arrival (true). */
export function applyMove(
    avatar: Object3D & Record<string, any>,
    plan: MovePlan
): Promise<boolean> {
    const walker = walkerFor(avatar);
    if (plan.type === "stop") {
        walker.stop();
        return Promise.resolve(true);
    }
    if (plan.type === "home") return walker.goHome();
    return walker.walkTo({ x: plan.x, y: plan.y, z: plan.z }, plan.face);
}

// --- one walker per character ------------------------------------------

const walkers = new Map<string, AvatarWalker>();

export function walkerFor(avatar: Object3D & Record<string, any>) {
    const id = avatar.userData?.id ?? avatar.uuid;
    let walker = walkers.get(id);
    if (walker && walker.artwork !== avatar) {
        // The space was reloaded: a new object for the same avatar.
        walker.dispose();
        walker = undefined;
    }
    if (!walker) {
        walker = new AvatarWalker(avatar);
        walkers.set(id, walker);
    }
    return walker;
}

/** True once it has walked away from its spot (or is walking). */
export function hasWalker(id: string) {
    return walkers.has(id);
}

/** Puts every character back where it was placed and lets go of them. */
export function disposeWalkers() {
    walkers.forEach((walker) => walker.dispose());
    walkers.clear();
}

if (process.env.NODE_ENV === "development" && typeof window !== "undefined") {
    // For checking walking from the console while developing.
    (window as any).$aiWalk = {
        planMove,
        applyMove,
        walkerFor,
        worldNavmesh,
        // The test walk (walkDemo.ts), around the visitor.
        demo: async (name?: string) => {
            const { walkDemo } = await import("./walkDemo");
            const player = (window as any).$p;
            if (!player) return false;
            let scene = player;
            while (scene.parent) scene = scene.parent;
            return walkDemo(scene, player.position, name);
        },
    };
}
