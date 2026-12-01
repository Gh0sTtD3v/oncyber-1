import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
    checkKimodo,
    kimodoClip,
    kimodoMoments,
    fitMove,
    smoothKimodo,
    readNpz,
    CANONICAL_HIPS_CM,
} from "../src/kimodo.ts";

// Two motions from Kimodo's own examples (Apache-2.0, see fixtures/kimodo/README.md),
// cut short: a run and leap, and a two-handed pick-up.
const load = (name) =>
    readNpz(
        readFileSync(new URL(`./fixtures/kimodo/${name}.npz`, import.meta.url))
    );

test("reads Kimodo's .npz arrays", () => {
    const npz = load("run-leap");
    assert.deepEqual(npz.global_rot_mats.shape, [60, 30, 3, 3]);
    assert.deepEqual(npz.posed_joints.shape, [60, 30, 3]);
    assert.deepEqual(npz.foot_contacts.shape, [60, 4]);
});

test("a generated motion becomes a lobby clip that rebuilds the source within millimetres", () => {
    for (const name of ["run-leap", "pick-up"]) {
        const made = kimodoClip(load(name), { name: "X" });
        // Rebuilt from the tracks alone, every joint lands where Kimodo put it.
        assert.ok(made.fkError < 0.005, `${name} fk ${made.fkError}`);
        const bones = made.clip.tracks.map((t) => t.name);
        assert.equal(bones.length, 23);
        assert.ok(bones.includes("mixamorigLeftUpLeg.quaternion"));
        assert.ok(bones.includes("mixamorigHips.position"));
        for (const track of made.clip.tracks)
            assert.equal(
                track.values.length,
                track.times.length * (track.name.endsWith("position") ? 3 : 4)
            );
    }
});

test("standing hips sit at the lobby's canonical height; travel is taken out unless kept", () => {
    const run = kimodoClip(load("run-leap"), { name: "RUN" });
    const hips = run.clip.tracks.at(-1).values;
    assert.ok(Math.abs(hips[1] - CANONICAL_HIPS_CM) < 3, `hips ${hips[1]}`);
    // The run goes 3.4 m forward; in place, start and end are level.
    assert.ok(run.travel[2] > 3);
    assert.ok(Math.abs(hips.at(-1) - hips[2]) < 1e-3);
    const kept = kimodoClip(load("run-leap"), {
        name: "RUN",
        keepTravel: true,
    });
    const k = kept.clip.tracks.at(-1).values;
    assert.ok(Math.abs(k.at(-1) / CANONICAL_HIPS_CM - run.travel[2]) < 0.05);
});

test("foot contacts come from the model's labels", () => {
    const run = kimodoClip(load("run-leap"), { name: "RUN" });
    // Running, each foot is planted more than once and not all the time.
    assert.ok(run.contacts.left.length >= 2 && run.contacts.right.length >= 2);
    const pick = kimodoClip(load("pick-up"), { name: "PICK" });
    // Picking up in place, both feet stay down.
    assert.deepEqual(pick.contacts.left, [[0, 1]]);
    assert.deepEqual(pick.contacts.right, [[0, 1]]);
});

test("the checks pass Kimodo's own examples and name what is wrong with a bad motion", () => {
    for (const name of ["run-leap", "pick-up"]) {
        const report = checkKimodo(load(name));
        assert.ok(report.ok, `${name}: ${report.problems.join(" ")}`);
    }
    // The left foot (joint 24) drifts sideways while it is planted.
    const slid = load("pick-up");
    for (let f = 0; f < 45; f++)
        slid.posed_joints.data[(f * 30 + 24) * 3] += f * 0.03;
    const slide = checkKimodo(slid);
    assert.ok(!slide.ok && /slides/.test(slide.problems[0]));
    // A hand (joint 13) dips under the floor for a frame.
    const sunk = load("pick-up");
    sunk.posed_joints.data[(20 * 30 + 13) * 3 + 1] = -0.2;
    assert.ok(
        checkKimodo(sunk).problems.some((p) => /under the floor/.test(p))
    );
});

test("a pinned hand is measured against where the game asked for it", () => {
    const npz = load("pick-up");
    const f = 30,
        j = 19; // right hand
    const at = [0, 1, 2].map(
        (c) => npz.posed_joints.data[(f * 30 + j) * 3 + c]
    );
    const pin = { joint: "rightHand", time: 1, at };
    assert.ok(checkKimodo(npz, { pins: [pin] }).pinMiss < 1e-6);
    const off = checkKimodo(npz, {
        pins: [{ ...pin, at: [at[0] + 0.2, at[1], at[2]] }],
    });
    assert.ok(!off.ok && /misses its place by 20.0 cm/.test(off.problems[0]));
});

test("beats say whether it is the move that was asked for", () => {
    // Picking up: both hands go ahead of the hips; nobody's hand goes overhead.
    const reach = [{ joint: "rightHand", ahead: 0.3, label: "reach forward" }];
    const up = [{ joint: "rightHand", above: 1.9, label: "hand overhead" }];
    const pick = checkKimodo(load("pick-up"), { beats: reach });
    assert.ok(pick.ok && pick.beats[0] > 0);
    const wrong = checkKimodo(load("pick-up"), { beats: up });
    assert.ok(
        !wrong.ok && /never does "hand overhead"/.test(wrong.problems[0])
    );
    // In order: reaching forward first and overhead after is not met by
    // a reach alone, and a reach that must come after the end never does.
    const late = checkKimodo(load("pick-up"), {
        beats: [reach[0], { ...reach[0], from: 0.999, ahead: 2 }],
    });
    assert.deepEqual([late.beats[0] !== null, late.beats[1]], [true, null]);
});

// A made-up underarm swing: the right hand (joint 19 of 30) goes from
// behind the hips, down and through to the front; `speed(t)` shapes it.
function swing(speed) {
    const frames = 31,
        joints = 30;
    const data = new Float32Array(frames * joints * 3);
    let phase = 0;
    for (let f = 0; f < frames; f++) {
        phase += speed(f / (frames - 1));
        for (let j = 0; j < joints; j++) data[(f * joints + j) * 3 + 1] = 1;
        const a = -1 + phase; // radians from straight back
        data[(f * joints + 19) * 3 + 1] = 1.4 - 0.7 * Math.cos(a * 0.9);
        data[(f * joints + 19) * 3 + 2] = 0.7 * Math.sin(a * 0.9);
    }
    return { posed_joints: { shape: [frames, joints, 3], data } };
}
const bowl = {
    beats: [
        { joint: "rightHand", behind: 0.4, label: "backswing" },
        { joint: "rightHand", ahead: 0.3, label: "release" },
    ],
    swings: [{ joint: "rightHand", from: 0, to: 1, label: "delivery" }],
};

test("a swing that pauses on its way to the release is refused; one motion passes", () => {
    const smooth = checkKimodo(
        swing((t) => 0.02 + 0.12 * Math.sin(Math.PI * Math.min(1, t * 1.2))),
        bowl
    );
    assert.ok(smooth.ok, smooth.problems.join(" "));
    assert.ok(smooth.swings[0] > 0.55);
    // The same swing, stalling halfway (settling into a pinned pose).
    const stalled = checkKimodo(
        swing((t) => (t > 0.35 && t < 0.5 ? 0.004 : 0.09)),
        bowl
    );
    assert.ok(!stalled.ok);
    assert.match(
        stalled.problems[0],
        /delivery hesitates: at 0\.\d+ s the rightHand is down to \d+% of its speed/
    );
});

test("moments: the release is the hand at its fastest, with the velocity a ball leaves at", () => {
    const [release] = kimodoMoments(
        swing((t) => 0.02 + 0.12 * Math.sin(Math.PI * t)),
        [{ name: "release", joint: "rightHand", pick: "fastest" }]
    );
    // Fastest mid-swing, low, moving forward.
    assert.ok(release.time > 0.3 && release.time < 0.7, `time ${release.time}`);
    assert.ok(release.at[1] < 0.9, `height ${release.at[1]}`);
    assert.ok(release.velocity[2] > 1.5, `forward ${release.velocity[2]}`);
});

test("a move with a walk up to it, or one that travels, is refused when the game says so", () => {
    const beats = [{ joint: "rightHand", ahead: 0.3, label: "reach forward" }];
    const pick = checkKimodo(load("pick-up"), { beats });
    assert.ok(pick.ok && pick.travel < 1.5, `travel ${pick.travel}`);
    const late = checkKimodo(load("pick-up"), {
        beats,
        limits: { leadIn: pick.beats[0] / 2 },
    });
    assert.ok(!late.ok && /no walk up to it/.test(late.problems.join(" ")));
    const leap = checkKimodo(load("run-leap"));
    assert.ok(leap.travel > 1.5, `travel ${leap.travel}`);
    const far = checkKimodo(load("run-leap"), { limits: { travel: 1.5 } });
    assert.ok(/stays in place/.test(far.problems.join(" ")));
});

test("moments find the top of a backswing: the hand furthest behind the hips", () => {
    const [back, front] = kimodoMoments(load("pick-up"), [
        { name: "back", joint: "rightHand", pick: "rearmost" },
        { name: "front", joint: "rightHand", pick: "foremost" },
    ]);
    assert.ok(front.at[2] > back.at[2] + 0.2, `${front.at} / ${back.at}`);
});

test("a made leap is fitted to an action: only the time off the ground, the hips over the feet, as long as the world says", () => {
    const npz = load("run-leap");
    const whole = kimodoClip(npz, { name: "LEAP" });
    const fitted = fitMove(npz, { name: "LEAP", duration: 0.6 });
    assert.ok(Math.abs(fitted.clip.duration - 0.6) < 1e-6);
    assert.ok(
        fitted.window[1] - fitted.window[0] < whole.clip.duration * 0.8,
        `window ${fitted.window}`
    );
    assert.ok(fitted.lift > 0.05, `the feet leave the ground (${fitted.lift})`);
    const hips = (clip) =>
        clip.tracks
            .find((t) => t.name === "mixamorigHips.position")
            .values.filter((_, i) => i % 3 === 1);
    // What the feet rise is taken off the hips: the world gives the rise.
    const first = Math.round(fitted.window[0] * 30);
    const before = hips(whole.clip).slice(
        first,
        first + hips(fitted.clip).length
    );
    const after = hips(fitted.clip);
    assert.ok(after.every((y, i) => y <= before[i] + 1e-6));
    assert.ok(Math.max(...before.map((y, i) => y - after[i])) > 5);
    const t = fitted.clip.tracks[0].times;
    assert.ok(t[0] === 0 && Math.abs(t.at(-1) - 0.6) < 1e-6);
    // A stretch chosen by hand, at its own length.
    const cut = fitMove(npz, { name: "LEAP", window: [0.5, 1] });
    assert.ok(Math.abs(cut.clip.duration - 0.5) < 0.04);
});

test("a shaking motion is caught, and smoothing takes the shake out without slowing the move", () => {
    const npz = load("run-leap");
    const clean = checkKimodo(npz);
    assert.ok(clean.shake < 0.002, `clean ${clean.shake}`);
    // Every other frame nudged 6 mm one way, then the other: what a
    // too-strongly guided generation looks like.
    const [, joints] = npz.posed_joints.shape;
    const shaky = {
        ...npz,
        posed_joints: {
            ...npz.posed_joints,
            data: Float32Array.from(
                npz.posed_joints.data,
                (v, i) =>
                    v +
                    (Math.floor(i / (joints * 3)) % 2 ? 1 : -1) *
                        0.006 *
                        Math.sin(i * 12.9898)
            ),
        },
    };
    const report = checkKimodo(shaky);
    assert.ok(!report.ok && /shakes/.test(report.problems.join(" ")));
    const smooth = smoothKimodo(shaky);
    assert.ok(checkKimodo(smooth).shake < 0.002);
    assert.equal(shaky.posed_joints.data[40], shaky.posed_joints.data[40]);
    // The fastest the hand goes is kept to within a few percent.
    const peak = (motion) =>
        Math.hypot(
            ...kimodoMoments(motion, [
                { name: "fast", joint: "rightHand", pick: "fastest" },
            ])[0].velocity
        );
    assert.ok(peak(smoothKimodo(npz)) > peak(npz) * 0.95);
    // Rotations stay rotations: the clip still matches its joints.
    assert.ok(kimodoClip(smoothKimodo(npz), { name: "S" }).fkError < 0.03);
});

test("a wrist that flips for one frame is caught and cleaned", () => {
    const npz = load("pick-up");
    assert.ok(checkKimodo(npz).flip < 15, `clean ${checkKimodo(npz).flip}`);
    // The right forearm turned half a turn about its own length at one
    // frame: the hand stays where it is, the arm shakes.
    const [frames, joints] = npz.global_rot_mats.shape;
    const data = Float32Array.from(npz.global_rot_mats.data);
    const f = Math.floor(frames / 2);
    const j = 5; // any joint: the check looks at all of them
    const o = (f * joints + j) * 9;
    // Half a turn about the joint's own x: its y and z columns reverse.
    for (const r of [0, 1, 2]) {
        data[o + r * 3 + 1] *= -1;
        data[o + r * 3 + 2] *= -1;
    }
    const flipped = {
        ...npz,
        global_rot_mats: { ...npz.global_rot_mats, data },
    };
    const report = checkKimodo(flipped);
    assert.ok(report.flip > 150, `flip ${report.flip}`);
    assert.ok(/twists/.test(report.problems.join(" ")));
    const cleaned = checkKimodo(smoothKimodo(flipped));
    assert.ok(cleaned.flip < 15 && cleaned.ok, `cleaned ${cleaned.flip}`);
});
