/**
 * Footsteps: one owner for the feet of a live lobby avatar.
 *
 * Each foot is either planted on a footprint in the world or flying between
 * two. Where a foot lands comes from a prediction of the body (footstep
 * prediction with a Raibert-style lead read from our own clips); how it flies
 * (progress, lift, heel and toe pitch) is extracted at load from our WALK,
 * RUN and SPRINT clips (stride retargeting: Johansen 2009, Valve 2021). Hard
 * limits make crossing impossible. The upper body plays IDLE and the gaits,
 * phase-locked to the steps; the legs are solved with analytic two-bone IK.
 *
 * Turns are steps with a cap on yaw per step; a turn of more than about 100
 * degrees is two 90 degree turns on one side, the pelvis never more than
 * ~45 degrees from either foot, so the legs never wind round each other.
 *
 * The lobby's movement drives the root; this layer only reads it. Call
 * `restore` before the mixer samples and `update` after it, before
 * `vrm.update`. Units: metres of the avatar's own size (1.8 m tall), so a
 * scaled avatar steps like a normal one.
 */
import mixamoRigMap from "@components/_3DExhibit-v2/three/factory/player/instanceavatarvrm/baker/rigmap";
import type { LobbyMotionInput } from "./locomotion";

type Side = "left" | "right";
type BoneLookup = (name: string) => any;
const SIDES: Side[] = ["left", "right"];
const other = (s: Side): Side => (s === "left" ? "right" : "left");
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const damp = (halflife: number, dt: number) =>
    1 - Math.pow(2, -dt / Math.max(1e-5, halflife));

/** Lobby speeds (m/s): what you pass through, W, and Shift. */
export const GAIT_SPEED = { WALK: 1.6, RUN: 3.2, SPRINT: 5.4 };
const GAIT_NAMES = ["WALK", "RUN", "SPRINT"] as const;
type GaitName = (typeof GAIT_NAMES)[number];
type GaitWeights = Record<GaitName, number>;
const RATE = 120;

/** Tuning, in metres and radians (see the step lab's notes). */
export const FOOTSTEP_TUNING = {
    yawHalf: 0.09,
    idleErr: 0.07,
    idleYawErr: 0.38,
    settleErr: 0.065,
    settleYawErr: 0.3,
    maxStepYaw: 1.15,
    maxSplay: 1.0,
    maxBehind: 0.42,
    reach: 0.993,
    standLift: 1,
    minWidth: 0.09,
    stagger: 0.12,
    centreErr: 0.12,
    maxPivot: 0.6,
    maxStride: 0.85,
    idleSwingRate: 1.35,
    retargetUntil: 0.75,
    turnSplit: 1.75,
    pathGap: 0.05,
    turnWiden: 0.08,
    pelvisLead: 0.75,
    pelvisLeadRun: 0.7,
    /** Running feet land this share of the standing width out. */
    runWidth: 0.45,
    /** Running behaviour (curving turns, side early lift) fades in here. */
    runFrom: 1.0,
    runRamp: 0.6,
    /** Reach ahead of the planted foot grows with the speed the body has. */
    strideAt0: 0.42,
    strideGain: 0.3,
    /** Speeding up hard: short quick drive steps (a sprinter's first steps). */
    driveT: 0.62,
    driveGain: 0.9,
    driveUntil: 1.2,
    /** Moving turns: the body leads the feet by at most this, turning at most moveYawRate. */
    moveLead: 0.6,
    moveYawRate: 3.5,
    /**
     * ...unless the travel is pivotAway (rad, over pivotRamp) or more from
     * where the feet face at pivotFrom m/s or faster: then the legs come
     * round with the body, turning at up to pivotYawRate.
     */
    pivotAway: 0.6,
    pivotRamp: 0.6,
    pivotFrom: 0.5,
    /** ...and only once a reversal began: travel or wish this far (rad) from the feet. */
    pivotLatch: 1.9,
    /** A turn-around lets go once the body moves the new way this fast. */
    aroundRelease: 0.25,
    pivotYawRate: 14,
    /** Past this much of it no flight, and a swing lands within pivotLand s. */
    pivotFlight: 0.3,
    pivotLand: 0.14,
    /**
     * Leg length (hip to ankle) the distances here were tuned on. Every
     * avatar is measured in units that give its leg this length, so a short
     * avatar takes short steps (and runs at a quicker cadence).
     */
    legRef: 0.9,
    /** How far the hips may sink to keep both feet down, in leg lengths. */
    maxDrop: 0.15,
    /**
     * A planted foot past this share of what the leg can reach from the hip
     * (with the hips maxDrop lower) steps at once.
     */
    maxReach: 0.9,
    /** Seconds to hand the body over between the mixer and this layer. */
    fade: 0.25,
};

/** Footsteps are on unless the page asks for the clip-driven legs (`?steps=0`). */
export function footstepsEnabled() {
    try {
        return (
            typeof window === "undefined" ||
            new URLSearchParams(window.location.search).get("steps") !== "0"
        );
    } catch {
        return true;
    }
}

export interface Footsteps {
    /** Put back what the mixer does not animate, before it samples. */
    restore(): void;
    /**
     * Drive the body for this frame. Returns false while the mixer's pose
     * should show as it is (in the air, emotes, crowd quality).
     */
    update(dt: number, motion?: LobbyMotionInput): boolean;
    /**
     * Stand afresh where the body is on the next update, as after a gap
     * with no updates (the avatar hidden while it moved on).
     */
    reset(): void;
    /** How much of the visible pose is this layer's (0 to 1). */
    readonly weight: number;
    /** Each footprint (in the parent's metres) and whether it is planted. */
    feet(): Record<Side, { x: number; z: number; planted: boolean }>;
    /** Internal state, for tests and tuning. */
    debug(): any;
}

export function createFootsteps(
    THREE: any,
    root: any,
    lookup: BoneLookup,
    clipFor: (name: string) => any
): Footsteps | null {
    const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
    const UP = V(0, 1, 0);
    const Qy = (a: number) => new THREE.Quaternion().setFromAxisAngle(UP, a);
    const Qx = (a: number) =>
        new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), a);
    const P = FOOTSTEP_TUNING;

    const names: string[] = Array.from(
        new Set(Object.values(mixamoRigMap) as string[])
    ).filter((n) => lookup(n));
    for (const need of [
        "hips",
        "leftUpperLeg",
        "leftLowerLeg",
        "leftFoot",
        "leftToes",
        "rightUpperLeg",
        "rightLowerLeg",
        "rightFoot",
        "rightToes",
    ])
        if (!lookup(need)) return null;
    const NB = names.length;
    const nodes = names.map((n) => lookup(n));
    const node = (n: string) => lookup(n);
    const hipsNode = node("hips");

    // ---------- clips, presampled at 120 Hz on the normalized bones ----------
    const clips: Record<
        string,
        { duration: number; n: number; q: Float32Array; hp: Float32Array }
    > = {};
    const restQ = nodes.map((b) => b.quaternion.clone());
    const restHips = hipsNode.position.clone();
    const animated = new Set<number>();
    for (const name of ["IDLE", "WALK", "RUN", "SPRINT"]) {
        const clip = clipFor(name);
        if (!clip) continue;
        const byNode = new Map<string, any>();
        for (const track of clip.tracks) byNode.set(track.name, track);
        const n = Math.ceil(clip.duration * RATE) + 1;
        const q = new Float32Array(n * NB * 4);
        const hp = new Float32Array(n * 3);
        const quatTracks = nodes.map((b) =>
            byNode.get(`${b.name}.quaternion`)?.createInterpolant()
        );
        quatTracks.forEach((t, i) => t && animated.add(i));
        const hipsTrack = byNode
            .get(`${hipsNode.name}.position`)
            ?.createInterpolant();
        for (let f = 0; f < n; f++) {
            const t = Math.min(f / RATE, clip.duration - 1e-4);
            nodes.forEach((_, i) => {
                const it = quatTracks[i];
                if (it) {
                    const r = it.evaluate(t);
                    const o = (f * NB + i) * 4;
                    q[o] = r[0];
                    q[o + 1] = r[1];
                    q[o + 2] = r[2];
                    q[o + 3] = r[3];
                    const l = Math.hypot(q[o], q[o + 1], q[o + 2], q[o + 3]);
                    for (let k = 0; k < 4; k++) q[o + k] /= l || 1;
                } else restQ[i].toArray(q, (f * NB + i) * 4);
            });
            if (hipsTrack) {
                const r = hipsTrack.evaluate(t);
                hp[f * 3] = r[0];
                hp[f * 3 + 1] = r[1];
                hp[f * 3 + 2] = r[2];
            } else restHips.toArray(hp, f * 3);
        }
        clips[name] = { duration: clip.duration, n, q, hp };
    }
    if (!clips.IDLE || !clips.WALK) return null;
    // Our SPRINT clip snaps the right upper arm ~1 rad in 25 ms: a light
    // cyclic smoothing of the running arms and spine (Gaussian, 20-35 ms).
    for (const name of ["RUN", "SPRINT"]) {
        const c = clips[name];
        if (!c) continue;
        const N = c.n - 1,
            src = c.q.slice(),
            sig = (name === "SPRINT" ? 0.035 : 0.02) * RATE,
            R = Math.ceil(sig * 2.5);
        const arms = names
            .map((n, i) =>
                /Arm|Hand|Shoulder|spine|chest|neck|head/i.test(n) ? i : -1
            )
            .filter((i) => i >= 0);
        for (const i of arms)
            for (let f = 0; f <= N; f++) {
                let x = 0,
                    y = 0,
                    z = 0,
                    w = 0;
                const r0 = (f * NB + i) * 4;
                for (let k = -R; k <= R; k++) {
                    const g = (((f + k) % N) + N) % N,
                        o = (g * NB + i) * 4,
                        wt = Math.exp(-(k * k) / (2 * sig * sig));
                    const sgn =
                        src[o] * src[r0] +
                            src[o + 1] * src[r0 + 1] +
                            src[o + 2] * src[r0 + 2] +
                            src[o + 3] * src[r0 + 3] <
                        0
                            ? -1
                            : 1;
                    x += wt * sgn * src[o];
                    y += wt * sgn * src[o + 1];
                    z += wt * sgn * src[o + 2];
                    w += wt * sgn * src[o + 3];
                }
                const l = Math.hypot(x, y, z, w);
                c.q[r0] = x / l;
                c.q[r0 + 1] = y / l;
                c.q[r0 + 2] = z / l;
                c.q[r0 + 3] = w / l;
            }
    }
    type Pose = { q: Float32Array; hp: Float32Array };
    const makePose = (): Pose => ({
        q: new Float32Array(NB * 4),
        hp: new Float32Array(3),
    });
    function samplePose(name: string, t: number, out: Pose) {
        const c = clips[name];
        t = ((t % c.duration) + c.duration) % c.duration;
        const x = t * RATE,
            f0 = Math.min(c.n - 1, Math.floor(x)),
            f1 = Math.min(c.n - 1, f0 + 1),
            a = x - f0;
        for (let i = 0; i < NB; i++)
            THREE.Quaternion.slerpFlat(
                out.q,
                i * 4,
                c.q,
                (f0 * NB + i) * 4,
                c.q,
                (f1 * NB + i) * 4,
                a
            );
        for (let k = 0; k < 3; k++)
            out.hp[k] = lerp(c.hp[f0 * 3 + k], c.hp[f1 * 3 + k], a);
        return out;
    }
    function blendPose(
        a: Pose,
        b: Pose,
        w: number,
        out: Pose,
        only?: Set<string>
    ) {
        for (let i = 0; i < NB; i++) {
            if (only && !only.has(names[i])) {
                out.q.set(a.q.subarray(i * 4, i * 4 + 4), i * 4);
                continue;
            }
            THREE.Quaternion.slerpFlat(out.q, i * 4, a.q, i * 4, b.q, i * 4, w);
        }
        for (let k = 0; k < 3; k++) out.hp[k] = lerp(a.hp[k], b.hp[k], w);
        return out;
    }
    function applyPose(p: Pose) {
        nodes.forEach((b, i) => b.quaternion.fromArray(p.q, i * 4));
        hipsNode.position.fromArray(p.hp);
    }

    // ---------- frames ----------
    // The root is measured once, standing at the origin facing yaw 0; the
    // model's own forward (+z or -z) comes from its toes.
    const savedRoot = {
        p: root.position.clone(),
        q: root.quaternion.clone(),
        parent: root.parent,
    };
    root.position.set(0, 0, 0);
    root.quaternion.identity();
    root.parent?.remove(root);
    const rootScale = root.scale.x;
    root.updateMatrixWorld(true);
    // world metres per avatar unit: the parents' scale times legUnit
    let unit = 1;
    const wp = (n: string) =>
        node(n)
            .getWorldPosition(V())
            .multiplyScalar(1 / unit);
    nodes.forEach((b, i) => b.quaternion.copy(restQ[i]));
    for (const b of nodes) b.quaternion.identity();
    root.updateMatrixWorld(true);
    // Measure in units where the leg is legRef long.
    const legUnit =
        (wp("leftUpperLeg").distanceTo(wp("leftLowerLeg")) +
            wp("leftLowerLeg").distanceTo(wp("leftFoot"))) /
            P.legRef || 1;
    unit = legUnit;
    const toeAt = wp("leftToes").sub(wp("leftFoot"));
    // Yaw 0 faces the model's forward; facing(θ) is that turned by θ.
    const phi =
        Math.atan2(-toeAt.x, -toeAt.z) > Math.PI / 2 ||
        Math.atan2(-toeAt.x, -toeAt.z) < -Math.PI / 2
            ? Math.PI
            : 0;
    const fwdOf = (t: number) => V(-Math.sin(t + phi), 0, -Math.cos(t + phi));
    const sideOf = (t: number) => V(Math.cos(t + phi), 0, -Math.sin(t + phi));
    const yawOfDir = (x: number, z: number) => Math.atan2(-x, -z) - phi;
    const toBody = (v: any, t: number) => ({
        side: v.dot(sideOf(t)),
        fwd: v.dot(fwdOf(t)),
    });
    const fromBody = (side: number, fwd: number, t: number) =>
        sideOf(t).multiplyScalar(side).add(fwdOf(t).multiplyScalar(fwd));
    const LEG: Record<Side, any> = {} as any;
    for (const s of SIDES) {
        const hip = wp(`${s}UpperLeg`),
            knee = wp(`${s}LowerLeg`),
            ankle = wp(`${s}Foot`),
            toe = wp(`${s}Toes`);
        const toeDir = toe.clone().sub(ankle).setY(0).normalize();
        const heel = V(ankle.x, 0, ankle.z).addScaledVector(toeDir, -0.045);
        const ball = V(toe.x, 0, toe.z);
        LEG[s] = {
            a: hip.distanceTo(knee),
            b: knee.distanceTo(ankle),
            thighDir: knee.clone().sub(hip).normalize(),
            shinDir: ankle.clone().sub(knee).normalize(),
            H: heel.sub(ankle),
            B: ball.sub(ankle),
            F: V(0, -ankle.y, 0),
        };
    }
    const legLen = LEG.left.a + LEG.left.b;
    const restFwd = fwdOf(0);
    const leanAxis = fwdOf(0).negate();

    function ankleFromFootbase(
        s: Side,
        F: any,
        h: number,
        yaw: number,
        pitch: number
    ) {
        const L = LEG[s];
        const R = Qy(yaw).multiply(Qx(pitch));
        const oH = L.H.clone().applyQuaternion(R),
            oB = L.B.clone().applyQuaternion(R);
        const useHeel = oH.y < oB.y;
        const pRest = (useHeel ? L.H : L.B)
            .clone()
            .sub(L.F)
            .setY(0)
            .applyQuaternion(Qy(yaw));
        const contact = V(F.x + pRest.x, F.y + h, F.z + pRest.z);
        return contact.sub(useHeel ? oH : oB);
    }
    function footbaseFromAnkle(s: Side, A: any, yaw: number, pitch: number) {
        const L = LEG[s];
        const R = Qy(yaw).multiply(Qx(pitch));
        const oH = L.H.clone().applyQuaternion(R),
            oB = L.B.clone().applyQuaternion(R);
        const useHeel = oH.y < oB.y;
        const contact = A.clone().add(useHeel ? oH : oB);
        const pRest = (useHeel ? L.H : L.B)
            .clone()
            .sub(L.F)
            .setY(0)
            .applyQuaternion(Qy(yaw));
        return {
            F: V(contact.x - pRest.x, 0, contact.z - pRest.z),
            h: contact.y,
            heelUp: Math.max(A.y + oH.y, 0),
            toeUp: Math.max(A.y + oB.y, 0),
        };
    }
    const euler = new THREE.Euler();
    function footPitchYaw(s: Side) {
        const q = node(`${s}Foot`).getWorldQuaternion(new THREE.Quaternion());
        q.premultiply(root.getWorldQuaternion(new THREE.Quaternion()).invert());
        euler.setFromQuaternion(q, "YXZ");
        return { yaw: euler.y, pitch: euler.x };
    }

    // ---------- rest stance from IDLE ----------
    const tmpPose = makePose();
    function stanceFromPose(p: Pose) {
        applyPose(p);
        root.updateMatrixWorld(true);
        const out: any = {};
        for (const s of SIDES) {
            const { yaw, pitch } = footPitchYaw(s);
            const fb = footbaseFromAnkle(s, wp(`${s}Foot`), yaw, pitch);
            out[s] = { ...toBody(fb.F, 0), yaw };
        }
        return out;
    }
    const idleStance = stanceFromPose(samplePose("IDLE", 0, tmpPose));
    const halfWidth = clamp(
        Math.abs(idleStance.left.side - idleStance.right.side) / 2,
        0.09,
        0.16
    );
    const leftSign =
        Math.sign(idleStance.left.side - idleStance.right.side) || -1;
    const REST: Record<Side, { side: number; fwd: number; yaw: number }> = {
        left: { side: leftSign * halfWidth, fwd: 0, yaw: 0.12 },
        right: { side: -leftSign * halfWidth, fwd: 0, yaw: -0.12 },
    };
    // so that the left foot's yaw opens outward
    if (REST.left.side < 0) {
        REST.left.yaw *= -1;
        REST.right.yaw *= -1;
    }

    // ---------- gait analysis: each foot's flight, from our own clips ----------
    function analyzeGait(name: string) {
        const c = clips[name],
            T = c.duration,
            N = Math.round(T * RATE);
        const fr: Record<Side, any[]> = { left: [], right: [] };
        for (let f = 0; f < N; f++) {
            applyPose(samplePose(name, f / RATE, tmpPose));
            root.updateMatrixWorld(true);
            for (const s of SIDES) {
                const { yaw, pitch } = footPitchYaw(s);
                const fb = footbaseFromAnkle(s, wp(`${s}Foot`), yaw, pitch);
                const b = toBody(fb.F, 0);
                fr[s].push({
                    s,
                    x: b.side,
                    fw: b.fwd,
                    h: fb.h,
                    lift: Math.max(fb.heelUp, fb.toeUp),
                    low: Math.min(fb.heelUp, fb.toeUp),
                    pitch,
                });
            }
        }
        const all = [...fr.left, ...fr.right];
        // the longest time either foot is off the ground, in frames
        const longestOff = (pl: (f: any) => boolean) =>
            Math.max(
                ...SIDES.map((s) => {
                    let best = 0,
                        run = 0;
                    for (let f = 0; f < 2 * N; f++) {
                        run = pl(fr[s][f % N]) ? 0 : run + 1;
                        best = Math.max(best, Math.min(run, N));
                    }
                    return best;
                })
            );
        const minLift = Math.min(...all.map((f) => f.lift));
        const minH = Math.min(...all.map((f) => f.h));
        const minLow = {
            left: Math.min(...fr.left.map((f) => f.low)),
            right: Math.min(...fr.right.map((f) => f.low)),
        };
        // Walking feet go flat; running feet only touch with the heel or the
        // ball, so there contact is "the lowest point is on the ground".
        let planted =
            name === "WALK"
                ? (f: any) =>
                      f.lift - minLift < 0.012 && Math.abs(f.pitch) < 0.09
                : (f: any) => f.low - minLow[f.s as Side] < 0.025;
        // Some avatars never come that flat in their walk (it read as a
        // swing of nearly the whole cycle: every step in slow motion). A
        // planted foot is then one that is level and sliding back under
        // the body, loosened until the stance takes a walk's share.
        if (name === "WALK" && longestOff(planted) > 0.75 * N) {
            for (const sd of SIDES)
                fr[sd].forEach(
                    (f, i) => (f.dfw = fr[sd][(i + 1) % N].fw - f.fw)
                );
            const minOf = {
                left: Math.min(...fr.left.map((f) => f.lift)),
                right: Math.min(...fr.right.map((f) => f.lift)),
            };
            const slide = (tol: number) => (f: any) =>
                Math.abs(f.pitch) < 0.09 * tol &&
                f.dfw < 0 &&
                f.lift - minOf[f.s as Side] < 0.15;
            let tol = 1;
            while (tol < 8 && longestOff(slide(tol)) > 0.6 * N) tol *= 1.1;
            planted = slide(tol);
        }
        const vs: number[] = [];
        for (const s of SIDES)
            for (let f = 1; f < N; f++)
                if (planted(fr[s][f]) && planted(fr[s][f - 1]))
                    vs.push(-(fr[s][f].fw - fr[s][f - 1].fw) * RATE);
        vs.sort((a, b) => a - b);
        let v = vs[vs.length >> 1] || 1;
        if (name !== "WALK") {
            // the planted foot travels from landing to lift during stance
            const est: number[] = [];
            for (const s of SIDES) {
                const F = fr[s];
                for (let f = 0; f < N; f++)
                    if (!planted(F[f]) && planted(F[(f + 1) % N])) {
                        let e = (f + 1) % N,
                            n = 0;
                        while (planted(F[e]) && n < N) {
                            e = (e + 1) % N;
                            n++;
                        }
                        const a = F[(f + 1) % N],
                            b = F[(e - 1 + N) % N];
                        if (n > 2) est.push((a.fw - b.fw) / ((n - 1) / RATE));
                    }
            }
            if (est.length) v = est.reduce((x, y) => x + y, 0) / est.length;
        }
        const out: any = { T, v, feet: {}, name };
        for (const s of SIDES) {
            const F = fr[s];
            // the swing is the longest time off the ground (a running
            // clip's contact flickers for a frame or two)
            let start = -1,
                end = -1;
            for (let f = 0; f < N; f++)
                if (planted(F[f]) && !planted(F[(f + 1) % N])) {
                    let e = f + 1;
                    while (!planted(F[e % N]) && e - (f + 1) < N) e++;
                    if (start < 0 || e - (f + 1) > end - start) {
                        start = f + 1;
                        end = e;
                    }
                }
            if (start < 0) throw new Error(`${name}: no lift`);
            const len = Math.max(1, end - start);
            const at = (k: number) => {
                const g = F[(start + k) % N];
                return { ...g, fwU: g.fw + v * (k / RATE) };
            };
            const a = at(0),
                b = at(len);
            const table = [];
            const K = 32;
            for (let i = 0; i <= K; i++) {
                const g = at(Math.round((i / K) * len));
                table.push({
                    p: (g.fwU - a.fwU) / (b.fwU - a.fwU || 1),
                    lat: 0,
                    h: Math.max(0, g.h - minH),
                    pitch: g.pitch,
                });
            }
            out.feet[s] = {
                t0: (start % N) / RATE,
                t1: (end % N) / RATE,
                dur: len / RATE,
                table,
                land: { side: b.x, fwd: b.fw },
                strideLen: b.fwU - a.fwU,
            };
        }
        if (name !== "WALK") {
            // running tables come from sparse keys: smooth, keep monotonic
            for (const s of SIDES) {
                const tb = out.feet[s].table;
                for (let pass = 0; pass < 3; pass++) {
                    const c2 = tb.map((r: any) => ({ ...r }));
                    for (let i = 1; i < tb.length - 1; i++)
                        for (const k of ["p", "h", "pitch"])
                            tb[i][k] =
                                (c2[i - 1][k] + 2 * c2[i][k] + c2[i + 1][k]) /
                                4;
                }
                let mx = 0;
                for (const r of tb) {
                    r.p = Math.max(mx, Math.min(1, r.p));
                    mx = r.p;
                }
                tb[tb.length - 1].p = 1;
                const n = tb.length - 1,
                    h0 = tb[0].h,
                    h1 = tb[n].h;
                tb.forEach((r: any, i: number) => {
                    const u = i / n,
                        e = Math.sin(Math.PI * u);
                    r.p = lerp(smooth(u), r.p, e);
                    r.h = Math.max(0, r.h - lerp(h0, h1, u));
                    // planted feet are flat: peel onto the toe, roll flat
                    r.pitch *=
                        smooth(clamp(u / 0.2, 0, 1)) *
                        smooth(clamp((1 - u) / 0.15, 0, 1));
                });
            }
        }
        return out;
    }
    const GAITS: Record<string, any> = { WALK: analyzeGait("WALK") };
    for (const name of ["RUN", "SPRINT"])
        if (clips[name])
            try {
                const g = analyzeGait(name);
                // a swing must be a real share of the cycle, going forward
                for (const sd of SIDES) {
                    const f = g.feet[sd];
                    if (f.dur < 0.2 * g.T || f.dur > 0.97 * g.T)
                        throw new Error(`${name}: swing`);
                    if (f.strideLen * Math.sign(g.v) < 0.1)
                        throw new Error(`${name}: stride`);
                }
                GAITS[name] = g;
            } catch {
                // a gait that can't be read falls back to the walk
            }
    const WALK = GAITS.WALK;
    for (const g of Object.values(GAITS)) {
        const L = g.feet.left.t0;
        for (const s of SIDES) {
            const f = g.feet[s];
            f.lp = ((((f.t0 - L) / g.T) % 1) + 1) % 1;
            f.fs = f.dur / g.T;
        }
        let sum = 0;
        const c = clips[g.name];
        for (let f = 0; f < c.n; f++) sum += c.hp[f * 3 + 1];
        g.meanY = sum / c.n;
    }
    const WALK_MEAN_Y = WALK.meanY;
    function gaitWeights(v: number): GaitWeights {
        const run = !!GAITS.RUN,
            sprint = !!GAITS.SPRINT;
        if (v <= GAIT_SPEED.WALK || !run) return { WALK: 1, RUN: 0, SPRINT: 0 };
        if (v <= GAIT_SPEED.RUN || !sprint) {
            const a = clamp(
                (v - GAIT_SPEED.WALK) / (GAIT_SPEED.RUN - GAIT_SPEED.WALK),
                0,
                1
            );
            return { WALK: 1 - a, RUN: a, SPRINT: 0 };
        }
        const a = clamp(
            (v - GAIT_SPEED.RUN) / (GAIT_SPEED.SPRINT - GAIT_SPEED.RUN),
            0,
            1
        );
        return { WALK: 0, RUN: 1 - a, SPRINT: a };
    }
    function gaitAt(v: number) {
        const w = gaitWeights(v);
        const o: any = {
            w,
            v: 0,
            cyc: 0,
            strideLen: 0,
            lp: { left: 0, right: 0 },
            fs: { left: 0, right: 0 },
            land: { left: { side: 0, fwd: 0 }, right: { side: 0, fwd: 0 } },
        };
        for (const n of GAIT_NAMES) {
            const g = GAITS[n],
                k = w[n];
            if (!k || !g) continue;
            o.v += k * g.v;
            o.cyc += k * g.v * g.T;
            for (const s of SIDES) {
                const f = g.feet[s];
                o.lp[s] += k * f.lp;
                o.fs[s] += k * f.fs;
                o.strideLen += (k * Math.abs(f.strideLen)) / 2;
                o.land[s].side += k * f.land.side;
                o.land[s].fwd += k * f.land.fwd;
            }
        }
        // distance matching: stride follows speed within the lobby's range
        o.cycAt = (speed: number) => o.cyc * clamp(speed / o.v, 0.82, 1.15);
        o.rate = (speed: number) => speed / o.cycAt(speed);
        return o;
    }
    function swingSample1(tb: any[], u: number) {
        const x = clamp(u, 0, 1) * (tb.length - 1),
            i = Math.min(tb.length - 2, Math.floor(x)),
            a = x - i;
        const A = tb[i],
            B = tb[i + 1];
        return {
            p: lerp(A.p, B.p, a),
            h: lerp(A.h, B.h, a),
            pitch: lerp(A.pitch, B.pitch, a),
        };
    }
    function swingSample(s: Side, u: number, gw?: GaitWeights) {
        if (gw && gw.WALK < 1) {
            const r = { p: 0, h: 0, pitch: 0 };
            for (const n of GAIT_NAMES)
                if (gw[n] && GAITS[n]) {
                    const x = swingSample1(GAITS[n].feet[s].table, u);
                    r.p += gw[n] * x.p;
                    r.h += gw[n] * x.h;
                    r.pitch += gw[n] * x.pitch;
                }
            return r;
        }
        return swingSample1(WALK.feet[s].table, u);
    }

    // Back to the pose the mixer expects, then into the world.
    nodes.forEach((b, i) => b.quaternion.copy(restQ[i]));
    hipsNode.position.copy(restHips);
    root.position.copy(savedRoot.p);
    root.quaternion.copy(savedRoot.q);
    savedRoot.parent?.add(root);
    root.scale.setScalar(rootScale);
    root.updateMatrixWorld(true);

    // ---------- what the lobby is doing (read, never driven) ----------
    const ctl = {
        pos: V(),
        vel: V(),
        yaw: 0,
        yawTarget: 0,
        goal: 0,
        turnSign: 0,
        rootYaw: 0,
        moving: false,
        stopDistance: undefined as number | undefined,
        /** Smoothed change of speed, m/s^2 (the lobby eases speed up). */
        accel: 0,
        /** Smoothed turn rate of the velocity's heading, rad/s. */
        turn: 0,
    };
    // How much of the running behaviour is on: none at walking speed.
    const runWOf = (v: number) =>
        smooth(clamp((v - P.runFrom) / P.runRamp, 0, 1));
    let footFace = 0,
        aroundAt = -10,
        yawRate = 0,
        yawPrev = 0,
        simTime = 0,
        lastStepFoot: Side | null = null,
        lastMoveTime = -10,
        hipH = 1,
        gph = 0,
        phase = 0,
        gaitW = 0,
        stepW = 0,
        idleT = 0,
        leanS = 0,
        lastYaw = 0,
        reversing = false,
        // reset() asked for a fresh start
        fresh = false,
        hipDrop = 0,
        weight = 0,
        live = false,
        ground = 0;
    const trace: any[] | null = (() => {
        try {
            if (
                typeof window === "undefined" ||
                new URLSearchParams(window.location.search).get(
                    "stepsdebug"
                ) !== "1"
            )
                return null;
            const w = window as any;
            const list: any[] = [];
            (w.__steps ||= []).push(list);
            return list;
        } catch {
            return null;
        }
    })();
    if (trace)
        (trace as any).info = {
            legLen,
            gaits: Object.fromEntries(
                Object.values(GAITS).map((g: any) => [
                    g.name,
                    {
                        T: g.T,
                        v: g.v,
                        swing: [g.feet.left.dur, g.feet.right.dur],
                    },
                ])
            ),
            hips: Object.fromEntries(
                Object.entries(clips).map(([n, c]) => {
                    const ys: number[] = [];
                    for (let f = 0; f < c.n; f++) ys.push(c.hp[f * 3 + 1]);
                    return [n, [Math.min(...ys), Math.max(...ys)]];
                })
            ),
            restHipsY: restHips.y,
        };
    const hipShift = V();
    const prevPos = V();
    const gwS: GaitWeights = { WALK: 1, RUN: 0, SPRINT: 0 };
    const feet: Record<Side, any> = { left: null, right: null };

    function measureFootFace() {
        const a = feet.left.yaw - REST.left.yaw,
            b = feet.right.yaw - REST.right.yaw;
        footFace = Math.atan2(
            Math.sin(a) + Math.sin(b),
            Math.cos(a) + Math.cos(b)
        );
    }
    // A turn-around keeps the side it started on, so it never flips halfway.
    function turnLeft() {
        let d = wrapAngle(ctl.goal - footFace);
        if (ctl.turnSign && Math.abs(d) > 2.4 && Math.sign(d) !== ctl.turnSign)
            d += ctl.turnSign * 2 * Math.PI;
        return d;
    }
    function setGoal(g: number) {
        if (Math.abs(wrapAngle(g - ctl.goal)) > 1e-3) {
            ctl.goal = g;
            const d = wrapAngle(g - footFace);
            ctl.turnSign =
                Math.abs(d) > P.turnSplit
                    ? ctl.turnSign || Math.sign(d) || 1
                    : 0;
        }
    }
    function intent() {
        return ctl.moving && !ctl.turnSign ? fwdOf(ctl.goal) : V();
    }
    function readRoot() {
        const p = root.getWorldPosition(V());
        unit = ((root.getWorldScale(V()).x || 1) / (rootScale || 1)) * legUnit;
        p.multiplyScalar(1 / unit);
        const q = root.getWorldQuaternion(new THREE.Quaternion());
        const f = V(0, 0, 1).applyQuaternion(q);
        return { p, yaw: Math.atan2(f.x, f.z) };
    }
    function observe(dt: number, motion: LobbyMotionInput) {
        const { p, yaw } = readRoot();
        ground = p.y;
        const raw = p
            .clone()
            .sub(prevPos)
            .setY(0)
            .multiplyScalar(1 / dt);
        prevPos.copy(p);
        ctl.pos.set(p.x, ground, p.z);
        const before = ctl.vel.length();
        const h0 = Math.atan2(ctl.vel.x, ctl.vel.z);
        ctl.vel.lerp(raw, damp(0.04, dt));
        const turnNow =
            before > 0.5 && ctl.vel.length() > 0.5
                ? wrapAngle(Math.atan2(ctl.vel.x, ctl.vel.z) - h0) / dt
                : 0;
        ctl.turn = lerp(ctl.turn, clamp(turnNow, -6, 6), damp(0.06, dt));
        if (ctl.vel.length() < 0.03 && raw.length() < 0.03)
            ctl.vel.set(0, 0, 0);
        ctl.accel = lerp(
            ctl.accel,
            (ctl.vel.length() - before) / dt,
            damp(0.06, dt)
        );
        ctl.rootYaw = yaw;
        ctl.moving =
            motion.stopping === undefined
                ? motion.speed > 0.25
                : !motion.stopping;
        ctl.stopDistance = motion.stopDistance;
        if (ctl.moving) setGoal(yaw + (motion.turnIntent ?? 0));
        else if (!ctl.turnSign) setGoal(yaw);
        // More than ~100 degrees from where the feet face: two 90 degree
        // turns, and no walking until the feet have come round.
        // The lobby keeps moving while the feet come round (its movement
        // doesn't wait): once the body truly goes the new way, it is a
        // backpedal into a turn, not a turn on the spot.
        if (ctl.turnSign && ctl.moving && ctl.vel.length() > P.aroundRelease) {
            const away = Math.abs(
                wrapAngle(yawOfDir(ctl.vel.x, ctl.vel.z) - footFace)
            );
            if (away > P.turnSplit) ctl.turnSign = 0;
        }
        let left = turnLeft();
        let around = Math.abs(left) > P.turnSplit;
        if (
            around &&
            ctl.moving &&
            ctl.vel.length() > P.aroundRelease &&
            !ctl.turnSign
        ) {
            around = false;
            left = wrapAngle(ctl.goal - footFace);
        }
        if (around) aroundAt = simTime;
        else ctl.turnSign = 0;
        const braking =
            around &&
            (ctl.vel.length() > 0.3 ||
                feet.left.swing?.moving ||
                feet.right.swing?.moving);
        ctl.yawTarget = around
            ? footFace + Math.sign(left) * (braking ? 0.3 : Math.PI / 2)
            : ctl.goal;
        // Running turns face along the curve (a little into it); faded in
        // by speed, so walking turns face the goal.
        const spd = ctl.vel.length();
        const fw = around ? 0 : runWOf(spd);
        if (fw > 0) {
            const vh = yawOfDir(ctl.vel.x, ctl.vel.z);
            const curve = vh + clamp(wrapAngle(ctl.goal - vh), -0.35, 0.35);
            ctl.yawTarget += wrapAngle(curve - ctl.yawTarget) * fw;
        }
        // The body never faces more than 90 degrees past its feet: a fast
        // turn of the root is caught up step by step.
        ctl.yawTarget =
            footFace +
            clamp(
                wrapAngle(ctl.yawTarget - footFace),
                -Math.PI / 2,
                Math.PI / 2
            );
        // Moving turns: the body leads the feet by at most moveLead and turns
        // at a bounded rate, so each step turns a bounded amount and the
        // legs never wind past each other (a 90 degree cut takes two or three
        // steps, W then A included).
        const lead = !around && spd > 0.3;
        // A reversal (not a cut to the side): the travel or the wish is
        // nearly behind the feet. It lasts until the feet have come round.
        {
            const awayT =
                spd > 0.05
                    ? Math.abs(
                          wrapAngle(yawOfDir(ctl.vel.x, ctl.vel.z) - footFace)
                      )
                    : 0;
            const awayG = ctl.moving
                ? Math.abs(wrapAngle(ctl.goal - footFace))
                : 0;
            if (Math.max(awayT, awayG) > P.pivotLatch) reversing = true;
            else if (reversing && (awayT < P.pivotAway || spd < P.pivotFrom))
                reversing = false;
        }
        // Travelling far from where the feet face at speed (the lobby turns
        // the travel round in a few frames, faster than feet can step) the
        // legs come round with the body, skidding, as the clip would: a
        // stretched leg left behind reads as splits and tangles.
        const rev = lead ? reversal(spd) : 0;
        const leadMax = lerp(P.moveLead, Math.PI / 2, rev);
        if (lead) {
            const d = wrapAngle(ctl.yawTarget - footFace);
            if (Math.abs(d) > leadMax)
                ctl.yawTarget = footFace + Math.sign(d) * leadMax;
        }
        // The body's facing: the root's, eased the way the feet can follow.
        let dy = wrapAngle(ctl.yawTarget - ctl.yaw) * damp(P.yawHalf, dt);
        const rate = lerp(P.moveYawRate, P.pivotYawRate, rev);
        if (lead) dy = clamp(dy, -rate * dt, rate * dt);
        ctl.yaw += dy;
        if (rev > 0) carryFeet(dy * rev);
    }
    /** How much the body travels away from where its feet face (0 to 1). */
    function reversal(spd: number) {
        if (spd < P.pivotFrom || !reversing) return 0;
        const away = Math.abs(
            wrapAngle(yawOfDir(ctl.vel.x, ctl.vel.z) - footFace)
        );
        return (
            smooth(clamp((away - P.pivotAway) / P.pivotRamp, 0, 1)) *
            clamp((spd - P.pivotFrom) / 0.6, 0, 1)
        );
    }
    /** Turn both feet (planted and in the air) round the body by a. */
    function carryFeet(a: number) {
        const turn = (v: any) => {
            const d = v.clone().sub(ctl.pos).setY(0).applyAxisAngle(UP, a);
            v.x = ctl.pos.x + d.x;
            v.z = ctl.pos.z + d.z;
        };
        for (const s of SIDES) {
            const f = feet[s];
            turn(f.F);
            f.yaw += a;
            if (f.swing) {
                turn(f.swing.from);
                turn(f.swing.to);
                f.swing.fromYaw += a;
                f.swing.toYaw += a;
            }
        }
        footFace += a;
    }
    function predict(tau: number) {
        const speed = ctl.vel.length();
        let travel = speed * tau;
        if (!ctl.moving || ctl.turnSign) {
            const brake = ctl.stopDistance ?? speed / 28;
            travel = Math.min(travel, brake * (1 - Math.exp(-28 * tau)) * 1.2);
        }
        // along the curve the body is running, not its tangent (a sprint
        // turn otherwise lands the outside foot far out: v w t^2 / 2)
        const pos = ctl.pos.clone();
        const turning = ctl.moving && !ctl.turnSign ? ctl.turn : 0;
        if (speed > 1e-4) {
            const v = ctl.vel.clone().multiplyScalar(travel / speed / 8);
            const a = (turning * travel) / speed / 8;
            for (let i = 0; i < 8; i++) {
                v.applyAxisAngle(UP, a);
                pos.add(v);
            }
        }
        const yaw =
            ctl.yaw +
            wrapAngle(ctl.yawTarget + turning * tau - ctl.yaw) *
                damp(P.yawHalf, tau);
        return { pos, yaw };
    }

    // ---------- footsteps ----------
    function resetFeet(fromPose: boolean) {
        root.updateMatrixWorld(true);
        for (const s of SIDES) {
            let F: any, yaw: number;
            if (fromPose) {
                const ft = footPitchYaw(s);
                const fb = footbaseFromAnkle(
                    s,
                    wp(`${s}Foot`),
                    ft.yaw + ctl.rootYaw,
                    ft.pitch
                );
                F = V(fb.F.x, ground, fb.F.z);
                yaw = ft.yaw + ctl.rootYaw;
            } else {
                const r = REST[s];
                F = ctl.pos.clone().add(fromBody(r.side, r.fwd, ctl.yaw));
                yaw = ctl.yaw + r.yaw;
            }
            feet[s] = {
                s,
                F,
                yaw,
                swing: null,
                lastLand: simTime,
                h: 0,
                pitch: 0,
            };
        }
    }
    function desired(s: Side, pc: any, moving: boolean, speedRatio: number) {
        const r = REST[s],
            G = gaitAt(speedRatio * WALK.v),
            land = G.land[s];
        speedRatio = (speedRatio * WALK.v) / G.v;
        // While turning around, a walking step is a braking step.
        if (moving && ctl.turnSign)
            pc = { pos: pc.pos, yaw: feet[other(s)].yaw - REST[other(s)].yaw };
        const w = clamp(speedRatio, 0, 1);
        // Running feet land near one line, under the body (as the clips run
        // straight ahead); walking feet keep part of the standing width.
        const side = lerp(
            lerp(r.side, land.side, w * 0.6),
            r.side * P.runWidth,
            moving ? runWOf(ctl.vel.length()) : 0
        );
        const fwd = moving ? land.fwd * clamp(speedRatio, 0, 1.2) : r.fwd;
        const F = pc.pos.clone().add(fromBody(side, fwd, pc.yaw));
        if (!moving) {
            // Standing: square up to the planted foot, centred under the body.
            const o = feet[other(s)],
                ro = REST[other(s)];
            const pair = o.F.clone().add(
                fromBody(r.side - ro.side, r.fwd - ro.fwd, pc.yaw)
            );
            F.lerp(pair, 0.5);
        }
        F.y = ground;
        return { F, yaw: pc.yaw + r.yaw * (1 - w) };
    }
    // A walking turn steps a little wider; running feet stay near one line.
    function turnWidening() {
        const v = ctl.vel.length();
        return (
            P.turnWiden *
            clamp(Math.abs(yawRate) / 2, 0, 1) *
            clamp(v / GAIT_SPEED.WALK, 0, 1) *
            (1 - runWOf(v))
        );
    }
    function constrain(s: Side, target: any) {
        // Never cross, never over-stride: relative to the other foot as it
        // will be when it lands, in the frame the two feet will share.
        const o0 = feet[other(s)],
            f = feet[s];
        const o = o0.swing
            ? { s: o0.s, F: o0.swing.to, yaw: o0.swing.toYaw }
            : o0;
        // the cap is per step: from where the foot lifted, not where it is
        // now in the air (else re-aiming each frame ratchets it round)
        const from = f.swing ? f.swing.fromYaw : f.yaw;
        const dy = wrapAngle(target.yaw - from);
        target.yaw = from + clamp(dy, -P.maxStepYaw, P.maxStepYaw);
        const facingO = o.yaw - REST[o.s as Side].yaw;
        const dOther = wrapAngle(target.yaw - REST[s].yaw - facingO);
        if (Math.abs(dOther) > P.maxSplay)
            target.yaw = facingO + Math.sign(dOther) * P.maxSplay + REST[s].yaw;
        const frame =
            facingO + wrapAngle(target.yaw - REST[s].yaw - facingO) / 2;
        const rel = toBody(target.F.clone().sub(o.F), frame);
        const sign = Math.sign(REST[s].side - REST[other(s)].side);
        // running feet pass close (near one line); walking feet keep apart
        const minWidth = P.minWidth * lerp(1, 0.35, runWOf(ctl.vel.length()));
        if (rel.side * sign < minWidth) rel.side = sign * minWidth;
        // How far ahead a landing may go grows with the speed the body has
        // now, so a short tap from standing is a short step, not a lunge.
        // A step in the air re-aims as the body speeds up, but a step that
        // lifted from near standing stays a short one (no lunge).
        const v = f.swing
            ? Math.min(ctl.vel.length(), f.swing.vLift + 1.5)
            : ctl.vel.length();
        const maxStride =
            clamp(P.strideAt0 + P.strideGain * v, P.strideAt0, P.maxStride) +
            Math.max(0, v - GAIT_SPEED.WALK) * 0.55;
        rel.fwd = clamp(rel.fwd, -maxStride, maxStride);
        target.F = o.F.clone().add(fromBody(rel.side, rel.fwd, frame));
        // also on its own side in the planted foot's own frame, wider in a
        // fast turn
        const w = minWidth + turnWidening();
        const r2 = toBody(target.F.clone().sub(o.F), facingO);
        const beside = smooth(clamp((0.55 - Math.abs(r2.fwd)) / 0.25, 0, 1));
        if (r2.side * sign < w && beside > 0)
            target.F.add(
                sideOf(facingO).multiplyScalar(
                    sign * Math.min(0.25, w - r2.side * sign) * beside
                )
            );
        target.F.y = ground;
        return target;
    }
    function startSwing(s: Side, moving: boolean, speedRatio: number) {
        const f = feet[s];
        const W = WALK.feet[s];
        const rate = moving
            ? clamp(lerp(1.15, 1.0, speedRatio), 0.9, 1.2)
            : P.idleSwingRate;
        let T = W.dur / rate;
        const spd = ctl.vel.length(),
            G = gaitAt(spd);
        if (moving && spd > 0.2) T = Math.min(T, G.fs[s] / G.rate(spd));
        // speeding up: the cadence of the speed the body will have half way
        // through the step (the lobby reaches run speed in half a second)
        for (let i = 0; moving && ctl.accel > 0.5 && i < 2; i++) {
            const vm = spd + ctl.accel * T * 0.5;
            if (vm > 0.2) {
                const Gm = gaitAt(vm);
                T = Math.min(T, Gm.fs[s] / Gm.rate(vm));
            }
        }
        // Speeding up hard (the lobby reaches run speed in half a second):
        // quick short drive steps while going straight. Turning steps keep
        // their pace (the turn rules need it).
        if (
            moving &&
            spd < P.driveUntil &&
            Math.abs(wrapAngle(ctl.goal - footFace)) < 0.5
        ) {
            const gain = Math.max(0, ctl.accel) * T * 0.5;
            T *= lerp(1, P.driveT, clamp(gain / P.driveGain, 0, 1));
        }
        if (!moving) {
            // small adjustments are quick
            const d0 = desired(s, predict(0.35), false, 0);
            const e0 = Math.max(
                f.F.distanceTo(d0.F),
                Math.abs(wrapAngle(d0.yaw - f.yaw)) * 0.22
            );
            T = lerp(0.32, 0.46, clamp(e0 / 0.35, 0, 1));
        }
        const pc = predict(T);
        const tgt = constrain(s, desired(s, pc, moving, speedRatio));
        const dist = f.F.distanceTo(tgt.F);
        const eff = Math.max(dist, Math.abs(wrapAngle(tgt.yaw - f.yaw)) * 0.22);
        const scale = clamp(eff / Math.abs(W.strideLen), 0.25, 1.0);
        const gw = moving ? G.w : { WALK: 1, RUN: 0, SPRINT: 0 };
        const sl = moving
            ? Math.max(Math.abs(W.strideLen), G.strideLen)
            : Math.abs(W.strideLen);
        f.swing = {
            u: 0,
            T,
            from: f.F.clone(),
            fromYaw: f.yaw,
            vLift: spd,
            to: tgt.F,
            toYaw: tgt.yaw,
            scale: moving ? clamp(eff / sl, 0.25, 1.0) : scale,
            moving,
            gw,
            lp: G.lp[s],
            fs: G.fs[s],
        };
        lastStepFoot = s;
    }
    function lateralStart() {
        const tv = intent();
        return (
            tv.lengthSq() > 0 &&
            Math.abs(wrapAngle(yawOfDir(tv.x, tv.z) - ctl.yaw)) > 0.6
        );
    }
    // How far a planted foot is out from under its hip, past what the leg
    // can reach with the hips at most maxDrop lower (0 when it is fine).
    function overReach(s: Side) {
        const hip = ctl.pos.clone().add(fromBody(REST[s].side, 0, ctl.yaw));
        const d = Math.hypot(feet[s].F.x - hip.x, feet[s].F.z - hip.z);
        return Math.max(0, d - P.maxReach * reachOf(s));
    }
    /** How far out a foot can stand from under its hip. */
    function reachOf(s: Side) {
        // with the hips at most maxDrop lower than the pose holds them
        const v = hipH - P.maxDrop * legLen + LEG[s].F.y;
        const L = legLen * P.reach;
        return v < L ? Math.sqrt(L * L - v * v) : 0;
    }
    /** Keep a landing within reach of where the hip will be. */
    function withinReach(s: Side, sw: any) {
        const pc = predict(sw.T * (1 - sw.u));
        const hip = pc.pos.clone().add(fromBody(REST[s].side, 0, pc.yaw));
        const d = sw.to.clone().sub(hip).setY(0);
        const most = P.maxReach * reachOf(s);
        if (d.length() > most) {
            d.setLength(most);
            sw.to.x = hip.x + d.x;
            sw.to.z = hip.z + d.z;
        }
    }
    function plan(dt: number) {
        const speed = ctl.vel.length();
        const tv = intent();
        const moving = tv.lengthSq() > 0 || speed > 0.25;
        if (moving) lastMoveTime = simTime;
        const speedRatio = speed / WALK.v;
        const swinging = SIDES.filter((s) => feet[s].swing);
        // the landing is predicted again every frame until late in flight
        for (const s of swinging) {
            const sw = feet[s].swing;
            // speeding up mid-step: the step quickens with the cadence, or
            // a slow walking step lands late and far and the next foot
            // lands beside it
            if (sw.moving && speed > 0.2 && sw.u < P.retargetUntil) {
                const G = gaitAt(speed);
                const T = G.fs[s] / G.rate(speed);
                if (T < sw.T) sw.T = lerp(sw.T, T, damp(0.08, dt));
            }
            // ...and a foot in the air comes down soon (one that lifted at
            // a walk's pace would fly on for half a second).
            if (sw.moving && reversal(speed) > P.pivotFlight) {
                const rest = (1 - sw.u) * sw.T;
                if (rest > P.pivotLand) sw.T = sw.u * sw.T + P.pivotLand;
            }
            if (sw.u < P.retargetUntil) {
                const pc = predict(sw.T * (1 - sw.u));
                const tgt = constrain(
                    s,
                    desired(s, pc, sw.moving || moving, speedRatio)
                );
                const k = damp(0.05, dt);
                sw.to.lerp(tgt.F, k);
                sw.toYaw += wrapAngle(tgt.yaw - sw.toYaw) * k;
                sw.moving = sw.moving || moving;
            }
            withinReach(s, sw);
        }
        if (moving) {
            if (swinging.length === 0) {
                // First step: carry on alternating when already going, else
                // the foot picked by direction (or it crosses over).
                let s: Side | null =
                    lastStepFoot &&
                    speed > 0.3 &&
                    simTime - feet[lastStepFoot].lastLand < 0.25
                        ? other(lastStepFoot)
                        : null;
                if (!s) {
                    const dir =
                        speed > 0.05
                            ? ctl.vel.clone().normalize()
                            : tv.clone().normalize();
                    const mid = feet.left.F.clone()
                        .add(feet.right.F)
                        .multiplyScalar(0.5);
                    const dl = feet.left.F.clone().sub(mid).dot(dir);
                    const lateral = Math.abs(toBody(dir, ctl.yaw).side) > 0.7;
                    s = lateral
                        ? dl > 0
                            ? "left"
                            : "right"
                        : dl < 0
                        ? "left"
                        : "right";
                }
                void lateralStart;
                // a foot left too far behind goes first, whatever the order
                const o = other(s);
                if (overReach(o) > Math.max(0, overReach(s))) s = o;
                startSwing(s, true, speedRatio);
            } else if (swinging.length === 1) {
                // gait overlap from the clip: the next foot lifts on time
                const s = swinging[0],
                    o = other(s),
                    sw = feet[s].swing;
                const W = WALK.feet[s],
                    Wo = WALK.feet[o];
                let lead = (Wo.t0 - W.t0 + WALK.T) % WALK.T;
                if (sw.gw && sw.gw.WALK < 1)
                    lead =
                        (((((gaitAt(speed).lp[o] - sw.lp) % 1) + 1) % 1) /
                            sw.fs) *
                        W.dur;
                const ob = toBody(feet[o].F.clone().sub(ctl.pos), ctl.yaw);
                // left behind, or (running round a curve) out to the side:
                // lift early before the leg runs out. Walking keeps a foot
                // down beside.
                const behind =
                    runWOf(speed) === 0
                        ? -ob.fwd
                        : Math.max(-ob.fwd, Math.hypot(ob.fwd, ob.side) - 0.3);
                // Reversing at speed: no flight, the next foot waits for
                // this one to land.
                if (
                    (sw.u * W.dur >= lead &&
                        speed > 0.6 &&
                        reversal(speed) < P.pivotFlight) ||
                    (sw.u > 0.45 && behind > P.maxBehind) ||
                    (sw.u > 0.2 && overReach(o) > 0) ||
                    overReach(o) > 0.06 * legLen
                )
                    startSwing(o, true, speedRatio);
            }
            return;
        }
        if (swinging.length) return;
        // Standing: step when the stance is malformed, a foot points the
        // wrong way, or the body has left its support.
        const pc = predict(0.3);
        const settling =
            simTime - lastMoveTime < 1.2 ||
            Math.abs(wrapAngle(ctl.yawTarget - ctl.yaw)) > 0.05;
        const pe = settling ? P.settleErr : P.idleErr,
            ye = settling ? P.settleYawErr : P.idleYawErr;
        const mid = feet.left.F.clone().add(feet.right.F).multiplyScalar(0.5);
        const centre = toBody(pc.pos.clone().sub(mid), pc.yaw);
        const errs = SIDES.map((s) => {
            const o = feet[other(s)],
                r = REST[s],
                ro = REST[other(s)];
            const rel = toBody(feet[s].F.clone().sub(o.F), pc.yaw);
            const ds = rel.side - (r.side - ro.side),
                df = Math.max(
                    0,
                    Math.abs(rel.fwd - (r.fwd - ro.fwd)) - P.stagger
                );
            const yaw = Math.abs(wrapAngle(pc.yaw + r.yaw - feet[s].yaw));
            const away = toBody(feet[s].F.clone().sub(pc.pos), pc.yaw);
            return {
                s,
                shape: Math.hypot(ds, df),
                yaw,
                away: Math.hypot(away.side - r.side, away.fwd - r.fwd),
            };
        });
        const centreErr = Math.hypot(centre.side, centre.fwd * 0.8);
        const need = errs.filter(
            (e) => e.shape > pe || e.yaw > ye || centreErr > P.centreErr
        );
        if (!need.length) return;
        const score = (e: any) =>
            e.shape / pe +
            e.yaw / ye +
            (centreErr > P.centreErr ? e.away / 0.1 : 0);
        need.sort((a, b) => score(b) - score(a));
        let s = need[0].s;
        // Alternate: right after a step the other foot goes next.
        const recent =
            lastStepFoot && simTime - feet[lastStepFoot].lastLand < 0.6;
        if (recent && s === lastStepFoot) {
            const o = errs.find((e) => e.s === other(lastStepFoot));
            if (
                o.shape > pe * 0.5 ||
                o.yaw > ye * 0.5 ||
                centreErr > P.centreErr
            )
                s = o.s;
            else if (score(need[0]) < 2.5) return;
        }
        // turning: the foot on the turn side opens first
        const turn = wrapAngle(
            pc.yaw -
                Math.atan2(
                    Math.sin(feet.left.yaw) + Math.sin(feet.right.yaw),
                    Math.cos(feet.left.yaw) + Math.cos(feet.right.yaw)
                )
        );
        if (
            Math.abs(turn) > 0.5 &&
            (lastStepFoot === null ||
                simTime - Math.max(feet.left.lastLand, feet.right.lastLand) >
                    0.3)
        )
            s = turn > 0 === REST.left.side < 0 ? "left" : "right";
        if (simTime - feet[other(s)].lastLand < 0.06) return;
        startSwing(s, false, 0);
    }
    // While one foot swings in a turn, the planted one pivots on its ball.
    function pivotStance(dt: number) {
        for (const s of SIDES) {
            const sw = feet[s].swing,
                st = feet[other(s)];
            if (!sw || st.swing) continue;
            if (sw.moving && ctl.turnSign) continue;
            if (sw.moving && sw.from.distanceTo(st.F) > 0.5) continue;
            const goal = ctl.yawTarget + REST[st.s as Side].yaw;
            const err = wrapAngle(goal - st.yaw);
            if (Math.abs(err) < 0.15) continue;
            st.pivoted = st.pivoted || 0;
            const room = P.maxPivot - Math.abs(st.pivoted);
            if (room <= 0) continue;
            const d =
                Math.sign(err) *
                Math.min(Math.abs(err) * damp(0.12, dt), room, Math.abs(err));
            const L = LEG[st.s as Side];
            const ballOff = (y: number) =>
                L.B.clone().sub(L.F).setY(0).applyQuaternion(Qy(y));
            const ball = st.F.clone().add(ballOff(st.yaw));
            st.yaw += d;
            st.pivoted += d;
            st.F = ball.sub(ballOff(st.yaw));
        }
    }
    function advanceSwings(dt: number) {
        // the foot that lands first goes first: the other one then arcs
        // round it as planted this frame, not as still in the air
        const left = (k: Side) =>
            feet[k].swing ? (1 - feet[k].swing.u) * feet[k].swing.T : 0;
        for (const s of [...SIDES].sort((a, b) => left(a) - left(b))) {
            const f = feet[s],
                sw = f.swing;
            if (!sw) continue;
            sw.u = Math.min(1, sw.u + dt / sw.T);
            const sm = swingSample(s, sw.u, sw.gw);
            // at full walking speed the clip's foot waits then rushes:
            // spread it a little
            if (sw.moving && (!sw.gw || sw.gw.WALK > 0))
                sm.p = lerp(
                    sm.p,
                    smooth(clamp((sw.u - 0.08) / 0.84, 0, 1)),
                    0.35 * (sw.gw ? sw.gw.WALK : 1)
                );
            f.F = sw.from.clone().lerp(sw.to, clamp(sm.p, 0, 1.05));
            // Running round a curve the two prints sit on the arc, and the
            // straight line between them cuts inside it by the arc's
            // sagitta (c^2 w / 8v), under the body: the foot follows the arc.
            const spd = ctl.vel.length();
            // (the inside foot only: it is the one that would swing in
            // under the body; the outside foot passing wide reads as a kick)
            const inward = V(
                Math.sin(
                    Math.atan2(ctl.vel.x, ctl.vel.z) +
                        (Math.sign(ctl.turn) * Math.PI) / 2
                ),
                0,
                Math.cos(
                    Math.atan2(ctl.vel.x, ctl.vel.z) +
                        (Math.sign(ctl.turn) * Math.PI) / 2
                )
            );
            const inside =
                sideOf(ctl.yaw).multiplyScalar(REST[s].side).dot(inward) > 0;
            if (inside && sw.moving && Math.abs(ctl.turn) > 0.1 && spd > 1) {
                const c = sw.to.clone().sub(sw.from).setY(0);
                const L = c.length();
                if (L > 0.2) {
                    const sag = Math.min(
                        0.35,
                        (L * L * Math.abs(ctl.turn)) / (8 * spd)
                    );
                    const q = clamp(sm.p, 0, 1),
                        out =
                            Math.atan2(c.x, c.z) -
                            (Math.sign(ctl.turn) * Math.PI) / 2;
                    f.F.x += Math.sin(out) * sag * 4 * q * (1 - q);
                    f.F.z += Math.cos(out) * sag * 4 * q * (1 - q);
                }
            }
            f.yaw =
                sw.fromYaw +
                wrapAngle(sw.toYaw - sw.fromYaw) * smooth(clamp(sm.p, 0, 1));
            // the swing arcs around the planted foot, never through it
            const o = feet[other(s)];
            if (!o.swing && sw.from.distanceTo(sw.to) > 0.05) {
                const fo = o.yaw - REST[o.s as Side].yaw,
                    sg = Math.sign(REST[s].side - REST[o.s as Side].side);
                const rel = toBody(f.F.clone().sub(o.F), fo);
                const beside = smooth(
                    clamp((0.6 - Math.abs(rel.fwd)) / 0.3, 0, 1)
                );
                // a running leg passes close by (the lean carries the turn)
                const gap = P.pathGap + turnWidening();
                const short = gap - rel.side * sg;
                if (short > 0 && beside > 0)
                    f.F.add(sideOf(fo).multiplyScalar(sg * short * beside));
            }
            f.F.y = ground;
            f.h = sm.h * Math.max(sw.scale, 0.45);
            f.pitch = sm.pitch * sw.scale;
            if (sw.u >= 1) {
                f.F.copy(sw.to);
                f.F.y = ground;
                f.yaw = sw.toYaw;
                f.h = 0;
                f.pitch = 0;
                f.swing = null;
                f.lastLand = simTime;
                f.pivoted = 0;
                feet[other(s)].pivoted = 0;
            }
        }
        // Both feet in the air (running, or a quick cut): each stays on its
        // own side of the body's line, or a fast turn swings one across.
        if (feet.left.swing && feet.right.swing) {
            const sg = Math.sign(REST.left.side - REST.right.side);
            const rel = toBody(feet.left.F.clone().sub(feet.right.F), ctl.yaw);
            const gap = P.pathGap;
            const short = gap - rel.side * sg;
            if (short > 0) {
                const push = sideOf(ctl.yaw).multiplyScalar((sg * short) / 2);
                feet.left.F.add(push);
                feet.right.F.sub(push);
            }
        }
    }

    // ---------- body ----------
    const UPPER = new Set(
        names.filter((n) => !/UpperLeg|LowerLeg|Foot|Toes/.test(n))
    );
    const idleP = makePose(),
        walkP = makePose(),
        runP = makePose(),
        sprintP = makePose(),
        outP = makePose(),
        mixerP = makePose();
    function clipPhase(dt: number) {
        const sws = SIDES.filter((k) => feet[k].swing).sort(
            (a, b) => feet[b].swing.u - feet[a].swing.u
        );
        const T = WALK.T;
        let target: number;
        if (sws.length) {
            const sw = feet[sws[0]].swing;
            const lp = sw.lp ?? WALK.feet[sws[0]].lp,
                fs = sw.fs ?? WALK.feet[sws[0]].fs;
            target = (lp + sw.u * fs) % 1;
            if (sw.gw && sw.gw.WALK < 1) {
                // running: arms on their own clock, gently pulled to the feet
                const v = ctl.vel.length(),
                    rate = v > 0.3 ? gaitAt(v).rate(v) : fs / sw.T;
                gph = (gph + rate * dt) % 1;
                const d2 = ((((target - gph) % 1) + 1.5) % 1) - 0.5;
                gph = (gph + d2 * damp(0.2, dt) + 1) % 1;
                phase = (gph * T + WALK.feet.left.t0) % T;
                return;
            }
        } else {
            const next = lastStepFoot ? WALK.feet[other(lastStepFoot)].lp : gph;
            const d = (next - gph + 1) % 1;
            target =
                d > 0.02 / T && d < 0.6 ? (gph + Math.min(d, dt / T)) % 1 : gph;
        }
        const diff = ((((target - gph) % 1) + 1.5) % 1) - 0.5;
        gph = (gph + diff * damp(0.05, dt) + 1) % 1;
        phase = (gph * T + WALK.feet.left.t0) % T;
    }
    const qa = new THREE.Quaternion();
    function aimBasis(restDir: any, rf: any, dir: any, fwd: any) {
        const y0 = restDir.clone().normalize(),
            z0 = rf.clone().addScaledVector(y0, -rf.dot(y0)).normalize(),
            x0 = V().crossVectors(y0, z0);
        const y1 = dir.clone().normalize(),
            z1 = fwd.clone().addScaledVector(y1, -fwd.dot(y1)).normalize(),
            x1 = V().crossVectors(y1, z1);
        const m0 = new THREE.Matrix4().makeBasis(x0, y0, z0),
            m1 = new THREE.Matrix4().makeBasis(x1, y1, z1);
        return new THREE.Quaternion().setFromRotationMatrix(
            m1.multiply(m0.transpose())
        );
    }
    function setWorldQuat(n: any, qw: any) {
        n.parent.getWorldQuaternion(qa);
        n.quaternion.copy(qa.invert().multiply(qw));
        n.updateMatrixWorld(true);
    }
    function solveLeg(
        s: Side,
        target: any,
        footYaw: number,
        pitch: number,
        poleYaw = footYaw
    ) {
        const L = LEG[s];
        const up = node(`${s}UpperLeg`),
            lo = node(`${s}LowerLeg`),
            ft = node(`${s}Foot`);
        const hip = wp(`${s}UpperLeg`);
        const toT = target.clone().sub(hip);
        const d = clamp(
            toT.length(),
            Math.abs(L.a - L.b) + 1e-3,
            L.a + L.b - 1e-4
        );
        const dir = toT.normalize();
        const pole = fwdOf(poleYaw).add(V(0, 0.15, 0));
        const n = pole.addScaledVector(dir, -pole.dot(dir)).normalize();
        const cosA = clamp(
            (L.a * L.a + d * d - L.b * L.b) / (2 * L.a * d),
            -1,
            1
        );
        const sinA = Math.sqrt(1 - cosA * cosA);
        const knee = hip
            .clone()
            .addScaledVector(dir, cosA * L.a)
            .addScaledVector(n, sinA * L.a);
        const ankle = hip.clone().addScaledVector(dir, d);
        setWorldQuat(
            up,
            aimBasis(L.thighDir, restFwd, knee.clone().sub(hip), n)
        );
        setWorldQuat(
            lo,
            aimBasis(L.shinDir, restFwd, ankle.clone().sub(knee), n)
        );
        setWorldQuat(ft, Qy(footYaw).multiply(Qx(pitch)));
    }
    /** A world-space offset (avatar metres) as a hips-local one. */
    function hipsLocal(v: any) {
        const parent = hipsNode.parent;
        const q = parent.getWorldQuaternion(new THREE.Quaternion()).invert();
        const s = parent.getWorldScale(V()).x || 1;
        return v
            .clone()
            .multiplyScalar(unit / s)
            .applyQuaternion(q);
    }
    function solveBody(dt: number) {
        idleT += dt;
        clipPhase(dt);
        const speed = ctl.vel.length();
        const speedRatio = clamp(speed / WALK.v, 0, 1);
        const swingScale = Math.max(
            ...SIDES.map((s) => (feet[s].swing ? feet[s].swing.scale : 0))
        );
        gaitW = lerp(gaitW, speedRatio, damp(0.12, dt));
        stepW = lerp(stepW, swingScale * 0.45, damp(0.1, dt));
        const w = clamp(Math.max(gaitW, stepW), 0, 1);
        samplePose("IDLE", idleT, idleP);
        samplePose("WALK", phase, walkP);
        const gwT = gaitWeights(speed);
        for (const n of GAIT_NAMES)
            gwS[n] = lerp(gwS[n], gwT[n], damp(0.12, dt));
        let meanY = WALK_MEAN_Y;
        if (
            (gwS.RUN > 0.002 && GAITS.RUN) ||
            (gwS.SPRINT > 0.002 && GAITS.SPRINT)
        ) {
            const tot = gwS.WALK + gwS.RUN + gwS.SPRINT;
            if (GAITS.RUN) {
                const R = GAITS.RUN;
                samplePose("RUN", (gph * R.T + R.feet.left.t0) % R.T, runP);
                blendPose(
                    walkP,
                    runP,
                    gwS.RUN / Math.max(1e-6, gwS.WALK + gwS.RUN),
                    walkP
                );
            }
            if (GAITS.SPRINT) {
                const S = GAITS.SPRINT;
                samplePose(
                    "SPRINT",
                    (gph * S.T + S.feet.left.t0) % S.T,
                    sprintP
                );
                blendPose(walkP, sprintP, gwS.SPRINT / tot, walkP);
            }
            meanY =
                (WALK_MEAN_Y * gwS.WALK +
                    (GAITS.RUN?.meanY ?? WALK_MEAN_Y) * gwS.RUN +
                    (GAITS.SPRINT?.meanY ?? WALK_MEAN_Y) * gwS.SPRINT) /
                tot;
        }
        blendPose(idleP, walkP, w, outP, UPPER);
        // hips: idle hips plus each gait's bob, sideways sway halved
        const hp = V().fromArray(idleP.hp);
        hp.y += (walkP.hp[1] - meanY) * w;
        hp.y += (meanY - WALK_MEAN_Y) * w * 0.5;
        hp.x += walkP.hp[0] * w * 0.5;
        outP.hp.set([hp.x, hp.y, hp.z]);
        applyPose(outP);

        // Weight over the stance foot during a step; over the feet standing.
        const sw = SIDES.find((k) => feet[k].swing);
        const mid = feet.left.F.clone().add(feet.right.F).multiplyScalar(0.5);
        let shiftT = V();
        if (sw) {
            const env = Math.sin(
                Math.PI * clamp(feet[sw].swing.u * 1.15, 0, 1)
            );
            shiftT = feet[other(sw)].F.clone()
                .sub(mid)
                .multiplyScalar(0.3 * env * (1 - gaitW));
        }
        const standPull = 1 - clamp(speed / 0.4, 0, 1);
        shiftT.add(
            mid
                .clone()
                .sub(ctl.pos)
                .setY(0)
                .multiplyScalar(0.55 * standPull)
        );
        hipShift.lerp(shiftT, damp(0.09, dt));
        hipsNode.position.add(hipsLocal(hipShift));

        // The body faces ctl.yaw (which follows what the feet can do), not
        // the root's yaw; the pelvis follows the feet, the spine and head
        // carry the rest.
        const footYaw = Math.atan2(
            Math.sin(feet.left.yaw) + Math.sin(feet.right.yaw),
            Math.cos(feet.left.yaw) + Math.cos(feet.right.yaw)
        );
        let delta =
            clamp(wrapAngle(footYaw - ctl.yaw) * 0.7, -0.7, 0.7) *
            (1 - gaitW * 0.7);
        const fastTurn = speed > 0.5;
        if (simTime - aroundAt < 0.8 || fastTurn) {
            const lead =
                simTime - aroundAt < 0.8 ? P.pelvisLead : P.pelvisLeadRun;
            const fl = feet.left.yaw - REST.left.yaw,
                frr = feet.right.yaw - REST.right.yaw;
            const p = ctl.yaw + delta;
            const lo = Math.max(wrapAngle(fl - p), wrapAngle(frr - p)) - lead;
            const hi = Math.min(wrapAngle(fl - p), wrapAngle(frr - p)) + lead;
            delta += lo <= hi ? clamp(0, lo, hi) : (lo + hi) / 2;
        }
        const facing = wrapAngle(ctl.yaw - ctl.rootYaw);
        hipsNode.quaternion.premultiply(Qy(facing + delta));
        // lean into a moving turn: atan(v omega / g), capped
        const om = wrapAngle(ctl.yaw - lastYaw) / Math.max(dt, 1e-4);
        lastYaw = ctl.yaw;
        const leanT =
            clamp(Math.atan((speed * om) / 9.81) * 0.8, -0.28, 0.28) *
            clamp((speed - 0.8) / 1.5, 0, 1);
        leanS = lerp(leanS, leanT, damp(0.08, dt));
        if (Math.abs(leanS) > 1e-4)
            hipsNode.quaternion.premultiply(
                new THREE.Quaternion().setFromAxisAngle(leanAxis, leanS)
            );
        const look = clamp(
            wrapAngle(ctl.yawTarget - ctl.yaw) * 0.45,
            -0.55,
            0.55
        );
        const chain: [string, number, number][] = [
            ["spine", -0.35, 0],
            ["chest", -0.3, 0.15],
            ["upperChest", -0.2, 0.15],
            ["neck", -0.15, 0.3],
            ["head", 0, 0.4],
        ];
        for (const [n, k, kl] of chain)
            node(n)?.quaternion.premultiply(Qy(delta * k + look * kl));

        // Hips height: drop just enough that both legs reach.
        root.updateMatrixWorld(true);
        const targets: Record<Side, any> = {} as any;
        let need = -Infinity;
        for (const s of SIDES) {
            const f = feet[s];
            targets[s] = ankleFromFootbase(
                s,
                f.F,
                f.h || 0,
                f.yaw,
                f.pitch || 0
            );
            const hip = wp(`${s}UpperLeg`);
            const dh = Math.hypot(hip.x - targets[s].x, hip.z - targets[s].z);
            const Lmax = legLen * P.reach;
            const vert = dh < Lmax ? Math.sqrt(Lmax * Lmax - dh * dh) : 0;
            need = Math.max(need, hip.y - targets[s].y - vert);
        }
        hipH = wp("leftUpperLeg").y - ground;
        const lift =
            need < 0
                ? need * P.standLift * (1 - clamp(gaitW * 1.5, 0, 1))
                : need;
        hipDrop = Math.max(lift, lerp(hipDrop, lift, damp(0.12, dt)));
        // never sink into a sit: a leg that can't reach stays a little short
        // (and plan() steps it)
        hipDrop = Math.min(hipDrop, P.maxDrop * legLen);
        hipsNode.position.add(hipsLocal(V(0, -hipDrop, 0)));
        root.updateMatrixWorld(true);
        // at running speed a swinging knee points between foot and pelvis
        const hq = hipsNode.getWorldQuaternion(new THREE.Quaternion());
        const pf = restFwd.clone().applyQuaternion(hq).setY(0).normalize();
        const pelvisYaw = yawOfDir(pf.x, pf.z);
        // A foot in the air never passes to the other side of the pelvis
        // (a fast cut turns the pelvis under a lifted leg).
        {
            const sg = Math.sign(REST.left.side - REST.right.side);
            const side = sideOf(pelvisYaw);
            const apart =
                targets.left.clone().sub(targets.right).dot(side) * sg;
            const gap = P.pathGap;
            const airL = !!feet.left.swing,
                airR = !!feet.right.swing;
            if (apart < gap && (airL || airR)) {
                const short = gap - apart;
                const kL = airL ? (airR ? 0.5 : 1) : 0;
                targets.left.addScaledVector(side, sg * short * kL);
                targets.right.addScaledVector(side, -sg * short * (1 - kL));
            }
        }
        const kpw = 0.5 * clamp((speed - 1.2) / 1.0, 0, 1);
        for (const s of SIDES) {
            const fy = feet[s].yaw,
                py = pelvisYaw + REST[s].yaw;
            solveLeg(
                s,
                targets[s],
                fy,
                feet[s].pitch || 0,
                feet[s].swing && kpw > 0 ? fy + wrapAngle(py - fy) * kpw : fy
            );
        }
    }

    function begin(fromPose = true) {
        const { p, yaw } = readRoot();
        ground = p.y;
        prevPos.copy(p);
        ctl.pos.set(p.x, ground, p.z);
        ctl.vel.set(0, 0, 0);
        ctl.accel = 0;
        ctl.turn = 0;
        ctl.rootYaw = ctl.yaw = ctl.yawTarget = ctl.goal = yaw;
        ctl.turnSign = 0;
        reversing = false;
        footFace = yaw;
        hipShift.set(0, 0, 0);
        hipDrop = 0;
        lastStepFoot = null;
        // the feet start where the mixer's pose put them (after a gap,
        // standing: the clip may be mid-stride)
        resetFeet(fromPose);
        measureFootFace();
        footFace = yaw;
        live = true;
    }

    return {
        get weight() {
            return weight;
        },
        debug() {
            return { ctl, footFace, feet, aroundAt, simTime, GAITS, reversing };
        },
        feet() {
            const out: any = {};
            for (const s of SIDES)
                out[s] = feet[s]
                    ? {
                          x: feet[s].F.x * legUnit,
                          z: feet[s].F.z * legUnit,
                          planted: !feet[s].swing,
                      }
                    : { x: 0, z: 0, planted: true };
            return out;
        },
        restore() {
            // The mixer leaves bones without tracks alone; put them back.
            nodes.forEach((b, i) => {
                if (!animated.has(i)) b.quaternion.copy(restQ[i]);
            });
        },
        reset() {
            fresh = true;
        },
        update(dt, motion) {
            const want = !!motion && motion.grounded !== false;
            weight = clamp(weight + (want ? 1 : -1) * (dt / P.fade), 0, 1);
            if (!want) {
                live = false;
                return weight > 0 ? blendOut() : false;
            }
            if (dt <= 0) return weight > 0;
            // the mixer's pose, to hand over from and back to
            nodes.forEach((b, i) => b.quaternion.toArray(mixerP.q, i * 4));
            hipsNode.position.toArray(mixerP.hp);
            if (!live || fresh) {
                begin(!fresh);
                fresh = false;
            } else {
                const { p } = readRoot();
                // a jump in place (teleport, travel): start over there
                if (p.distanceTo(prevPos) > 1.5) begin();
            }
            simTime += dt;
            measureFootFace();
            observe(dt, motion);
            yawRate = lerp(
                yawRate,
                wrapAngle(ctl.yaw - yawPrev) / dt,
                damp(0.05, dt)
            );
            yawPrev = ctl.yaw;
            plan(dt);
            pivotStance(dt);
            advanceSwings(dt);
            solveBody(dt);
            if (trace) record(dt, motion);
            if (weight < 1) mixIn(weight);
            return true;
        },
    };

    // TEMPORARY (remove before the pull request): `?stepsdebug=1` keeps
    // the last frames on window.__steps for browser checks.
    function record(dt: number, motion: LobbyMotionInput) {
        const r = (v: number) => Math.round(v * 1000) / 1000;
        const foot = (f: any) => [
            r(f.F.x),
            r(f.F.z),
            r(f.yaw),
            f.swing ? r(f.swing.u) : -1,
            f.swing ? r(f.swing.T) : 0,
        ];
        trace.push({
            t: r(simTime),
            dt: r(dt),
            unit: r(unit),
            p: [r(ctl.pos.x), r(ctl.pos.z)],
            v: [r(ctl.vel.x), r(ctl.vel.z)],
            rootYaw: r(ctl.rootYaw),
            yaw: r(ctl.yaw),
            target: r(ctl.yawTarget),
            footFace: r(footFace),
            turnSign: ctl.turnSign,
            in: {
                speed: r(motion.speed),
                stopping: motion.stopping,
                turnIntent: r(motion.turnIntent ?? NaN),
            },
            L: foot(feet.left),
            R: foot(feet.right),
        });
        if (trace.length > 900) trace.splice(0, trace.length - 900);
    }
    /** While handing over, show part mixer, part footsteps. */
    function mixIn(w: number) {
        const a = smooth(w);
        nodes.forEach((b, i) => {
            b.quaternion.toArray(outP.q, i * 4);
            THREE.Quaternion.slerpFlat(
                outP.q,
                i * 4,
                mixerP.q,
                i * 4,
                outP.q,
                i * 4,
                a
            );
            b.quaternion.fromArray(outP.q, i * 4);
        });
        const h = V().fromArray(mixerP.hp);
        hipsNode.position.lerpVectors(h, hipsNode.position.clone(), a);
    }
    function blendOut() {
        // Fading back to the mixer: hold the last pose, weighted.
        const a = smooth(weight);
        nodes.forEach((b, i) => {
            b.quaternion.toArray(mixerP.q, i * 4);
            THREE.Quaternion.slerpFlat(
                mixerP.q,
                i * 4,
                mixerP.q,
                i * 4,
                outP.q,
                i * 4,
                a
            );
            b.quaternion.fromArray(mixerP.q, i * 4);
        });
        return true;
    }
}
