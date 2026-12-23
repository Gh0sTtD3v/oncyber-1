import {
    TRAVEL_DISSOLVE_AT_MS,
    TRAVEL_DEPARTURE_MS,
} from "./worldTravelTiming";

/**
 * Leaving one world for another (a gallery for a game, a world for a
 * world): the lobby's trip, played where the visitor stands.
 *
 * The world goes dark at once. The avatar settles, winds up and claps as it
 * does in the lobby (`sampleTravelDeparture`), watched from where the
 * visitor's camera already was: it never turns. It only backs straight away
 * when it must (first person, or a party to fit), and is in place on the
 * clap. The crouch that follows is the pose the next world's arrival starts
 * from.
 *
 * Pure rules only: the engine and the page read them, tests hold them.
 */

/** A camera that has to move is in place on the clap, never after it. */
export const WORLD_TRAVEL_CAMERA_MS = TRAVEL_DISSOLVE_AT_MS;
/** Settle, attack and crouch-down, in full: the lobby's own length. */
export const WORLD_TRAVEL_DEPARTURE_MS = TRAVEL_DEPARTURE_MS;
/** The most travellers drawn together. */
export const WORLD_TRAVEL_MAX_TRAVELLERS = 40;

/** Metres between neighbours in a row, and between rows (as in the lobby). */
export const LINEUP_SPACING = 1.3;
export const LINEUP_ROW_DEPTH = 1.5;
/** One row holds this many before the line-up grows in depth. */
export const LINEUP_ROW_MAX = 6;
/** Depth counts for more than width, so a crowd spreads wide like a screen. */
const DEPTH_WEIGHT = 1.9;

type Point = { x: number; y: number; z: number };

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const ease = (value: number) => {
    const x = clamp(value);
    return x * x * (3 - 2 * x);
};

/** 0 as the world goes dark, 1 on the clap. Reduced motion is there at once. */
export function worldTravelCameraMix(elapsedMs: number, reducedMotion = false) {
    if (reducedMotion) return 1;
    return ease(Math.max(0, elapsedMs) / WORLD_TRAVEL_CAMERA_MS);
}

export interface LineupSlot {
    /** Steps to the visitor's right (negative: left). Half steps in odd rows. */
    side: number;
    /** Rows ahead of the visitor (negative: behind, nearer the camera). */
    row: number;
}

/**
 * Where each traveller stands, the visitor first and at the centre. Everyone
 * faces the way the visitor faces.
 *
 * Up to six stand in one row, the others alternating right and left of the
 * visitor. More than six stand in staggered rows, each row in the gaps of
 * its neighbours, filled from the visitor outwards so any number is a
 * balanced block around them. Nobody stands straight behind the visitor,
 * between them and the camera.
 */
export function travelLineup(count: number): LineupSlot[] {
    const total = Math.min(
        WORLD_TRAVEL_MAX_TRAVELLERS,
        Math.max(0, Math.floor(Number.isFinite(count) ? count : 0))
    );
    if (total <= LINEUP_ROW_MAX)
        return Array.from({ length: total }, (_, index) => {
            const step = Math.ceil(index / 2);
            return { side: index % 2 ? step : -step || 0, row: 0 };
        });
    const candidates: (LineupSlot & { cost: number })[] = [];
    for (let row = -8; row <= 8; row++) {
        const odd = Math.abs(row) % 2 === 1;
        for (let step = -24; step <= 24; step++) {
            const side = odd ? step + 0.5 : step;
            if (side === 0 && row < 0) continue;
            const x = side * LINEUP_SPACING;
            const z = row * LINEUP_ROW_DEPTH * DEPTH_WEIGHT;
            candidates.push({ side, row, cost: Math.hypot(x, z) });
        }
    }
    candidates.sort(
        (a, b) =>
            a.cost - b.cost ||
            // Ahead before behind, right before left: one stable order.
            b.row - a.row ||
            b.side - a.side
    );
    return candidates.slice(0, total).map(({ side, row }) => ({ side, row }));
}

/** A slot as metres from the visitor, for an avatar turned by `rotation`
 * (it faces (sin, cos); its right is (cos, -sin)). */
export function lineupOffset(slot: LineupSlot, rotation: number): Point {
    const sin = Math.sin(rotation),
        cos = Math.cos(rotation);
    const right = slot.side * LINEUP_SPACING,
        ahead = slot.row * LINEUP_ROW_DEPTH;
    return {
        x: cos * right + sin * ahead,
        y: 0,
        z: -sin * right + cos * ahead,
    };
}

/** How far the line-up reaches from the visitor, in metres. */
export function lineupExtent(slots: readonly LineupSlot[]) {
    let halfWidth = 0,
        ahead = 0,
        behind = 0;
    for (const slot of slots) {
        halfWidth = Math.max(halfWidth, Math.abs(slot.side) * LINEUP_SPACING);
        ahead = Math.max(ahead, slot.row * LINEUP_ROW_DEPTH);
        behind = Math.max(behind, -slot.row * LINEUP_ROW_DEPTH);
    }
    return { halfWidth, ahead, behind };
}

export interface WorldTravelFraming {
    /** Metres behind the visitor, along the ground. */
    distance: number;
    /** Camera height above the visitor's feet. */
    height: number;
    /** Height above the feet of the point the camera looks at. */
    focusHeight: number;
    /** Metres ahead of the visitor of the point the camera looks at. */
    focusAhead: number;
}

/**
 * The framing the camera stops at: the lobby's own for a small party (4.6 m
 * back plus 0.44 m a companion, 2 m up, looking at 1.05 m), moving back and
 * up only as far as a larger line-up needs to fit the picture, sides and
 * back row included.
 */
export function worldTravelFraming(
    slots: readonly LineupSlot[],
    lens: { fov: number; aspect: number },
    avatarHeight = 1.8
): WorldTravelFraming {
    const scale = avatarHeight > 0.2 ? avatarHeight / 1.8 : 1;
    const { halfWidth, ahead, behind } = lineupExtent(slots);
    const lobby = 4.6 + Math.min(Math.max(0, slots.length - 1), 7) * 0.44;
    const fov = (Math.min(120, Math.max(20, lens.fov || 50)) * Math.PI) / 180;
    const aspect = Math.max(0.4, lens.aspect || 16 / 9);
    const halfHorizontal = Math.atan(Math.tan(fov / 2) * aspect);
    // The widest row has to fit with a shoulder's margin each side, as seen
    // from behind the back row.
    const forWidth =
        (halfWidth + 0.8) / Math.tan(halfHorizontal) + behind + 1.2;
    const distance = Math.max(lobby, forWidth);
    const depth = ahead + behind;
    return {
        distance: distance * scale,
        // Higher over a deep block, so the rows read one above the other.
        height: (2 + depth * 0.42 + (distance - lobby) * 0.12) * scale,
        focusHeight: 1.05 * scale,
        focusAhead: ((ahead - behind) / 2) * scale,
    };
}

/** Closer than this to the avatar's body, the camera cannot see it (first
 * person, or pressed against a wall): it backs away. Measured to the body,
 * feet to head, not along the ground: a camera high overhead looking down
 * sees the avatar well, and stays where it is. */
export const WORLD_TRAVEL_NEAR = 1;

/** How far the camera is from the avatar's body: the upright line from its
 * feet (the origin of a view) to the top of its head. */
export function worldTravelCameraReach(camera: Point, bodyHeight = 1.8) {
    const top = bodyHeight > 0.2 ? bodyHeight : 1.8;
    const y = camera.y < 0 ? camera.y : camera.y > top ? camera.y - top : 0;
    return Math.hypot(camera.x, y, camera.z);
}

type View = { cameraOffset: Point; cameraTargetOffset: Point };

/**
 * The way the visitor's camera looks along the ground, as a rotation in the
 * line-up's convention (turned by it, an avatar faces (sin, cos)). A party
 * lines up along it, so the camera sees every back without turning.
 */
export function worldTravelHeading(start: View): number {
    const x = start.cameraTargetOffset.x - start.cameraOffset.x,
        z = start.cameraTargetOffset.z - start.cameraOffset.z;
    if (Math.hypot(x, z) > 1e-6) return Math.atan2(x, z);
    // Looking straight down: toward the avatar it stands over.
    return Math.hypot(start.cameraOffset.x, start.cameraOffset.z) > 1e-6
        ? Math.atan2(-start.cameraOffset.x, -start.cameraOffset.z)
        : 0;
}

/**
 * The camera at `mix` (0 as the world goes dark, 1 on the clap). It never
 * turns (the owner's rule, 2026-12-19: the trip is watched from behind, as
 * the visitor already stood). Alone and in third person it stays exactly
 * where it was. It moves only when it has to, and then straight back along
 * its own line of sight: out of a first-person view, or away from a party
 * until the whole line-up fits.
 */
export function sampleWorldTravelCamera(
    start: View,
    framing: WorldTravelFraming,
    mix: number,
    travellers = 1
): View {
    const copy = (): View => ({
        cameraOffset: { ...start.cameraOffset },
        cameraTargetOffset: { ...start.cameraTargetOffset },
    });
    // The framing looks at 1.05 m on a 1.8 m body, whatever its size.
    const reach = worldTravelCameraReach(
        start.cameraOffset,
        (framing.focusHeight / 1.05) * 1.8
    );
    if (travellers <= 1 && reach >= WORLD_TRAVEL_NEAR) return copy();
    const t = clamp(mix);
    const heading = worldTravelHeading(start);
    const sin = Math.sin(heading),
        cos = Math.cos(heading);
    const end: View = {
        cameraOffset: {
            x: -sin * framing.distance,
            y: framing.height,
            z: -cos * framing.distance,
        },
        cameraTargetOffset: {
            x: sin * framing.focusAhead,
            y: framing.focusHeight,
            z: cos * framing.focusAhead,
        },
    };
    const lerp = (a: number, b: number) => a + (b - a) * t;
    const between = (a: Point, b: Point): Point => ({
        x: lerp(a.x, b.x),
        y: lerp(a.y, b.y),
        z: lerp(a.z, b.z),
    });
    // Both ends look along the same heading, so every step between does:
    // the picture slides back and tilts, and never swings.
    return {
        cameraOffset: between(start.cameraOffset, end.cameraOffset),
        cameraTargetOffset: between(
            start.cameraTargetOffset,
            end.cameraTargetOffset
        ),
    };
}
