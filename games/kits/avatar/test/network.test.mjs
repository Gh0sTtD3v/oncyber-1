import assert from "node:assert/strict";
import test from "node:test";
import {
    createPoseSender,
    PEER_DELAY,
    pushSample,
    readPeer,
    peerTiming,
    samplePose,
} from "../src/peers.ts";

const pose = (x, a = 2, h = -Math.PI / 2) => ({ x, y: 0, z: 0, h, a });
const jitter = [0, 40, 10, 75, 25, 10, 50, 0, 25, 15, 5, 30];

test("one sender per visitor, paced movement, immediate actions, idle refresh and no queued timers", () => {
    let ms = 0;
    const sent = [];
    const send = createPoseSender(
        (p) => sent.push(p),
        () => ms
    );
    for (let f = 0; f < 120; f++) {
        ms = (f * 1000) / 120;
        send(pose(f));
    }
    assert.equal(sent.length, 20);
    send(pose(120, 3));
    send(pose(121, 0));
    for (let i = 0; i < 120; i++) {
        ms += 1000 / 120;
        send(pose(121, 0));
    }
    assert.deepEqual(
        sent.slice(20).map((p) => p.a),
        [3, 0, 0]
    );
});

test("clock rollover, stale receipt, malformed stamps and untimed peers", () => {
    const samples = [];
    for (const [t, x, moveMs] of [
        [0, 0, 65506],
        [0.06, 0.2, 20],
        [0.15, 0.4, 70],
        [0.14, 0.1, 60],
    ]) {
        const peer = readPeer({ id: "peer", ...pose(x), moveMs });
        pushSample(samples, peer.pose, t);
    }
    assert.deepEqual(peerTiming(samples), {
        steps: 2,
        timed: 2,
        maxGapMs: 90,
        jitterMs: 25,
    });
    for (const moveMs of [undefined, Infinity, -1, 65536, 2.5, "0"])
        assert.equal(readPeer({ id: "x", moveMs }).pose.moveMs, undefined);
    pushSample(samples, pose(0.5), 0.15, true);
    assert.equal(samples.at(-1).x, 0.5);
    assert.equal(samples.length, 3);
});

// Model the starter at 20 Hz, sampled by a room and delivered in order.
// The two clocks have different origins and the 16-bit stamp wraps.
function replay(hz, speed, timed, turn, fps = 60) {
    const events = [];
    let at = 0;
    for (let i = 0; i < 20 * hz; i++) {
        const sent = Math.floor((i / hz + 0.001) * 20) / 20;
        at = Math.max(
            at + 0.001,
            i / hz + 0.035 + jitter[i % jitter.length] / 1000
        );
        const x = speed * (turn ? Math.min(sent, 20 - sent) : sent);
        const h = turn && sent > 10.2 ? Math.PI / 2 : -Math.PI / 2;
        const raw = { id: "p", ...pose(x, 2, h) };
        if (timed) raw.moveMs = (65000 + Math.round(sent * 1000)) & 65535;
        // A patch carries a pose only when it changed since the last one.
        if (events.length && events[events.length - 1].sent === sent) continue;
        events.push({ at, sent, pose: readPeer(raw).pose });
    }
    const samples = [];
    let prior = 0,
        index = 0,
        squared = 0,
        frames = 0,
        reverse = 0,
        delay = 0;
    for (let f = 0; f < 19 * fps; f++) {
        const t = f / fps;
        while (events[index]?.at <= t + 1e-6) {
            const e = events[index++];
            pushSample(samples, e.pose, e.at, true);
        }
        const p = samplePose(samples, t - PEER_DELAY, Math.PI);
        if (!p) continue;
        const dx = p.x - prior;
        prior = p.x;
        if (t <= 1) continue;
        assert.ok(samples.length <= 20);
        if (p.a && -Math.sin(p.h) * dx < -0.001) reverse++;
        if (!turn) assert.ok(dx >= -1e-6);
        squared += (dx * fps - speed) ** 2;
        delay += t - p.x / speed;
        frames++;
    }
    return { reverse, rms: Math.sqrt(squared / frames), delay: delay / frames };
}

// Rooms of a few visitors patch at 30 Hz: the buffer shrinks with the
// interval, so the walker is drawn closer to where they really are.
for (const hz of [5, 10, 11, 15, 20, 30])
    test(
        hz + " Hz room handles uneven arrivals with and without stamps",
        () => {
            for (const speed of [3.5, 5.4])
                for (const timed of [true, false]) {
                    const jog = replay(hz, speed, timed, false);
                    assert.ok(
                        jog.rms < (speed === 3.5 ? 0.52 : 0.95),
                        JSON.stringify(jog)
                    );
                    assert.ok(
                        jog.delay < (hz >= 20 ? 0.15 : hz === 15 ? 0.17 : 0.22),
                        JSON.stringify(jog)
                    );
                    for (const fps of [30, 60, 120])
                        assert.equal(
                            replay(hz, speed, timed, true, fps).reverse,
                            0
                        );
                }
        }
    );

test("gaps end at rest, corrections do not restart a stride, and authored poses keep their own yaw", () => {
    const samples = [];
    for (let i = 0; i < 8; i++) pushSample(samples, pose(i * 0.5), i / 10);
    const coast = samplePose(samples, 0.77, Math.PI);
    assert.ok(coast.x > 3.5 && coast.x <= 3.95);
    assert.equal(samplePose(samples, 0.9).a, 0);
    assert.equal(samplePose(samples, 1.4).x, 3.5);
    pushSample(samples, pose(3.6, 0), 0.92);
    assert.equal(samplePose(samples, 0.84).a, 0);
    for (const a of [0, 3, 4, 5, 6, 8, 23, 26]) {
        const history = [];
        pushSample(history, pose(0, a, 1), 0);
        pushSample(history, pose(0.5, a, 1), 0.1);
        assert.deepEqual(samplePose(history, 0.2, Math.PI), {
            ...pose(0.5, a, 1),
            speed: 0,
        });
    }
    const strafe = [0, 0.1].map((t) => ({ ...pose(t, 2, 1), t, strafe: true }));
    assert.equal(samplePose(strafe, 0.05, Math.PI).h, 1);
    pushSample(samples, pose(-100, 23), 1);
    assert.equal(samples.length, 1);
});
