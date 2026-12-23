/**
 * Who hears whom in a room with voice. One rule for every place (game rooms,
 * galleries, later the lobby): the room server runs it a few times a second
 * and tells each browser which people to keep a voice connection with, and
 * which of them hear its microphone.
 *
 * Pure: no imports, no clock. Distances are in metres; `unitsPerMeter`
 * converts a room's own units.
 *
 * - Hearing circle: each listener's circle grows until it holds about
 *   `targetVoices` people (never below `minRadius`, never past `maxRadius`)
 *   and changes at most `radiusRate` metres a second.
 * - Talk links carry a microphone. Warm links are open connections with the
 *   microphone paused, so walking closer resumes a voice without a handshake.
 * - Areas: `group` (everyone in it heard whatever the distance, outsiders
 *   murmur), `private` (outside silent both ways), `stage` (its speakers
 *   reach every listener in it), `open` (a label only).
 *
 * Plan: docs/voice-crowded-worlds.md
 */

export type VoiceAreaMode = "open" | "group" | "private" | "stage";

export type VoiceShape = { kind: "circle"; x: number; z: number; r: number } | { kind: "box"; x: number; z: number; w: number; d: number };

export interface VoiceArea {
    id: string;
    mode: VoiceAreaMode;
    /** Where the area is; none for a logical group (a crew, a table). */
    shape?: VoiceShape;
    /** People placed in the area whatever their position. */
    members?: string[];
    /** Stage areas: who reaches everyone in it. */
    speakers?: string[];
}

export interface VoicePerson {
    id: string;
    /** Room units. */
    x: number;
    z: number;
    /** The browser listens for voice. */
    ready: boolean;
    /** Microphone off: nobody needs to hear them, connections stay warm. */
    muted?: boolean;
    phone?: boolean;
    /** Sharing a screen or a stream: connected to everyone in reach. */
    sharing?: boolean;
    /** Measured upload, for how many listeners a stage speaker can reach. */
    uploadKbps?: number;
}

export interface VoiceRules {
    unitsPerMeter: number;
    minRadius: number;
    maxRadius: number;
    targetVoices: number;
    /** Most people one listener hears at once. */
    talk: number;
    /** Extra open connections with the microphone paused. */
    warm: number;
    phoneTalk: number;
    phoneWarm: number;
    /** A heard voice stays heard this far past the circle. */
    keep: number;
    /** Warm connections open this far past the circle... */
    warmReach: number;
    /** ...and close this much further out. */
    warmKeep: number;
    /** Metres a second the circle may grow or shrink. */
    radiusRate: number;
    /** Distance credit for a link already open, so near-ties don't swap. */
    keptBonus: number;
    /** An area shape keeps you this far past its edge. */
    areaMargin: number;
    /** Time inside (or outside) a shape before it counts. */
    areaDwellMs: number;
    /** Listeners a stage speaker reaches; per microphone copy 24 kbps. */
    stageReach: number;
    phoneStageReach: number;
    /** Volume of voices outside your group area. */
    murmur: number;
    /** Lowest volume while the circle is not full (few people around). */
    fewFloor: number;
}

export const VOICE_RULES: VoiceRules = {
    unitsPerMeter: 1,
    minRadius: 20,
    maxRadius: 100,
    targetVoices: 8,
    talk: 8,
    warm: 6,
    phoneTalk: 6,
    phoneWarm: 4,
    keep: 4,
    warmReach: 10,
    warmKeep: 6,
    radiusRate: 3,
    keptBonus: 2,
    areaMargin: 1,
    areaDwellMs: 750,
    stageReach: 100,
    phoneStageReach: 30,
    murmur: 0.2,
    fewFloor: 0.25,
};

/** Kbps one copy of a microphone takes, for stage reach. */
export const MIC_KBPS = 24;
export const MAX_AREAS = 32;
export const MAX_STAGE_SPEAKERS = 8;

export type VoiceMode = "near" | "area" | "murmur" | "stage";

export interface VoicePeer {
    id: string;
    /** This person hears that peer. */
    hear: boolean;
    /** That peer hears this person: send the microphone. */
    send: boolean;
    mode: VoiceMode;
}

export interface VoiceView {
    /** Hearing circle, metres. */
    radius: number;
    /** Volume never goes below this for a heard voice in the open. */
    floor: number;
    area: { id: string; mode: VoiceAreaMode; count: number } | null;
    peers: VoicePeer[];
}

/** What one plan keeps for the next. Make one per room and pass it each time. */
export interface VoiceMemory {
    radius: Map<string, number>;
    /** listener -> speakers heard */
    hears: Map<string, Set<string>>;
    /** symmetric open connections */
    links: Map<string, Set<string>>;
    area: Map<string, string | null>;
    pending: Map<string, { area: string | null; since: number }>;
}

/**
 * How many listeners one stage speaker's upload can carry: a copy of the
 * microphone per listener, 80% of the measured upload, never below the
 * phone reach. Shared by every room server that runs a stage.
 */
export function stageReach(person: { phone?: boolean; uploadKbps?: number }, rules: VoiceRules = VOICE_RULES) {
    const reach = person.phone ? rules.phoneStageReach : rules.stageReach;
    if (!person.uploadKbps || !(person.uploadKbps > 0)) return reach;
    return Math.min(reach, Math.max(rules.phoneStageReach, Math.floor((person.uploadKbps * 0.8) / MIC_KBPS)));
}

export function voiceMemory(): VoiceMemory {
    return { radius: new Map(), hears: new Map(), links: new Map(), area: new Map(), pending: new Map() };
}

const inShape = (shape: VoiceShape, x: number, z: number, margin: number) => (shape.kind === "circle" ? Math.hypot(x - shape.x, z - shape.z) <= shape.r + margin : Math.abs(x - shape.x) <= shape.w / 2 + margin && Math.abs(z - shape.z) <= shape.d / 2 + margin);

interface Entry {
    p: VoicePerson;
    x: number;
    z: number;
    area: VoiceArea | null;
    radius: number;
    talk: number;
    budget: number;
    links: Set<string>;
    stageLinks: number;
    /** Order by id, for ties. */
    i: number;
}

/**
 * Plans voice for everyone in a room. `dt` is seconds since the last plan
 * (bounds how fast circles change); `now` is milliseconds (area dwell).
 * Returns a view per ready person.
 */
export function planVoice(people: VoicePerson[], areas: VoiceArea[], memory: VoiceMemory, now: number, dt: number, rules: VoiceRules = VOICE_RULES): Map<string, VoiceView> {
    const unit = rules.unitsPerMeter > 0 ? rules.unitsPerMeter : 1;
    const byId = new Map<string, VoiceArea>();
    for (const area of areas.slice(0, MAX_AREAS)) if (area && typeof area.id === "string" && !byId.has(area.id)) byId.set(area.id, area);
    const ready = people.filter((p) => p.ready).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const entries = new Map<string, Entry>();

    // Areas: a logical membership counts at once, a shape after a short dwell.
    for (const p of ready) {
        const x = p.x / unit,
            z = p.z / unit;
        let area: VoiceArea | null = null;
        for (const a of byId.values())
            if (a.members?.includes(p.id)) {
                area = a;
                break;
            }
        if (area) {
            memory.area.set(p.id, area.id);
            memory.pending.delete(p.id);
        } else {
            const currentId = memory.area.get(p.id) ?? null;
            const current = currentId ? byId.get(currentId) ?? null : null;
            let wanted: VoiceArea | null = null;
            if (current?.shape && inShape(current.shape, x, z, rules.areaMargin)) wanted = current;
            else
                for (const a of byId.values())
                    if (a.shape && inShape(a.shape, x, z, 0)) {
                        wanted = a;
                        break;
                    }
            // A logical area is left at once; a shape is entered or left after a dwell.
            let settled = current?.shape ? current : null;
            if (!memory.area.has(p.id)) settled = wanted;
            if ((wanted?.id ?? null) === (settled?.id ?? null)) memory.pending.delete(p.id);
            else {
                const pending = memory.pending.get(p.id);
                if (!pending || pending.area !== (wanted?.id ?? null)) memory.pending.set(p.id, { area: wanted?.id ?? null, since: now });
                else if (now - pending.since >= rules.areaDwellMs) {
                    settled = wanted;
                    memory.pending.delete(p.id);
                }
            }
            memory.area.set(p.id, settled?.id ?? null);
            area = settled;
        }
        const talk = p.phone ? rules.phoneTalk : rules.talk;
        entries.set(p.id, { p, x, z, area, radius: rules.maxRadius, talk, budget: talk + (p.phone ? rules.phoneWarm : rules.warm), links: new Set(), stageLinks: 0, i: entries.size });
    }

    // Every distance once.
    const list = [...entries.values()];
    const n = list.length;
    const table = new Float64Array(n * n);
    for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++) {
            const dx = list[i].x - list[j].x,
                dz = list[i].z - list[j].z;
            const d = Math.sqrt(dx * dx + dz * dz);
            table[i * n + j] = d;
            table[j * n + i] = d;
        }
    const dist = (a: Entry, b: Entry) => table[a.i * n + b.i];
    const isPrivate = (e: Entry) => e.area?.mode === "private";
    // Can listener l ever hear speaker s, and how?
    const relation = (l: Entry, s: Entry): VoiceMode | null => {
        if (isPrivate(l) || isPrivate(s)) return l.area === s.area ? "area" : null;
        if (l.area && l.area === s.area && l.area.mode === "group") return "area";
        const lGroup = l.area?.mode === "group",
            sGroup = s.area?.mode === "group";
        if (lGroup || sGroup) return "murmur";
        return "near";
    };

    // Hearing circles, sized by how many could be heard nearby.
    const scratch = new Float64Array(n);
    for (const l of list) {
        let count = 0;
        for (const s of list) {
            if (s === l) continue;
            const d = dist(l, s);
            if (d <= rules.maxRadius && relation(l, s) === "near") scratch[count++] = d;
        }
        const near = scratch.subarray(0, count).sort();
        const target = count >= rules.targetVoices ? near[rules.targetVoices - 1] + 1 : rules.maxRadius;
        const clamped = Math.min(rules.maxRadius, Math.max(rules.minRadius, target));
        const previous = memory.radius.get(l.p.id);
        const step = Math.max(0, rules.radiusRate * dt);
        l.radius = previous === undefined ? clamped : previous + Math.max(-step, Math.min(step, clamped - previous));
    }

    const stageOf = (e: Entry) => (e.area?.mode === "stage" ? e.area : null);
    const isStageSpeaker = (e: Entry) => {
        const stage = stageOf(e);
        return !!stage && (stage.speakers || []).slice(0, MAX_STAGE_SPEAKERS).includes(e.p.id);
    };

    // Who each listener hears, by score (lower first).
    type Edge = { l: Entry; s: Entry; mode: VoiceMode; score: number };
    const edges: Edge[] = [];
    for (const l of list) {
        const kept = memory.hears.get(l.p.id);
        const ranked: Edge[] = [];
        for (const s of list) {
            if (s === l || s.p.muted) continue;
            if (isStageSpeaker(s) && stageOf(s) === stageOf(l)) continue; // stage links below
            const d = dist(l, s);
            const was = !!kept?.has(s.p.id);
            const far = d > l.radius + (was ? rules.keep : 0);
            if (far && !l.area && !s.area) continue;
            const mode = relation(l, s);
            if (!mode || (mode !== "area" && far)) continue;
            ranked.push({ l, s, mode, score: (mode === "area" ? -1e6 : 0) + d - (was ? rules.keptBonus : 0) });
        }
        ranked.sort((a, b) => a.score - b.score || a.s.i - b.s.i);
        edges.push(...ranked.slice(0, l.talk));
    }
    edges.sort((a, b) => a.score - b.score || a.l.i - b.l.i || a.s.i - b.s.i);

    const hears = new Map<string, Map<string, VoiceMode>>();
    const link = (a: Entry, b: Entry) => {
        a.links.add(b.p.id);
        b.links.add(a.p.id);
    };
    const room = (e: Entry) => e.links.size - e.stageLinks < e.budget;
    for (const { l, s, mode } of edges) {
        if (!l.links.has(s.p.id)) {
            if (!room(l) || !room(s)) continue;
            link(l, s);
        }
        if (!hears.has(l.p.id)) hears.set(l.p.id, new Map());
        hears.get(l.p.id)!.set(s.p.id, mode);
    }

    // Stage speakers reach the listeners in their stage, nearest first.
    for (const s of list) {
        if (!isStageSpeaker(s) || s.p.muted) continue;
        const stage = stageOf(s)!;
        const reach = stageReach(s.p, rules);
        // Fellow speakers first: they hear each other whatever the reach.
        const fellows = (x: Entry) => (isStageSpeaker(x) ? 0 : 1);
        const listeners = list.filter((l) => l !== s && stageOf(l) === stage).sort((a, b) => fellows(a) - fellows(b) || dist(s, a) - dist(s, b) || (a.p.id < b.p.id ? -1 : 1));
        const speakers = listeners.filter((l) => fellows(l) === 0).length;
        for (const l of listeners.slice(0, reach + speakers)) {
            if (!l.links.has(s.p.id)) {
                link(l, s);
                l.stageLinks++;
                s.stageLinks++;
            }
            if (!hears.has(l.p.id)) hears.set(l.p.id, new Map());
            hears.get(l.p.id)!.set(s.p.id, "stage");
        }
    }

    // A screen or stream reaches everyone in reach of its sharer, without a mic.
    for (const s of list) {
        if (!s.p.sharing) continue;
        const reach = s.p.phone ? rules.phoneStageReach : rules.stageReach;
        const listeners = list.filter((l) => l !== s && relation(l, s) !== null).sort((a, b) => dist(s, a) - dist(s, b) || (a.p.id < b.p.id ? -1 : 1));
        for (const l of listeners.slice(0, reach))
            if (!l.links.has(s.p.id)) {
                link(l, s);
                l.stageLinks++;
                s.stageLinks++;
            }
    }

    // Warm connections: just past the circle, nearest first, within budgets.
    const warm: Array<{ a: Entry; b: Entry; score: number }> = [];
    for (const a of list) {
        const before = memory.links.get(a.p.id);
        for (const b of list) {
            if (a.i >= b.i || a.links.has(b.p.id)) continue;
            const was = !!before?.has(b.p.id);
            const d = dist(a, b);
            const reach = Math.max(a.radius, b.radius) + rules.warmReach + (was ? rules.warmKeep : 0);
            if (d > reach || relation(a, b) === null || relation(b, a) === null) continue;
            warm.push({ a, b, score: d - (was ? rules.keptBonus : 0) });
        }
    }
    warm.sort((x, y) => x.score - y.score || x.a.i - y.a.i || x.b.i - y.b.i);
    for (const { a, b } of warm) if (room(a) && room(b)) link(a, b);

    // Views, and what the next plan remembers.
    const counts = new Map<VoiceArea, number>();
    for (const e of list) if (e.area) counts.set(e.area, (counts.get(e.area) || 0) + 1);
    const views = new Map<string, VoiceView>();
    memory.hears.clear();
    memory.links.clear();
    for (const e of list) {
        const mine = hears.get(e.p.id) || new Map<string, VoiceMode>();
        const peers: VoicePeer[] = [...e.links].sort().map((id) => {
            const theirs = hears.get(id);
            const send = !!theirs?.has(e.p.id);
            const mode = mine.get(id) || theirs?.get(e.p.id) || relation(e, entries.get(id)!) || "near";
            return { id, hear: mine.has(id), send, mode };
        });
        let near = 0;
        for (const s of list) if (s !== e && relation(e, s) === "near" && dist(e, s) <= rules.maxRadius) near++;
        views.set(e.p.id, {
            radius: Math.round(e.radius * 10) / 10,
            floor: near < rules.targetVoices ? rules.fewFloor : 0,
            area: e.area ? { id: e.area.id, mode: e.area.mode, count: counts.get(e.area) || 0 } : null,
            peers,
        });
        memory.radius.set(e.p.id, e.radius);
        memory.hears.set(e.p.id, new Set(mine.keys()));
        memory.links.set(e.p.id, new Set(e.links));
    }
    for (const id of [...memory.radius.keys()]) if (!entries.has(id)) memory.radius.delete(id);
    for (const id of [...memory.area.keys()])
        if (!entries.has(id)) {
            memory.area.delete(id);
            memory.pending.delete(id);
        }
    return views;
}

/** Bits of a peer in the wire form of a view. */
export const PEER_HEAR = 1,
    PEER_SEND = 2,
    PEER_AREA = 4,
    PEER_MURMUR = 8,
    PEER_STAGE = 16;

/** The compact form a view travels in: `voice-plan` messages. */
export function encodeView(view: VoiceView, unitsPerMeter: number) {
    return {
        r: view.radius,
        f: view.floor,
        u: unitsPerMeter,
        a: view.area ? [view.area.id, view.area.mode, view.area.count] : null,
        p: view.peers.map((peer) => [peer.id, (peer.hear ? PEER_HEAR : 0) | (peer.send ? PEER_SEND : 0) | (peer.mode === "area" ? PEER_AREA : peer.mode === "murmur" ? PEER_MURMUR : peer.mode === "stage" ? PEER_STAGE : 0)]),
    };
}

/** Checks one area a browser sent. Returns a clean copy or null. */
export function readArea(value: any): VoiceArea | null {
    if (!value || typeof value !== "object") return null;
    const id = value.id;
    if (typeof id !== "string" || !/^[\w:.-]{1,64}$/.test(id)) return null;
    if (!["open", "group", "private", "stage"].includes(value.mode)) return null;
    const area: VoiceArea = { id, mode: value.mode };
    const n = (v: any, max = 1e5) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= max;
    const s = value.shape;
    if (s && s.kind === "circle" && n(s.x) && n(s.z) && n(s.r) && s.r > 0) area.shape = { kind: "circle", x: s.x, z: s.z, r: s.r };
    else if (s && s.kind === "box" && n(s.x) && n(s.z) && n(s.w) && n(s.d) && s.w > 0 && s.d > 0) area.shape = { kind: "box", x: s.x, z: s.z, w: s.w, d: s.d };
    else if (s) return null;
    return area;
}
