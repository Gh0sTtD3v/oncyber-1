// Pure helpers shared by Quick Draw, Shadow Drop and Pump Pop (the "b"
// games): slot layouts and finding which slot this screen plays. No
// three.js, so `node --test` can use them.

/**
 * Slots on an arc that faces a point straight ahead (-z), `spacing` metres
 * apart, centred on x = 0. Returns { x, z, h } per slot, h facing the
 * arc's centre (h = PI faces -z).
 */
export function arcSlots(
    n,
    { spacing = 1.15, radius = 5.8, centerZ = -4 } = {}
) {
    const count = Math.max(1, n);
    const step = spacing / radius;
    const out = [];
    for (let i = 0; i < count; i++) {
        const a = (i - (count - 1) / 2) * step;
        const x = radius * Math.sin(a);
        const z = centerZ + radius * Math.cos(a);
        out.push({
            x: round3(x),
            z: round3(z),
            h: Math.atan2(-x, centerZ - z),
        });
    }
    return out;
}

const round3 = (v) => Math.round(v * 1000) / 1000;

/**
 * Which slot this screen plays. The contract's `setup` names no local
 * player, so take `setup.self` or `me.id` when the director gives one, and
 * otherwise the slot whose spawn point is nearest to where `me` stands
 * (these games don't move the player).
 */
export function findSelf(setup, me, slots) {
    const players = setup.players || [];
    const named = setup.self ?? me?.id;
    if (named != null) {
        const slot = players.indexOf(named);
        if (slot >= 0) return { id: named, slot };
    }
    if (!me || !Number.isFinite(me.x)) return null;
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < players.length && i < slots.length; i++) {
        const d = (slots[i].x - me.x) ** 2 + (slots[i].z - me.z) ** 2;
        if (d < bestD) {
            bestD = d;
            best = i;
        }
    }
    return best >= 0 ? { id: players[best], slot: best } : null;
}

/** Smaller id first (the contract's tie rule). */
export const byId = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, k) => a + (b - a) * k;
