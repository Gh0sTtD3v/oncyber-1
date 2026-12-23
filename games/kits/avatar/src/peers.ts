/**
 * Other players, from the page's `peers` message to a
 * smooth pose every frame. Pure data: no renderer.
 */

export interface PeerSample {
    /** Server receipt in wrapping milliseconds. Only compare short intervals. */
    moveMs?: number;
    /** Local playback time. t remains actual local arrival time in seconds. */
    at?: number;
    /** Reconcile an overshot stop without playing a reverse stride. */
    settle?: true;
    /** The game controls facing independently of travel, e.g. side steps. */
    strafe?: true;
    t: number;
    /** A synthetic playback point, never a velocity measurement. */
    anchor?: true;
    x: number;
    y: number;
    z: number;
    h: number;
    a: number;
}
export interface Peer {
    id: string;
    name: string;
    /** The avatar the page vouches for; empty when the player has none. */
    vrm: string;
    talking: boolean;
    samples: PeerSample[];
}

const number = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) ? v : 0;

/** One entry of the page's list, or null when it has no usable id. */
export function readPeer(raw: any): {
    id: string;
    name: string;
    vrm: string;
    talking: boolean;
    pose: Omit<PeerSample, "t">;
    fresh: boolean;
} | null {
    if (!raw || typeof raw.id !== "string" || !raw.id) return null;
    const name =
        typeof raw.name === "string" && raw.name.trim()
            ? raw.name.trim().slice(0, 24)
            : "Visitor";
    const vrm =
        typeof raw.vrm === "string" && raw.vrm.length <= 2048
            ? raw.vrm
            : typeof raw.avatarUrl === "string" && raw.avatarUrl.length <= 2048
            ? raw.avatarUrl
            : "";
    return {
        id: raw.id.slice(0, 64),
        name,
        vrm,
        talking: raw.talking === true,
        fresh: raw.fresh === true,
        pose: {
            ...(Number.isInteger(raw.moveMs) &&
            raw.moveMs >= 0 &&
            raw.moveMs <= 65535
                ? { moveMs: raw.moveMs }
                : {}),
            ...(raw.strafe === true ? { strafe: true } : {}),
            x: number(raw.x),
            y: number(raw.y),
            z: number(raw.z),
            h: number(raw.h),
            a: Math.max(0, Math.min(31, Math.round(number(raw.a)))),
        },
    };
}

type Pose = Pick<PeerSample, "x" | "y" | "z" | "h" | "a">;

const same = (a: Pose, b: Pose) =>
    a.a === b.a && a.x === b.x && a.y === b.y && a.z === b.z && a.h === b.h;

/** Feed the current pose every frame. No timers or queued samples after disposal. */
export function createPoseSender(
    send: (pose: Pose) => void,
    now = () => performance.now()
) {
    let last: Pose | undefined;
    let sent = -Infinity;
    return (pose: Pose) => {
        const ms = now();
        if (last && last.a === pose.a && ms >= sent) {
            // A quiet refresh covers a frame that starts before the host joins.
            if (ms - sent < (same(last, pose) ? 1000 : 50) - 0.001)
                return false;
        }
        sent = ms;
        last = { ...pose };
        send(pose);
        return true;
    };
}

export const PEER_DELAY = 0.145;
const time = (s: PeerSample) => s.at ?? s.t;
const stride = (p: Pose) => p.a === 1 || p.a === 2;
const ground = (p: Pose) => p.a === 0 || stride(p);
const clamp = (v: number, lo: number, hi: number) =>
    Math.min(hi, Math.max(lo, v));
const turn = (from: number, to: number, k: number) =>
    from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * k;

function interval(a: PeerSample, b: PeerSample) {
    if (a.moveMs === undefined || b.moveMs === undefined) return null;
    const delta = (b.moveMs - a.moveMs) & 0xffff;
    return delta >= 12 && delta <= 350 && b.t - a.t <= 0.5
        ? delta / 1000
        : null;
}

// Recover the cadence across several updates. A 20 Hz walker can arrive
// as alternating 50/100 ms steps on a 15 Hz connection. Do not jitter
// the display delay for each of those, or sync clocks across browsers.
function pace(samples: PeerSample[], next: PeerSample) {
    const last = samples[samples.length - 1];
    const step = Math.hypot(next.x - last.x, next.z - last.z);
    let start = last,
        distance = step,
        count = 1,
        longest = next.t - last.t;
    for (let i = samples.length - 2; i >= 0 && next.t - start.t < 0.45; i--) {
        const p = samples[i];
        if (p.anchor) continue;
        if (p.a !== next.a || start.t - p.t > 0.35) break;
        longest = Math.max(longest, start.t - p.t);
        distance += Math.hypot(start.x - p.x, start.z - p.z);
        start = p;
        count++;
    }
    const span = next.t - start.t;
    const cadence = span / count;
    // Sparse (5 Hz) rooms keep the original reserve: shortening it there
    // costs more in stalls than it saves. Faster rooms buffer about one
    // interval, never less than the longest recent receipt gap allows.
    const delay =
        cadence > 0.15
            ? clamp(0.035 + cadence * 0.85, 0.095, PEER_DELAY)
            : clamp(Math.max(cadence - 0.03, longest - 0.05), 0.06, 0.14);
    const target = next.t - PEER_DELAY + delay;
    const stamped = interval(last, next);
    // Fall back to recent travel on older pages. Discard implausible
    // stamps when a connection delivers the sender's inputs in a burst.
    const estimated = distance > 0 ? (step * span) / distance : span / count;
    const dt = stamped !== null && step <= 9 * stamped ? stamped : estimated;
    const ideal = time(last) + dt;
    next.at = clamp(
        ideal + 0.12 * (target - ideal),
        target - 0.055,
        target + 0.055
    );
}

/** Diagnostic on demand. No per-frame logging or player identifiers. */
export function peerTiming(samples: PeerSample[]) {
    let last: PeerSample | undefined;
    let steps = 0,
        largestGap = 0,
        timed = 0,
        variation = 0;
    for (const p of samples) {
        if (p.anchor) continue;
        if (last && stride(p) && stride(last)) {
            steps++;
            const gap = p.t - last.t;
            largestGap = Math.max(largestGap, gap);
            const dt = interval(last, p);
            if (dt !== null) {
                timed++;
                variation += Math.abs(gap - dt);
            }
        }
        last = p;
    }
    return {
        steps,
        timed,
        maxGapMs: Math.round(largestGap * 1000),
        jitterMs: timed ? Math.round((variation * 1000) / timed) : null,
    };
}

/** Add a pose to a peer's history when it moved (or the page says it is new). */
export function pushSample(
    samples: PeerSample[],
    pose: Omit<PeerSample, "t">,
    t: number,
    fresh = false,
    keep = 20
) {
    let last = samples[samples.length - 1];
    if (
        last &&
        (t < last.t ||
            (!fresh && same(last, pose) && last.strafe === pose.strafe))
    )
        return;
    if (last?.t === t) {
        // Coalesced browser messages should not erase the whole history.
        samples.pop();
        if (samples[samples.length - 1]?.anchor) samples.pop();
        last = samples[samples.length - 1];
    }
    const next: PeerSample = { ...pose, t };
    if (last) {
        const gap = t - last.t;
        const head = t - PEER_DELAY;
        const dx = pose.x - last.x,
            dz = pose.z - last.z;
        if (
            Math.hypot(dx, pose.y - last.y, dz) > 6 ||
            last.strafe !== pose.strafe
        ) {
            samples.length = 0;
        } else {
            // Pace confirmed steps by the room's clock. No wall-clock sync.
            // Correct drift gradually, with a hard limit on extra buffering.
            if (gap <= 0.35 && stride(last) && last.a === pose.a)
                pace(samples, next);
            if (head > time(last) && (gap > 1 || stride(last))) {
                const { x, y, z, h, a } = samplePose(samples, head)!;
                samples.push({
                    t: head,
                    x,
                    y,
                    z,
                    h,
                    a,
                    anchor: true,
                    strafe: last.strafe,
                });
                // Correct prediction at rest, without treating an overshoot as a turn.
                if (
                    stride(last) &&
                    ground(next) &&
                    dx * (next.x - x) + dz * (next.z - z) <= 0
                )
                    next.settle = true;
            }
            const from = samples[samples.length - 1];
            if (stride(from) && stride(next) && !next.settle) {
                // Bound a burst even when using an older room without stamps.
                const prev = samples[samples.length - 2];
                const reversal =
                    !next.strafe &&
                    prev &&
                    !from.anchor &&
                    (from.x - prev.x) * dx + (from.z - prev.z) * dz < 0;
                const min = Math.hypot(next.x - from.x, next.z - from.z) / 9;
                next.at = Math.max(
                    time(next),
                    Math.min(
                        t + 0.08,
                        time(from) + min + (reversal ? 0.036 : 0)
                    )
                );
            }
            if (time(next) <= time(from)) next.at = time(from) + 0.001;
        }
    }
    samples.push(next);
    if (samples.length > keep) samples.splice(0, samples.length - keep);
}

function stationary(p: Pose) {
    return { x: p.x, y: p.y, z: p.z, h: p.h, a: stride(p) ? 0 : p.a, speed: 0 };
}

/** Facing offset converts the wire heading to a +Z model. Pass undefined
 * to preserve authored yaw (independent facing or legacy manual playback). */
export function samplePose(samples: PeerSample[], t: number, heading?: number) {
    if (!samples.length) return null;
    let i = samples.length - 1;
    while (i > 0 && time(samples[i]) > t) i--;
    const a = samples[i],
        b = samples[i + 1];
    if (t < time(a)) return stationary(a);
    const face = heading !== undefined && !a.strafe;
    if (!b) {
        const j = samples[i - 1]?.anchor ? i - 2 : i - 1;
        const prev = samples[j];
        if (!prev || prev.anchor || !stride(a) || a.settle || prev.a !== a.a)
            return stationary(a);
        const span = time(a) - time(prev),
            age = t - time(a);
        const dx = a.x - prev.x,
            dz = a.z - prev.z;
        const d = Math.hypot(dx, dz);
        if (span < 0.012 || span > 0.35 || d < 0.002) return stationary(a);
        const before = samples[j - (samples[j - 1]?.anchor ? 2 : 1)];
        const h = face ? Math.atan2(dx, dz) - heading : a.h;
        if (
            before &&
            stride(before) &&
            dx * (prev.x - before.x) + dz * (prev.z - before.z) < 0
        )
            return { ...stationary(a), h };
        // Integrate a short deceleration. Never multiply displacement by a
        // fading velocity: that walks backwards as velocity goes to zero.
        const speed = Math.min(9, d / span);
        const duration = Math.min(0.1, 0.45 / speed);
        const fade = Math.min(0.04, duration / 2);
        const steady = duration - fade / 2;
        const u = clamp((age - steady) / fade, 0, 1);
        const v = speed * (1 - u);
        // If the final update was lost, converge to the confirmed position
        // while idle. A later real update starts at this exact visible point.
        const settle = clamp((age - 0.26) / 0.28, 0, 1);
        const lead =
            speed *
            (Math.min(age, steady) + fade * u * (1 - u / 2)) *
            (1 - settle * settle * (3 - 2 * settle));
        return {
            x: a.x + (dx * lead) / d,
            y: a.y,
            z: a.z + (dz * lead) / d,
            h: turn(h, a.h, settle),
            a: v < 0.3 ? 0 : a.a,
            speed: v,
        };
    }

    const span = Math.max(0.001, time(b) - time(a));
    let k = clamp((t - time(a)) / span, 0, 1);
    const dx = b.x - a.x,
        dz = b.z - a.z;
    let speed = Math.hypot(dx, dz) / span;
    let h = turn(a.h, b.h, k);
    let code = k < 0.5 ? a.a : b.a;
    if (b.settle) {
        k = k * k * (3 - 2 * k);
        code = speed = 0;
    } else if (ground(a) && ground(b) && (stride(a) || stride(b))) {
        if (speed < 0.3) code = speed = 0;
        else {
            speed = Math.min(speed, 9);
            code = speed < 2.8 ? 1 : 2;
            if (face) {
                const target = Math.atan2(dx, dz) - heading;
                // Blend into corners. A stale sender yaw must never make
                // a forward walk face backwards after a sharp reversal.
                const prev = samples[i - 1];
                const from =
                    prev &&
                    stride(a) &&
                    !a.anchor &&
                    ground(prev) &&
                    (prev.x !== a.x || prev.z !== a.z)
                        ? Math.atan2(a.x - prev.x, a.z - prev.z) - heading
                        : a.h;
                // At 30 fps one frame can straddle a reversal. Plant
                // the foot briefly while the body pivots on that spot.
                const pivot =
                    Math.cos(target - from) < -0.3
                        ? Math.min(0.036, span * 0.7)
                        : 0;
                const elapsed = t - time(a);
                if (elapsed < pivot)
                    return {
                        ...stationary(a),
                        h: turn(from, target, 0.25 + (0.25 * elapsed) / pivot),
                    };
                k = (elapsed - pivot) / (span - pivot);
                speed = Math.min(9, Math.hypot(dx, dz) / (span - pivot));
                const blend = Math.min(0.055, (span - pivot) / 2);
                h = turn(
                    from,
                    target,
                    0.5 + 0.5 * Math.min(1, (elapsed - pivot) / blend)
                );
                const next = samples[i + 2];
                if (
                    next &&
                    ground(next) &&
                    !next.settle &&
                    !next.anchor &&
                    (next.x !== b.x || next.z !== b.z) &&
                    span - elapsed < blend
                ) {
                    const to = Math.atan2(next.x - b.x, next.z - b.z) - heading;
                    const amount = Math.cos(to - target) < -0.3 ? 0.25 : 0.5;
                    h = turn(
                        target,
                        to,
                        amount * (1 - (span - elapsed) / blend)
                    );
                }
            }
        }
    }
    return {
        x: a.x + dx * k,
        y: a.y + (b.y - a.y) * k,
        z: a.z + dz * k,
        h,
        a: code,
        speed,
    };
}
