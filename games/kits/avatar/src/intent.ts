/**
 * What an avatar is doing beyond where it stands, for other players: where
 * it looks, what its hands hold and reach for, where its hands and feet go
 * while it climbs. Intent, never bones: each device runs the IK itself, so
 * a packet is a few numbers and the same packet works in every game.
 *
 * The room's pose already carries position, heading and the clip (`kit.pose`).
 * This rides in the game's own `net` packets, sent when it changes
 * (`kit.intent()` returns null when nothing changed). Pure data here.
 */

export type P3 = [number, number, number];

export interface AvatarIntent {
    /** Where the head looks, or null. */
    look: P3 | null;
    /** Where each hand reaches, or null. */
    reach: { left: P3 | null; right: P3 | null };
    /** Where each foot goes (climbing), or null. */
    foot: { left: P3 | null; right: P3 | null };
    /** What each hand holds: the game's id for the object, or "". */
    hold: { left: string; right: string };
    /** Hand closure, 0..1. */
    grip: { left: number; right: number };
    /** Tuck, 0..1. */
    crouch: number;
}

/** The packet's kind, so a game can route it among its own. */
export const INTENT_KIND = "avatar-intent";

export const emptyIntent = (): AvatarIntent => ({
    look: null,
    reach: { left: null, right: null },
    foot: { left: null, right: null },
    hold: { left: "", right: "" },
    grip: { left: 0, right: 0 },
    crouch: 0,
});

// Centimetres are plenty for where a hand goes, and keep packets short.
const cm = (n: number) => Math.round(n * 100) / 100;
const point = (p: { x: number; y: number; z: number } | null | undefined) =>
    p ? ([cm(p.x), cm(p.y), cm(p.z)] as P3) : null;
const LIMIT = 1e4;

/** An intent as a small JSON object: `{ k, l?, r?, f?, h?, g?, c? }`. */
export function encodeIntent(intent: AvatarIntent) {
    const out: Record<string, unknown> = { k: INTENT_KIND };
    if (intent.look) out.l = intent.look.map(cm);
    const pair = (a: P3 | null, b: P3 | null) =>
        a || b ? [a ? a.map(cm) : 0, b ? b.map(cm) : 0] : undefined;
    const r = pair(intent.reach.left, intent.reach.right);
    if (r) out.r = r;
    const f = pair(intent.foot.left, intent.foot.right);
    if (f) out.f = f;
    if (intent.hold.left || intent.hold.right)
        out.h = [intent.hold.left, intent.hold.right];
    if (intent.grip.left || intent.grip.right)
        out.g = [cm(intent.grip.left), cm(intent.grip.right)];
    if (intent.crouch) out.c = cm(intent.crouch);
    return out;
}

/** A packet back into an intent, or null when it isn't one. Never throws. */
export function readIntent(data: unknown): AvatarIntent | null {
    const d = data as Record<string, any>;
    if (!d || typeof d !== "object" || d.k !== INTENT_KIND) return null;
    const p3 = (v: unknown): P3 | null =>
        Array.isArray(v) &&
        v.length === 3 &&
        v.every((n) => typeof n === "number" && Math.abs(n) < LIMIT)
            ? (v.slice() as P3)
            : null;
    const pair = (v: unknown) =>
        Array.isArray(v) && v.length === 2
            ? { left: p3(v[0]), right: p3(v[1]) }
            : { left: null, right: null };
    const unit = (n: unknown) =>
        typeof n === "number" && Number.isFinite(n)
            ? Math.min(1, Math.max(0, n))
            : 0;
    const id = (s: unknown) =>
        typeof s === "string" && s.length <= 64 ? s : "";
    return {
        look: p3(d.l),
        reach: pair(d.r),
        foot: pair(d.f),
        hold: Array.isArray(d.h)
            ? { left: id(d.h[0]), right: id(d.h[1]) }
            : { left: "", right: "" },
        grip: Array.isArray(d.g)
            ? { left: unit(d.g[0]), right: unit(d.g[1]) }
            : { left: 0, right: 0 },
        crouch: unit(d.c),
    };
}

/** True when two intents would look the same on screen (within `slack` metres). */
export function sameIntent(a: AvatarIntent, b: AvatarIntent, slack = 0.03) {
    const near = (p: P3 | null, q: P3 | null) =>
        !p || !q
            ? p === q
            : Math.abs(p[0] - q[0]) <= slack &&
              Math.abs(p[1] - q[1]) <= slack &&
              Math.abs(p[2] - q[2]) <= slack;
    return (
        near(a.look, b.look) &&
        near(a.reach.left, b.reach.left) &&
        near(a.reach.right, b.reach.right) &&
        near(a.foot.left, b.foot.left) &&
        near(a.foot.right, b.foot.right) &&
        a.hold.left === b.hold.left &&
        a.hold.right === b.hold.right &&
        Math.abs(a.grip.left - b.grip.left) < 0.1 &&
        Math.abs(a.grip.right - b.grip.right) < 0.1 &&
        Math.abs(a.crouch - b.crouch) < 0.1
    );
}

export { point as intentPoint };
