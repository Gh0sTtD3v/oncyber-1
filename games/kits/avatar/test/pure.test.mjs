import assert from "node:assert/strict";
import { test } from "node:test";
import {
    EMOTE_ORDER,
    clipRate,
    clipWeights,
    createMotionPlayer,
    poseCode,
    readPoseCode,
} from "../src/motion.ts";
import {
    ARRIVAL_RISE_SECONDS,
    arrivalFraming,
    createArrival,
    crouchPose,
    faces,
    headingToward,
    readArrivalView,
} from "../src/arrival.ts";
import { PEER_DELAY, pushSample, readPeer, samplePose } from "../src/peers.ts";
import {
    changeProblems,
    arrivalProblems,
    enteredProblems,
    motionProblems,
    othersProblems,
    readAvatarRule,
    NO_AVATARS,
} from "../src/facts.js";
import {
    answerInspect,
    pageAvatarService,
    INSPECT_REQUEST,
    INSPECT_RESULT,
} from "../src/page.ts";

test("pose codes fit the room's 0..31 and round-trip", () => {
    assert.equal(poseCode({}), 0);
    assert.equal(poseCode({ speed: 1.5 }), 1);
    assert.equal(poseCode({ speed: 5 }), 2);
    assert.equal(poseCode({ air: true, speed: 5 }), 3);
    assert.equal(poseCode({ wave: true }), 4);
    for (const emote of EMOTE_ORDER) {
        const code = poseCode({ emote });
        assert.ok(code >= 8 && code <= 31);
        assert.equal(readPoseCode(code).emote, emote);
    }
    assert.deepEqual(readPoseCode(99), { speed: 0 });
    assert.deepEqual(readPoseCode("1"), { speed: 0 });
    assert.ok(readPoseCode(2).speed >= 2.8);
    assert.equal(poseCode(readPoseCode(1)), 1);
});

test("clip weights always sum to one", () => {
    for (const motion of [
        {},
        { speed: 0.9 },
        { speed: 2 },
        { speed: 3.5 },
        { speed: 9 },
        { air: true },
        { wave: true },
        { emote: "HIPHOP" },
    ]) {
        const sum = Object.values(clipWeights(motion)).reduce(
            (a, b) => a + b,
            0
        );
        assert.ok(Math.abs(sum - 1) < 1e-9, JSON.stringify(motion));
    }
    // An emote the game didn't ship falls back to standing.
    assert.deepEqual(clipWeights({ emote: "HIPHOP" }, false), { IDLE: 1 });
    assert.ok(clipRate("WALK", 3) > clipRate("WALK", 1.5));
    assert.equal(clipRate("IDLE", 9), 1);
});

const VIEW = {
    cameraOffset: { x: 0, y: 2, z: -4 },
    cameraTargetOffset: { x: 0, y: 1.2, z: 0 },
    avatarRotation: 0,
    avatarHeight: 1.8,
    fov: 55,
};

test("arrival: crouched until entered, then standing after the rise", () => {
    const arrival = createArrival();
    assert.equal(arrival.phase, "none");
    arrival.enter();
    assert.equal(arrival.phase, "none");
    arrival.stage(readArrivalView(VIEW));
    assert.equal(arrival.phase, "crouched");
    assert.equal(arrival.crouch, 1);
    assert.equal(arrival.handsEmpty, true);
    arrival.update(5);
    assert.equal(arrival.crouch, 1, "stays down until the page says entered");
    arrival.enter();
    assert.equal(arrival.phase, "rising");
    arrival.update(ARRIVAL_RISE_SECONDS / 2);
    assert.ok(arrival.crouch > 0.4 && arrival.crouch < 0.6);
    arrival.update(ARRIVAL_RISE_SECONDS);
    assert.equal(arrival.phase, "standing");
    assert.equal(arrival.crouch, 0);
    arrival.fillHands();
    assert.equal(arrival.handsEmpty, false);
});

test("arrival: no lobby view, or already entered", () => {
    const direct = createArrival();
    direct.stage(null);
    assert.equal(direct.phase, "standing");
    assert.equal(direct.handsEmpty, true);
    const late = createArrival();
    late.stage(readArrivalView(VIEW), { entered: true });
    assert.equal(late.phase, "rising");
});

test("arrival view: malformed input is refused, the framing faces the camera", () => {
    assert.equal(readArrivalView(null), null);
    assert.equal(readArrivalView({ ...VIEW, fov: 500 }), null);
    assert.equal(
        readArrivalView({ ...VIEW, cameraOffset: { x: NaN, y: 0, z: 0 } }),
        null
    );
    assert.equal(
        readArrivalView({ ...VIEW, avatarHeight: 0 }).avatarHeight,
        1.8
    );
    const framing = arrivalFraming(readArrivalView(VIEW), 1.8);
    // The lobby camera at -z of an avatar with rotation 0 lands on +z: in front.
    assert.ok(
        Math.abs(framing.offset[0]) < 1e-9 &&
            Math.abs(framing.offset[2] - 4) < 1e-9
    );
    assert.equal(framing.fov, 55);
    assert.ok(
        faces({ x: 0, z: 0 }, 0, { x: framing.offset[0], z: framing.offset[2] })
    );
    assert.equal(arrivalFraming(readArrivalView(VIEW), 0.9).offset[1], 1);
    // A camera inside the avatar falls back to a usable view.
    const inside = arrivalFraming(
        readArrivalView({ ...VIEW, cameraOffset: { x: 0, y: 0.1, z: 0.1 } }),
        1.8
    );
    assert.deepEqual(inside.offset, [0, 2.3, 4.8]);
    assert.deepEqual(arrivalFraming(null, 1.8).look, [0, 1.25, 0]);
});

test("heading helpers", () => {
    assert.ok(
        Math.abs(headingToward({ x: 0, z: 0 }, { x: 1, z: 0 }) - Math.PI / 2) <
            1e-9
    );
    assert.ok(faces({ x: 0, z: 0 }, Math.PI / 2, { x: 5, z: 0 }));
    assert.ok(!faces({ x: 0, z: 0 }, -Math.PI / 2, { x: 5, z: 0 }));
});

test("crouch keeps the feet planted under the hips", () => {
    const upper = 0.42,
        lower = 0.4;
    for (const amount of [0.25, 0.6, 1]) {
        const pose = crouchPose(amount, upper, lower);
        // Forward kinematics in the y/z plane: thigh then shin, rotated about x.
        const thigh = pose.upperLeg,
            shin = pose.upperLeg + pose.lowerLeg;
        const y = -upper * Math.cos(thigh) - lower * Math.cos(shin);
        const z = -upper * Math.sin(thigh) - lower * Math.sin(shin);
        assert.ok(Math.abs(z) < 1e-6, `foot stays under the hip at ${amount}`);
        assert.ok(
            Math.abs(-y + pose.drop - (upper + lower)) < 1e-6,
            `foot stays on the floor at ${amount}`
        );
        assert.ok(
            Math.abs(pose.upperLeg + pose.lowerLeg + pose.foot) < 1e-9,
            "foot stays flat"
        );
        assert.ok(pose.upperLeg < 0, "knees go forward");
    }
    assert.deepEqual(
        Object.values(crouchPose(0, upper, lower)).map(Math.abs),
        [0, 0, 0, 0, 0, 0, 0, 0, 0]
    );
});

test("peers: sanitized, and interpolated between samples", () => {
    assert.equal(readPeer({ name: "x" }), null);
    const peer = readPeer({
        id: "a",
        name: "  Ada ",
        vrm: "/a.vrm",
        x: 1,
        y: "no",
        z: 3,
        h: 0.5,
        a: 99,
        talking: true,
    });
    assert.deepEqual(peer, {
        id: "a",
        name: "Ada",
        vrm: "/a.vrm",
        talking: true,
        fresh: false,
        pose: { x: 1, y: 0, z: 3, h: 0.5, a: 31 },
    });
    assert.equal(readPeer({ id: "b", avatarUrl: "/b.vrm" }).vrm, "/b.vrm");
    const samples = [];
    pushSample(samples, { x: 0, y: 0, z: 0, h: 3, a: 0 }, 1);
    pushSample(samples, { x: 0, y: 0, z: 0, h: 3, a: 0 }, 1.1);
    assert.equal(samples.length, 1, "an unchanged pose adds nothing");
    pushSample(samples, { x: 2, y: 0, z: 0, h: -3, a: 1 }, 2);
    assert.equal(samplePose([], 1), null);
    assert.equal(samplePose(samples, 0.5).x, 0);
    const mid = samplePose(samples, 1.5);
    assert.ok(Math.abs(mid.x - 1) < 1e-9 && Math.abs(mid.speed - 2) < 1e-9);
    assert.ok(Math.abs(mid.h) > 3, "turns the short way through pi");
    assert.equal(samplePose(samples, 9).x, 2);
});

test("game.json rule: avatars and the arrival pose unless the game says why not", () => {
    assert.deepEqual(readAvatarRule({}), {
        others: "avatar",
        why: "",
        arrival: "pose",
        arrivalWhy: "",
        change: false,
        motion: "lobby",
        motionWhy: "",
        problems: [],
    });
    // A game that lets the visitor change avatar says so.
    assert.equal(readAvatarRule({ avatars: { change: true } }).change, true);
    assert.match(
        readAvatarRule({ avatars: { change: "yes" } }).problems[0],
        /avatars\.change/
    );
    assert.deepEqual(
        readAvatarRule({ avatars: { others: "avatar", arrival: "pose" } })
            .problems,
        []
    );
    assert.match(
        readAvatarRule({ avatars: { others: "sprites" } }).problems[0],
        /avatars\.others/
    );
    assert.match(readAvatarRule({ avatars: [] }).problems[0], /object/);
    assert.match(
        readAvatarRule({ avatars: { others: "other" } }).problems[0],
        /avatars\.why/
    );
    assert.match(
        readAvatarRule({ avatars: { others: "other", why: "because" } })
            .problems[0],
        /avatars\.why/
    );
    assert.match(
        readAvatarRule({ avatars: { arrival: "none" } }).problems[0],
        /arrivalWhy/
    );
    const rule = readAvatarRule({
        avatars: {
            others: "other",
            why: "Everyone is a chess piece; the board is the game.",
            arrival: "none",
            arrivalWhy: "The board is seen from above, with no body.",
        },
    });
    assert.deepEqual(rule.problems, []);
    assert.equal(rule.others, "other");
    assert.equal(rule.arrival, "none");
});

test("an Oncyber avatar moves with the lobby's clips, from the page", () => {
    assert.deepEqual(
        motionProblems({ avatarSelf: "vrm", avatarMotion: "page" }),
        []
    );
    assert.match(
        motionProblems({ avatarSelf: "vrm", avatarMotion: "game" })[0],
        /moves with the game's own clips, not the lobby's.*services\.motion/
    );
    // A build from before the page handed clips over reports nothing.
    assert.match(
        motionProblems({ avatarSelf: "vrm" })[0],
        /no clips the page handed over/
    );
    // A visitor who is not drawn as their avatar is not this rule's.
    assert.deepEqual(motionProblems(NO_AVATARS), []);
    assert.deepEqual(
        motionProblems({ avatarSelf: "stand-in", avatarMotion: "game" }),
        []
    );
    assert.deepEqual(motionProblems(null), [
        "the game reported no avatar facts",
    ]);
    // The rule, and the way out of it.
    assert.equal(readAvatarRule({}).motion, "lobby");
    const own = readAvatarRule({
        avatars: {
            motion: "own",
            motionWhy: "Everyone is a paper cut-out that hops, never walks.",
        },
    });
    assert.deepEqual(own.problems, []);
    assert.equal(own.motion, "own");
    assert.match(
        readAvatarRule({ avatars: { motion: "own" } }).problems[0],
        /avatars\.motionWhy/
    );
    assert.match(
        readAvatarRule({ avatars: { motion: "mine" } }).problems[0],
        /"lobby" or "own"/
    );
});

test("a changed avatar: the game wears it in place", () => {
    const before = { avatarSelf: "vrm", avatarSelfChanges: 0 };
    assert.deepEqual(
        changeProblems(before, { avatarSelf: "vrm", avatarSelfChanges: 1 }),
        []
    );
    assert.match(
        changeProblems(before, before)[0],
        /did not change after the page's `avatar` message/
    );
    assert.match(
        changeProblems(before, {
            avatarSelf: "stand-in",
            avatarSelfChanges: 1,
        })[0],
        /is stand-in, not their avatar/
    );
    assert.deepEqual(changeProblems(before, null), [
        "the game reported no avatar facts",
    ]);
});

test("check assertions on the facts", () => {
    assert.deepEqual(arrivalProblems(null), [
        "the game reported no avatar facts",
    ]);
    assert.equal(arrivalProblems(NO_AVATARS).length, 5);
    const arrived = {
        ...NO_AVATARS,
        avatarSelf: "vrm",
        avatarSelfInFrame: true,
        avatarArrival: "crouched",
        avatarFacingCamera: true,
        avatarHandsEmpty: true,
    };
    assert.deepEqual(arrivalProblems(arrived), []);
    assert.equal(enteredProblems(arrived).length, 1);
    assert.deepEqual(
        enteredProblems({ ...arrived, avatarArrival: "standing" }),
        []
    );
    assert.equal(othersProblems(arrived, 1, 1).length, 2);
    assert.deepEqual(
        othersProblems(
            {
                ...arrived,
                avatarOthers: 1,
                avatarOthersDrawn: 1,
                avatarOthersVrm: 1,
            },
            1,
            1
        ),
        []
    );
    assert.match(
        othersProblems(
            { ...arrived, avatarOthersDrawn: 1, avatarOthersVrm: 0 },
            1,
            1
        )[0],
        /Oncyber avatar/
    );
    assert.deepEqual(othersProblems(null, 1, 1), [
        "the game reported no avatar facts",
    ]);
});

test("page avatar service: only vouched refs, size capped, a copy per caller", async () => {
    let fetches = 0;
    const service = pageAvatarService({
        maxBytes: 8,
        fetch: async (ref) => {
            fetches++;
            return {
                ok: !ref.includes("missing"),
                status: 404,
                arrayBuffer: async () =>
                    new ArrayBuffer(ref.includes("big") ? 9 : 4),
            };
        },
    });
    await assert.rejects(service.avatar("/a.vrm"), /AVATAR_NOT_VOUCHED/);
    service.vouch("/a.vrm");
    service.vouch("/big.vrm");
    service.vouch("/missing.vrm");
    service.vouch(42);
    const [one, two] = await Promise.all([
        service.avatar("/a.vrm"),
        service.avatar("/a.vrm"),
    ]);
    assert.equal(fetches, 1);
    assert.notEqual(one, two);
    assert.equal(one.byteLength, 4);
    await assert.rejects(service.avatar("/big.vrm"), /AVATAR_TOO_LARGE/);
    await assert.rejects(service.avatar("/missing.vrm"), /AVATAR_HTTP_404/);
});

test("answerInspect: only with ?check, only to the parent", () => {
    const sent = [];
    const parent = { postMessage: (message) => sent.push(message) };
    const listeners = [];
    const page = (search) => ({
        location: { search },
        parent,
        addEventListener: (_, f) => listeners.push(f),
        removeEventListener() {},
    });
    answerInspect(() => ({ a: 1 }), page(""));
    assert.equal(listeners.length, 0);
    answerInspect(() => ({ a: 1, skip: undefined }), page("?check&party=2"));
    listeners[0]({ source: {}, data: { type: INSPECT_REQUEST } });
    assert.equal(sent.length, 0);
    listeners[0]({ source: parent, data: { type: INSPECT_REQUEST, nonce: 7 } });
    assert.deepEqual(sent, [
        { type: INSPECT_RESULT, nonce: 7, inspect: { a: 1 } },
    ]);
});

test("idle fades use the lobby timings and a fast double-jump landing rolls", () => {
    const play = createMotionPlayer(0);
    const duration = (name) => (name === "IDLE_RELAXED" ? 0 : 1);
    play({}, 3.99, duration, "IDLE_CC0");
    play({}, 0.01, duration, "IDLE_CC0");
    const fade = play({}, 0.415, duration, "IDLE_CC0");
    assert.ok(Math.abs(fade.weights.IDLE - 0.5) < 1e-6);
    assert.ok(Math.abs(fade.weights.IDLE_CC0 - 0.5) < 1e-6);
    play({ speed: 1.6 }, 0.2, duration, "IDLE");
    const stop = play({}, 0.11, duration, "WALK");
    assert.deepEqual(stop.weights, { WALK: 0.5, IDLE_CC0: 0.5 });
    play(
        { air: true, jumps: 2, vy: -7.5, speed: 4.5 },
        0.01,
        duration,
        "DOUBLE_JUMP"
    );
    const landed = play({ speed: 4.5 }, 0.01, duration, "FALL");
    assert.equal(landed.restart, "DROP_SPRINTING_ROLL");
});

test("social-room strides stay continuous at 5 Hz and settle on the last packet", () => {
    const samples = [];
    const pose = (x, a = 2) => ({ x, y: 0, z: 0, h: 0, a });
    let x = 0;
    for (let i = 0; i < 120; i++) {
        const now = i / 60;
        if (i % 12 === 0) pushSample(samples, pose(3 * now), now, true);
        const next = samplePose(samples, now - PEER_DELAY).x;
        if (i > 24)
            assert.ok(Math.abs(next - x - 0.05) < 0.004, String(next - x));
        x = next;
    }
    const predicted = samplePose(samples, 2.05);
    assert.ok(predicted.x < 5.77);
    assert.equal(samplePose(samples, 3).x, 5.4);
    pushSample(samples, pose(5.6, 0), 2);
    assert.equal(samplePose(samples, 2.05).x, 5.6);
    pushSample(samples, pose(6, 1), 9);
    assert.equal(samplePose(samples, 9 - PEER_DELAY).x, 5.6);
    pushSample(samples, pose(-256, 23), 9.1);
    assert.equal(samplePose(samples, 9).x, -256);
});
test("uneven arrivals do not rewind strides or extrapolate seats and jumps", () => {
    const samples = [];
    for (const [t, x] of [
        [0, 0],
        [0.2, 0.5],
        [0.43, 1],
        [0.6, 1.5],
        [0.8, 2],
    ]) {
        const before = samplePose(samples, t - PEER_DELAY);
        pushSample(samples, { x, y: 1, z: 0, h: 0, a: 1 }, t);
        if (before)
            assert.equal(samplePose(samples, t - PEER_DELAY).x, before.x);
    }
    for (const a of [0, 3, 4, 5, 6, 8, 23, 26]) {
        const poses = [0, 0.1].map((t) => ({ t, x: t, y: t, z: t, h: t, a }));
        assert.equal(samplePose(poses, 0.16).x, 0.1);
    }
});
