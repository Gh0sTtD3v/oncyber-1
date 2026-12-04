// Motion matching (Clavet 2016; Holden et al. 2020): every tenth of a
// second, find the captured frame whose feet and future path best fit what
// the player is asking for, and play on from there. Jumps between frames are
// hidden by inertialization (Bollo 2016): the difference is kept as an
// offset that springs away, so no two poses are ever blended.
//
// The database comes from match/build.ts: rotations on the VRM normalized
// humanoid, distances in hip heights, 30 frames a second.
import * as THREE from "three";

export interface MatchDatabase {
    fps: number;
    frames: number;
    bones: string[];
    parents: number[];
    ahead: number[];
    features: number;
    ranges: [number, number][];
    names: string[];
    rotations: Float32Array;
    hips: Float32Array;
    roots: Float32Array;
    raw: Float32Array;
    contacts: Uint8Array;
}

export function readDatabase(bytes: ArrayBuffer | Uint8Array): MatchDatabase {
    const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    if (view.getUint32(0, false) !== 0x4d4d4442)
        throw new Error("not a motion database");
    const length = view.getUint32(4, true);
    const header = JSON.parse(
        new TextDecoder().decode(data.subarray(8, 8 + length))
    );
    const head = Math.ceil((8 + length) / 4) * 4;
    // Copy out, so each array starts aligned whatever the source buffer.
    const take = <T>(
        key: string,
        Type: { new (b: ArrayBuffer): T; BYTES_PER_ELEMENT: number }
    ) => {
        const [offset, count] = header.layout[key];
        const start = data.byteOffset + head + offset;
        return new Type(
            data.buffer.slice(start, start + count * Type.BYTES_PER_ELEMENT)
        );
    };
    return {
        fps: header.fps,
        frames: header.frames,
        bones: header.bones,
        parents: header.parents,
        ahead: header.ahead,
        features: header.features,
        ranges: header.ranges,
        names: header.names,
        rotations: take("rotations", Float32Array),
        hips: take("hips", Float32Array),
        roots: take("roots", Float32Array),
        raw: take("features", Float32Array),
        contacts: take("contacts", Uint8Array),
    };
}

/** How much each part of a frame counts in the search. */
export interface MatchWeights {
    feet: number;
    feetVelocity: number;
    hipsVelocity: number;
    path: number;
    facing: number;
}
export const DEFAULT_WEIGHTS: MatchWeights = {
    feet: 0.75,
    feetVelocity: 1,
    hipsVelocity: 1,
    path: 1,
    facing: 1.5,
};

/** Which weight each feature uses, in the order match/build.ts writes. */
function groupsOf(db: MatchDatabase): (keyof MatchWeights)[] {
    const groups: (keyof MatchWeights)[] = [];
    for (let i = 0; i < 6; i++) groups.push("feet");
    for (let i = 0; i < 6; i++) groups.push("feetVelocity");
    for (let i = 0; i < 3; i++) groups.push("hipsVelocity");
    for (const _ of db.ahead) groups.push("path", "path", "facing", "facing");
    return groups;
}

/** Features scaled so each group counts by its weight, whatever its units. */
export function normalize(db: MatchDatabase, weights = DEFAULT_WEIGHTS) {
    const n = db.frames,
        m = db.features;
    const groups = groupsOf(db);
    const mean = new Float32Array(m),
        scale = new Float32Array(m);
    for (let i = 0; i < n; i++)
        for (let k = 0; k < m; k++) mean[k] += db.raw[i * m + k] / n;
    // One spread per group (Holden), so a group's axes keep their ratios.
    const spread: Record<string, { sum: number; count: number }> = {};
    for (let k = 0; k < m; k++) {
        const g = (spread[groups[k]] ||= { sum: 0, count: 0 });
        for (let i = 0; i < n; i++) g.sum += (db.raw[i * m + k] - mean[k]) ** 2;
        g.count += n;
    }
    for (let k = 0; k < m; k++) {
        const g = spread[groups[k]];
        const std = Math.sqrt(g.sum / g.count) || 1;
        scale[k] = weights[groups[k]] / std;
    }
    const features = new Float32Array(n * m);
    for (let i = 0; i < n; i++)
        for (let k = 0; k < m; k++)
            features[i * m + k] = (db.raw[i * m + k] - mean[k]) * scale[k];
    return { features, mean, scale };
}

// --- Springs (Holden, "Spring-It-On", 2021) ---

const LN2x4 = 4 * Math.LN2;
const damping = (halflife: number) => LN2x4 / (halflife + 1e-5);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** One axis of a critically damped spring toward a velocity. */
function springVelocity(
    s: { x: number; v: number; a: number },
    goal: number,
    halflife: number,
    dt: number
) {
    const y = damping(halflife) / 2;
    const j0 = s.v - goal;
    const j1 = s.a + j0 * y;
    const e = Math.exp(-y * dt);
    return {
        x:
            e * (-j1 / (y * y) + (-j0 - j1 * dt) / y) +
            j1 / (y * y) +
            j0 / y +
            goal * dt +
            s.x,
        v: e * (j0 + j1 * dt) + goal,
        a: e * (s.a - j1 * y * dt),
    };
}

/** A critically damped spring on an angle, toward a goal angle. */
function springAngle(
    s: { x: number; v: number },
    goal: number,
    halflife: number,
    dt: number
) {
    const y = damping(halflife) / 2;
    const j0 = wrap(s.x - goal);
    const j1 = s.v + j0 * y;
    const e = Math.exp(-y * dt);
    return {
        x: goal + e * (j0 + j1 * dt),
        v: e * (s.v - j1 * y * dt),
    };
}

// Quaternion offsets live as scaled angle-axis vectors while they decay.
const logOf = (q: THREE.Quaternion, out: THREE.Vector3) => {
    const w = Math.min(1, Math.max(-1, q.w < 0 ? -q.w : q.w));
    const sign = q.w < 0 ? -1 : 1;
    const half = Math.acos(w);
    const s = Math.sin(half);
    const k = s < 1e-6 ? 2 : (2 * half) / s;
    return out.set(q.x * sign * k, q.y * sign * k, q.z * sign * k);
};
const expOf = (v: THREE.Vector3, out: THREE.Quaternion) => {
    const half = v.length() / 2;
    const k = half < 1e-6 ? 0.5 : Math.sin(half) / (2 * half);
    return out.set(v.x * k, v.y * k, v.z * k, Math.cos(half)).normalize();
};

/** Decays an offset (and its velocity) to nothing, critically damped. */
function decay(
    x: THREE.Vector3,
    v: THREE.Vector3,
    halflife: number,
    dt: number
) {
    const y = damping(halflife) / 2;
    const e = Math.exp(-y * dt);
    const j1x = v.x + x.x * y,
        j1y = v.y + x.y * y,
        j1z = v.z + x.z * y;
    x.set(e * (x.x + j1x * dt), e * (x.y + j1y * dt), e * (x.z + j1z * dt));
    v.set(
        e * (v.x - j1x * y * dt),
        e * (v.y - j1y * y * dt),
        e * (v.z - j1z * y * dt)
    );
}

export interface MatchInput {
    /** Wanted ground velocity, world x and z, metres a second. */
    x: number;
    z: number;
    /** Wanted facing (radians, 0 is +z); kept when absent. */
    facing?: number;
}

export interface MatchOptions {
    /** The avatar's hips height over its feet, in metres. */
    hipHeight: number;
    weights?: MatchWeights;
    /** Seconds between searches. */
    every?: number;
    /** Halflife of a jump's offset. */
    blend?: number;
    /** Halflives of the wanted path. */
    moveHalflife?: number;
    turnHalflife?: number;
}

/** Plays a database on one avatar. Each update gives a pose to apply. */
export class MotionMatcher {
    readonly db: MatchDatabase;
    readonly bones: number;
    /** Local rotation per bone, normalized rig, after the jump offsets. */
    readonly pose: THREE.Quaternion[];
    /** Hips in the character's frame, metres. */
    readonly hips = new THREE.Vector3();
    /** The character on the ground: where it stands and which way it faces. */
    position = new THREE.Vector3();
    yaw = 0;
    /** The frame playing (fractional) and what the last search chose. */
    frame = 0;
    lastCost = 0;
    lastJump = -1;
    searches = 0;

    private features: Float32Array;
    private mean: Float32Array;
    private scale: Float32Array;
    private hipHeight: number;
    private every: number;
    private blend: number;
    private moveHalflife: number;
    private turnHalflife: number;
    private sinceSearch = Infinity;
    private wantFacing: number | null = null;
    /** The wanted path: a spring per axis, and one for facing. */
    private sx = { x: 0, v: 0, a: 0 };
    private sz = { x: 0, v: 0, a: 0 };
    private sr = { x: 0, v: 0 };
    private offsets: THREE.Vector3[];
    private offsetVelocities: THREE.Vector3[];
    private hipsOffset = new THREE.Vector3();
    private hipsOffsetVelocity = new THREE.Vector3();
    private usable: Uint8Array;
    private query: Float32Array;

    constructor(db: MatchDatabase, options: MatchOptions) {
        this.db = db;
        this.bones = db.bones.length;
        this.hipHeight = options.hipHeight;
        this.every = options.every ?? 0.1;
        this.blend = options.blend ?? 0.1;
        this.moveHalflife = options.moveHalflife ?? 0.27;
        this.turnHalflife = options.turnHalflife ?? 0.2;
        const n = normalize(db, options.weights);
        this.features = n.features;
        this.mean = n.mean;
        this.scale = n.scale;
        this.pose = db.bones.map(() => new THREE.Quaternion());
        this.offsets = db.bones.map(() => new THREE.Vector3());
        this.offsetVelocities = db.bones.map(() => new THREE.Vector3());
        this.query = new Float32Array(db.features);
        // A frame may be jumped to when its take has a second left after it.
        const tail = Math.max(...db.ahead) + 1;
        this.usable = new Uint8Array(db.frames);
        for (const [a, b] of db.ranges)
            for (let i = a; i < b - tail; i++) this.usable[i] = 1;
        // Begin standing: the frame whose feet move least, path still.
        let best = 0,
            low = Infinity;
        for (let i = 0; i < db.frames; i++) {
            if (!this.usable[i]) continue;
            const r = db.raw.subarray(i * db.features, (i + 1) * db.features);
            let s = 0;
            for (let k = 6; k < r.length; k++)
                s += k >= 15 && (k - 15) % 4 >= 2 ? 0 : r[k] * r[k];
            if (s < low) (low = s), (best = i);
        }
        this.frame = best;
        this.sample(this.frame, this.pose, this.hips);
    }

    /** Where the character stands now, and its facing. */
    place(x: number, z: number, yaw: number) {
        this.position.set(x, 0, z);
        this.yaw = yaw;
        this.sx = { x, v: 0, a: 0 };
        this.sz = { x: z, v: 0, a: 0 };
        this.sr = { x: yaw, v: 0 };
        this.wantFacing = yaw;
    }

    /** The wanted path's next points, for drawing: world x, z, yaw. */
    predict(input: MatchInput) {
        const goal = this.goalFacing(input);
        return this.db.ahead.map((k) => {
            const t = k / this.db.fps;
            const x = springVelocity(this.sx, input.x, this.moveHalflife, t);
            const z = springVelocity(this.sz, input.z, this.moveHalflife, t);
            const r = springAngle(this.sr, goal, this.turnHalflife, t);
            return { x: x.x, z: z.x, yaw: r.x };
        });
    }

    private goalFacing(input: MatchInput) {
        if (input.facing !== undefined) this.wantFacing = input.facing;
        else if (Math.hypot(input.x, input.z) > 0.2)
            this.wantFacing = Math.atan2(input.x, input.z);
        return this.wantFacing ?? this.yaw;
    }

    update(dt: number, input: MatchInput) {
        const db = this.db;
        const before = this.goalFacing(input);
        const moving = Math.hypot(this.sx.v, this.sz.v);
        // Search on a clock, and at once when the ask changes a lot.
        const asked = Math.hypot(input.x - this.sx.v, input.z - this.sz.v);
        this.sinceSearch += dt;
        const end = !this.usable[Math.floor(this.frame) + 1];
        if (
            this.sinceSearch >= this.every ||
            end ||
            (asked > 0.5 && this.sinceSearch > 0.05) ||
            Math.abs(wrap(before - this.sr.x)) > 0.6 + (moving < 0.2 ? 0 : 1)
        ) {
            this.sinceSearch = 0;
            this.search(input);
        }
        // Step the wanted path.
        this.sx = springVelocity(this.sx, input.x, this.moveHalflife, dt);
        this.sz = springVelocity(this.sz, input.z, this.moveHalflife, dt);
        this.sr = springAngle(this.sr, before, this.turnHalflife, dt);
        // Play on: the frame advances, the character moves as the capture
        // moved, then leans toward the wanted path so it never strays far.
        const from = this.frame;
        this.frame = Math.min(this.frame + dt * db.fps, this.lastUsable(from));
        const a = this.rootAt(from),
            b = this.rootAt(this.frame);
        const dx = b.x - a.x,
            dz = b.z - a.z;
        const c = Math.cos(this.yaw - a.yaw),
            s = Math.sin(this.yaw - a.yaw);
        this.position.x += (dx * c + dz * s) * this.hipHeight;
        this.position.z += (-dx * s + dz * c) * this.hipHeight;
        this.yaw = wrap(this.yaw + wrap(b.yaw - a.yaw));
        // Pull toward the path: a little each frame, never more than 30 cm.
        const pull = 1 - Math.exp((-dt * LN2x4) / 0.4 / 2);
        const gx = this.sx.x - this.position.x,
            gz = this.sz.x - this.position.z;
        this.position.x += gx * pull;
        this.position.z += gz * pull;
        this.yaw = wrap(this.yaw + wrap(this.sr.x - this.yaw) * pull);
        const far = Math.hypot(
            this.position.x - this.sx.x,
            this.position.z - this.sz.x
        );
        if (far > 0.3) {
            // The path follows the character back, rather than the reverse.
            const k = 0.3 / far;
            this.sx.x = this.position.x + (this.sx.x - this.position.x) * k;
            this.sz.x = this.position.z + (this.sz.x - this.position.z) * k;
        }
        // The pose: the capture's, plus each bone's decaying offset.
        this.sample(this.frame, this.pose, this.hips);
        for (let b = 0; b < this.bones; b++) {
            decay(this.offsets[b], this.offsetVelocities[b], this.blend, dt);
            this.pose[b].premultiply(expOf(this.offsets[b], tq));
        }
        decay(this.hipsOffset, this.hipsOffsetVelocity, this.blend, dt);
        this.hips.add(this.hipsOffset);
    }

    private lastUsable(from: number) {
        let i = Math.floor(from);
        while (i + 1 < this.db.frames && this.usable[i + 1]) i++;
        return i + 0.999;
    }

    private rootAt(f: number) {
        const db = this.db,
            i = Math.floor(f),
            t = f - i;
        const j = Math.min(i + 1, db.frames - 1);
        const r = db.roots;
        return {
            x: r[i * 3] + (r[j * 3] - r[i * 3]) * t,
            z: r[i * 3 + 1] + (r[j * 3 + 1] - r[i * 3 + 1]) * t,
            yaw: r[i * 3 + 2] + wrap(r[j * 3 + 2] - r[i * 3 + 2]) * t,
        };
    }

    /** One frame's pose (between two captured frames), offsets left out. */
    private sample(
        f: number,
        rotations: THREE.Quaternion[],
        hips: THREE.Vector3
    ) {
        const db = this.db,
            i = Math.floor(f),
            t = f - i,
            j = Math.min(i + 1, db.frames - 1);
        for (let b = 0; b < this.bones; b++) {
            const o = (i * this.bones + b) * 4,
                p = (j * this.bones + b) * 4;
            rotations[b].fromArray(db.rotations, o);
            tq.fromArray(db.rotations, p);
            rotations[b].slerp(tq, t);
        }
        hips.fromArray(db.hips, i * 3)
            .lerp(tv.fromArray(db.hips, j * 3), t)
            .multiplyScalar(this.hipHeight);
    }

    /** The query: the current frame's body, the wanted path's future. */
    private search(input: MatchInput) {
        const db = this.db,
            m = db.features,
            q = this.query;
        const now = Math.round(this.frame);
        for (let k = 0; k < 15; k++)
            q[k] = (db.raw[now * m + k] - this.mean[k]) * this.scale[k];
        const c = Math.cos(-this.yaw),
            s = Math.sin(-this.yaw);
        this.predict(input).forEach((p, n) => {
            const x = (p.x - this.position.x) / this.hipHeight,
                z = (p.z - this.position.z) / this.hipHeight;
            const raw = [
                x * c + z * s,
                -x * s + z * c,
                Math.sin(p.yaw - this.yaw),
                Math.cos(p.yaw - this.yaw),
            ];
            for (let k = 0; k < 4; k++) {
                const at = 15 + n * 4 + k;
                q[at] = (raw[k] - this.mean[at]) * this.scale[at];
            }
        });
        // The frame playing now (one ahead) is the one to beat.
        let best = Math.min(now + 1, db.frames - 1);
        let low = this.usable[best] ? this.cost(best, Infinity) : Infinity;
        for (let i = 0; i < db.frames; i++) {
            if (!this.usable[i]) continue;
            const c = this.cost(i, low);
            if (c < low) (low = c), (best = i);
        }
        this.searches++;
        this.lastCost = low;
        if (Math.abs(best - this.frame) < 3) return;
        this.jump(best);
    }

    private cost(i: number, stop: number) {
        const f = this.features,
            q = this.query,
            m = this.db.features;
        let c = 0;
        for (let k = 0, o = i * m; k < m; k++) {
            const d = f[o + k] - q[k];
            c += d * d;
            if (c >= stop) return c;
        }
        return c;
    }

    /** Move to another frame, keeping the visible pose where it was. */
    private jump(to: number) {
        const dt = 1 / this.db.fps;
        // What is on screen now, and how it moves (one frame back).
        const shown = this.pose.map((q) => q.clone());
        const was = this.db.bones.map(() => new THREE.Quaternion());
        const wasHips = new THREE.Vector3();
        this.sample(Math.max(0, this.frame - 1), was, wasHips);
        const now = this.db.bones.map(() => new THREE.Quaternion());
        const nowHips = new THREE.Vector3();
        this.sample(this.frame, now, nowHips);
        const next = this.db.bones.map(() => new THREE.Quaternion());
        const nextHips = new THREE.Vector3();
        const after = this.db.bones.map(() => new THREE.Quaternion());
        const afterHips = new THREE.Vector3();
        this.sample(to, next, nextHips);
        this.sample(Math.min(to + 1, this.db.frames - 1), after, afterHips);
        for (let b = 0; b < this.bones; b++) {
            // Offset: shown × next⁻¹, the shortest way round.
            tq.copy(shown[b]).multiply(next[b].clone().invert());
            logOf(tq, this.offsets[b]);
            // Velocity: the old motion's spin minus the new one's.
            const vOld = logOf(
                now[b].clone().multiply(was[b].clone().invert()),
                new THREE.Vector3()
            ).divideScalar(dt);
            const vNew = logOf(
                after[b].clone().multiply(next[b].clone().invert()),
                new THREE.Vector3()
            ).divideScalar(dt);
            this.offsetVelocities[b].addVectors(
                this.offsetVelocities[b],
                vOld.sub(vNew)
            );
            // Keep any velocity the decaying offset already had.
        }
        this.hipsOffset.copy(this.hips).sub(nextHips);
        this.hipsOffsetVelocity.add(
            nowHips.sub(wasHips).sub(afterHips.sub(nextHips)).divideScalar(dt)
        );
        // The character's ground frame carries on unbroken: no root jump.
        this.lastJump = to;
        this.frame = to;
    }

    /** The take and second a frame comes from, for reading. */
    where(f = this.frame) {
        const i = this.db.ranges.findIndex(([a, b]) => f >= a && f < b);
        if (i < 0) return "?";
        return `${this.db.names[i]} ${(
            (f - this.db.ranges[i][0]) /
            this.db.fps
        ).toFixed(2)}s`;
    }
}

const tq = new THREE.Quaternion();
const tv = new THREE.Vector3();

/** Puts a matcher's pose on a VRM's normalized bones. */
export function applyToVrm(
    matcher: MotionMatcher,
    vrm: {
        humanoid: {
            getNormalizedBoneNode(name: string): THREE.Object3D | null;
        };
        meta?: { metaVersion?: string };
    },
    restHips: THREE.Vector3,
    /** The VRM scene's scale, when the matcher's hip height is world size. */
    scale = 1
) {
    const vrm0 = vrm.meta?.metaVersion === "0";
    matcher.db.bones.forEach((name, b) => {
        const node = vrm.humanoid.getNormalizedBoneNode(name);
        if (!node) return;
        const q = matcher.pose[b];
        // A VRM 0 avatar is turned half a turn to face +z.
        if (vrm0) node.quaternion.set(-q.x, q.y, -q.z, q.w);
        else node.quaternion.copy(q);
    });
    const hips = vrm.humanoid.getNormalizedBoneNode("hips");
    if (hips) {
        const h = tv.copy(matcher.hips).divideScalar(scale);
        // The normalized hips sit in their parent at rest; the capture's
        // hips are relative to the ground under the character.
        hips.position.set(
            restHips.x + (vrm0 ? -h.x : h.x),
            h.y,
            restHips.z + (vrm0 ? -h.z : h.z)
        );
    }
}
