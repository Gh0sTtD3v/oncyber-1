import assert from "node:assert/strict";
import test from "node:test";
import {
    MORPHS,
    REST,
    axisAngle,
    conjugate,
    createFaceState,
    faceMorphs,
    OPENING,
    gazeOf,
    headTurn,
    idleMotion,
    lipDrive,
    pivotOf,
    placeOf,
    quatOfMatrix,
    readInto,
    stepFace,
    torsoTurn,
    withRest,
} from "../src/face.js";
import { MOUTH, applyLips, buildLipShapes } from "../src/lips.js";
import { DEMO_MOODS, demoFace, matrixOf, moodAt } from "../src/demo.js";

const near = (a, b, within = 1e-6) =>
    assert.ok(Math.abs(a - b) < within, `${a} is not ${b}`);
const sameTurn = (a, b) => {
    const dot = Math.abs(a.reduce((sum, v, i) => sum + v * b[i], 0));
    near(dot, 1, 1e-4);
};

test("a resting face moves nothing", () => {
    const morphs = faceMorphs({});
    for (const name of MORPHS) assert.equal(morphs[name], 0, name);
});

test("in a mirror, the visitor's left eye shuts the figure's right", () => {
    const shut = { eyeBlinkLeft: 0.9 };
    assert.equal(faceMorphs(shut).EYE_Close_R, 1);
    assert.equal(faceMorphs(shut).EYE_Close_L, 0);
    assert.equal(faceMorphs(shut, { mirror: false }).EYE_Close_L, 1);
});

test("an open jaw opens the mouth; a round one makes an O", () => {
    assert.ok(faceMorphs({ jawOpen: 0.5 }).MTH_A > 0.9);
    const round = faceMorphs({ jawOpen: 0.5, mouthFunnel: 0.55 });
    assert.ok(round.MTH_O > 0.75);
    assert.ok(round.MTH_A < round.MTH_O / 2);
});

test("a mouth opened all the ways at once opens one full opening", () => {
    const morphs = faceMorphs({
        jawOpen: 1,
        mouthSmileLeft: 0.8,
        mouthSmileRight: 0.8,
        eyeWideLeft: 0.6,
        eyeWideRight: 0.6,
        mouthStretchLeft: 0.4,
        mouthStretchRight: 0.4,
    });
    const total = OPENING.reduce((sum, name) => sum + morphs[name], 0);
    assert.ok(total <= 1.0001, `opened ${total}`);
    assert.ok(total > 0.95, "still opens all the way");
});

test("a smile with squinting eyes is the happy eye, not a blink", () => {
    const morphs = faceMorphs({
        mouthSmileLeft: 0.7,
        mouthSmileRight: 0.7,
        eyeSquintLeft: 0.8,
        eyeSquintRight: 0.8,
        eyeBlinkLeft: 0.4,
        eyeBlinkRight: 0.4,
    });
    assert.ok(morphs.EYE_Joy_L > 0.9 && morphs.MTH_Fun > 0.9);
    assert.ok(morphs.EYE_Close_L < 0.1);
});

test("calibrating takes a resting frown off the brows", () => {
    const frowning = { browDownLeft: 0.3, browDownRight: 0.3 };
    assert.ok(faceMorphs(frowning).BRW_Angry > 0.4);
    assert.equal(faceMorphs(frowning, { baseline: frowning }).BRW_Angry, 0);
});

test("eyes looking to the visitor's left look to the figure's right", () => {
    const left = { eyeLookOutLeft: 1, eyeLookInRight: 1 };
    assert.ok(gazeOf(left).yaw < 0);
    assert.ok(gazeOf(left, { mirror: false }).yaw > 0);
    assert.ok(gazeOf({ eyeLookUpLeft: 1, eyeLookUpRight: 1 }).pitch > 0);
});

test("a head turn survives the trip through a matrix", () => {
    const turn = axisAngle([0, 1, 0], 0.4);
    sameTurn(quatOfMatrix(matrixOf(turn)), turn);
    // A mirror turns it the other way.
    sameTurn(headTurn(matrixOf(turn)), axisAngle([0, 1, 0], -0.4));
    sameTurn(headTurn(matrixOf(turn), { mirror: false }), turn);
});

test("the face follows its readings, and rests when the face is lost", () => {
    const face = createFaceState();
    readInto(face, {
        shapes: { jawOpen: 0.5 },
        matrix: matrixOf([0, 0, 0, 1]),
    });
    for (let i = 0; i < 30; i++) stepFace(face, 1 / 60);
    assert.ok(face.morphs.MTH_A > 0.9);
    for (let i = 0; i < 120; i++) stepFace(face, 1 / 60);
    assert.ok(face.morphs.MTH_A < 0.05);
});

test("the demo plays every mood, each moving the face", () => {
    const total = DEMO_MOODS.reduce((sum, mood) => sum + mood.seconds, 0);
    assert.equal(moodAt(total + 0.1).id, DEMO_MOODS[0].id);
    for (const { id } of DEMO_MOODS) {
        const reading = demoFace(1.3, id);
        assert.equal(reading.mood, id);
        const morphs = faceMorphs(reading.shapes);
        const moved =
            Object.values(morphs).some((v) => v > 0.2) ||
            Object.values(lipDrive(reading.shapes)).some(
                (v) => Math.abs(v) > 0.2
            ) ||
            Math.abs(headTurn(reading.matrix)[1]) > 0.05 ||
            Math.abs(gazeOf(reading.shapes).yaw) > 0.1;
        assert.ok(moved, `${id} moves nothing`);
    }
});

test("a still face rests soft; a blink still shuts the eyes", () => {
    const still = withRest(faceMorphs({}));
    assert.equal(still.EYE_Spread, REST.EYE_Spread);
    assert.equal(still.BRW_Fun, REST.BRW_Fun);
    const shut = withRest(faceMorphs({ eyeBlinkLeft: 1, eyeBlinkRight: 1 }));
    assert.equal(shut.EYE_Close_L, 1);
    assert.equal(shut.EYE_Spread, 0);
    const frown = withRest(faceMorphs({ browDownLeft: 1, browDownRight: 1 }));
    assert.ok(frown.BRW_Angry > 0.9 && frown.BRW_Fun < 0.1);
});

test("the idle body breathes and sways, a little", () => {
    const angle = (q) => 2 * Math.acos(Math.min(1, Math.abs(q[3])));
    let most = 0;
    for (let t = 0; t < 12; t += 0.25) {
        const { chest, neck } = idleMotion(t);
        most = Math.max(most, angle(chest), angle(neck));
    }
    assert.ok(most > 0.005 && most < 0.03, `${most}`);
});

test("closed lips close the mouth, whatever the jaw and funnel read", () => {
    // After speaking: the jaw still reads a little, behind closed lips,
    // and the funnel has not settled.
    const closed = faceMorphs({
        jawOpen: 0.14,
        mouthClose: 0.12,
        mouthFunnel: 0.2,
        mouthStretchLeft: 0.2,
        mouthStretchRight: 0.2,
    });
    for (const name of ["MTH_A", "MTH_O", "MTH_E", "MTH_I", "MTH_Joy"])
        assert.equal(closed[name], 0, name);
});

test("small openings of speech show", () => {
    assert.ok(faceMorphs({ jawOpen: 0.15 }).MTH_A > 0.2);
});

test("each side of the lips follows its own side of the visitor's", () => {
    // The visitor's left corner smiles; in a mirror, the figure's right.
    const drive = lipDrive({ mouthSmileLeft: 0.6, mouthUpperUpLeft: 0.5 });
    assert.ok(drive.smileR > 0.3 && drive.smileL < 0);
    assert.ok(drive.upperUpR > 0.7 && drive.upperUpL === 0);
    const plain = lipDrive({ mouthSmileLeft: 0.6 }, { mirror: false });
    assert.ok(plain.smileL > 0.3);
    // The mouth slid to the visitor's left goes to the figure's right.
    assert.ok(lipDrive({ mouthLeft: 0.3 }).shift > 0.9);
    // Pressed lips only while the mouth is shut.
    const pressed = { mouthPressLeft: 0.5, mouthPressRight: 0.5 };
    assert.ok(lipDrive(pressed).press > 0.9);
    assert.equal(lipDrive({ ...pressed, jawOpen: 0.6 }).press, 0);
});

test("moving back in the chair moves the figure back", () => {
    const at = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
    const [x, , z] = placeOf(at(10, 0, -60), pivotOf(at(0, 0, -45)));
    assert.ok(Math.abs(z + 0.15) < 1e-9);
    assert.ok(Math.abs(x + 0.1) < 1e-9);
});

test("the lip rig adds its shapes to the mouth's resting place", () => {
    // One vertex on the upper lip, one far from the mouth.
    const rest = Float32Array.from([
        MOUTH.x,
        MOUTH.y + 0.002,
        MOUTH.z,
        0.2,
        1.0,
        -0.09,
    ]);
    const open = Float32Array.from([0, MOUTH.upperOpen, 0, 0, 0, 0]);
    const shapes = buildLipShapes(rest, (name) =>
        name === "MTH_A" ? open : null
    );
    assert.deepEqual([...shapes.verts], [0]);
    const positions = Float32Array.from(rest);
    applyLips(positions, rest, shapes, { upperUpL: 1, upperUpR: 1 });
    assert.ok(positions[1] > rest[1] + 0.003);
    assert.equal(positions[3], rest[3]);
});

test("nodding and turning do not move the figure about", () => {
    const rest = pivotOf(matrixOf([0, 0, 0, 1]));
    for (const turn of [
        axisAngle([1, 0, 0], 0.35),
        axisAngle([0, 1, 0], 0.5),
        axisAngle([0, 0, 1], 0.3),
    ]) {
        // The same neck, the head turned on it.
        const m = matrixOf(turn);
        const neck = pivotOf(m);
        const shift = [0, 1, 2].map((i) => rest[i] - neck[i]);
        m[12] += shift[0];
        m[13] += shift[1];
        m[14] += shift[2];
        const place = placeOf(m, rest);
        assert.ok(Math.hypot(...place) < 1e-9, `${place}`);
    }
});

test("the chest turns and tips as the shoulders do", () => {
    // Facing the camera: the right shoulder at the picture's left.
    const square = { left: [0.18, 0.45, 0], right: [-0.18, 0.45, 0] };
    sameTurn(torsoTurn(square), [0, 0, 0, 1]);
    // Turned to their left: the right shoulder nearer the camera.
    const turned = { left: [0.15, 0.45, -0.1], right: [-0.15, 0.45, 0.1] };
    assert.ok(torsoTurn(turned, { mirror: false })[1] > 0.2);
    assert.ok(torsoTurn(turned)[1] < -0.2);
    // Their right shoulder higher: the figure's right (-x) rises.
    const tipped = { left: [0.18, 0.4, 0], right: [-0.18, 0.5, 0] };
    assert.ok(torsoTurn(tipped, { mirror: false })[2] < -0.1);
    // Calibrated where they sit, that is square.
    const rest = conjugate(torsoTurn(turned, { mirror: false }));
    sameTurn(torsoTurn(turned, { rest }), [0, 0, 0, 1]);
});

test("the figure's lips follow the visitor's outline", async () => {
    const { buildLipTrack, lipCurves, trackLips, LIP_GRID } = await import(
        "../src/lips.js"
    );
    // A resting outline: corners 0.3 eye-widths either side, all at y -1.
    const rest = new Float32Array(120);
    const runs = [11, 9, 11, 9];
    let k = 0;
    for (const [r, count] of runs.entries())
        for (let i = 0; i < count; i++, k++) {
            const t = count === 11 ? i / 10 : (i + 1) / 10;
            rest[k * 3] = -0.3 + 0.6 * t;
            rest[k * 3 + 1] = -1 + (r === 0 ? 0.05 : r === 1 ? -0.05 : 0);
        }
    assert.ok(lipCurves(rest, rest).every((v) => v === 0));
    // The lower lip (its inner edge) dropped by 0.1 eye-widths.
    const open = Float32Array.from(rest);
    for (let k = 31; k < 40; k++) open[k * 3 + 1] -= 0.1;
    const curves = lipCurves(open, rest, { gain: 1 });
    const middle = Math.floor(LIP_GRID / 2);
    const drop = curves[(3 * LIP_GRID + middle) * 3 + 1];
    // Scaled from their half-mouth (0.3) to the figure's.
    assert.ok(Math.abs(drop - (-0.1 * MOUTH.half) / 0.3) < 1e-6, `${drop}`);
    assert.equal(curves[(2 * LIP_GRID + middle) * 3 + 1], 0);
    // On a mesh: a vertex on the lower lip's opening drops with it, one
    // on the upper lip stays, one deep in the mouth is left to the morphs.
    const mesh = Float32Array.from([
        MOUTH.x,
        MOUTH.y - 0.001,
        MOUTH.z,
        MOUTH.x,
        MOUTH.y + 0.001,
        MOUTH.z,
        MOUTH.x,
        MOUTH.y - 0.002,
        MOUTH.z + 0.03,
    ]);
    const a = Float32Array.from([0, -0.01, 0, 0, 0.005, 0, 0, -0.01, 0]);
    const verts = Uint32Array.from([0, 1, 2]);
    const track = buildLipTrack(mesh, a, verts);
    const positions = Float32Array.from(mesh);
    trackLips(positions, mesh, { verts }, track, curves, new Float32Array(9));
    assert.ok(positions[1] < mesh[1] - 0.005);
    assert.equal(positions[4], mesh[4]);
    assert.equal(positions[7], mesh[7]);
});

test("the lips' rest keeps to a neutral mouth, not to an expression", async () => {
    const { createFaceState, readInto, TUNING } = await import(
        "../src/face.js"
    );
    const state = createFaceState();
    const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -50, 1];
    const lips = (y) =>
        Array.from({ length: 120 }, (_, i) => (i % 3 === 1 ? y : 0));
    for (let i = 0; i < TUNING.lipRestFrames; i++)
        readInto(state, { shapes: {}, matrix, lips: lips(-1) });
    assert.equal(state.lipRest[1], -1);
    // A smile moves the lips: the rest stays.
    for (let i = 0; i < 300; i++)
        readInto(state, {
            shapes: { mouthSmileLeft: 0.6, mouthSmileRight: 0.6 },
            matrix,
            lips: lips(-0.9),
        });
    assert.equal(state.lipRest[1], -1);
    // A neutral mouth that reads a little higher: the rest goes there.
    for (let i = 0; i < 600; i++)
        readInto(state, { shapes: {}, matrix, lips: lips(-0.97) });
    assert.ok(Math.abs(state.lipRest[1] + 0.97) < 0.001, `${state.lipRest[1]}`);
});

test("a wink shuts one eye, though the tracker half shuts the other", () => {
    // MediaPipe's Left is the visitor's; mirrored, it is the figure's R.
    const wink = faceMorphs({
        eyeBlinkLeft: 0.75,
        eyeBlinkRight: 0.4,
        eyeSquintRight: 0.5,
    });
    assert.ok(wink.EYE_Close_R > 0.9, `${wink.EYE_Close_R}`);
    assert.ok(wink.EYE_Close_L < 0.15, `${wink.EYE_Close_L}`);
    const both = faceMorphs({ eyeBlinkLeft: 0.85, eyeBlinkRight: 0.8 });
    assert.ok(both.EYE_Close_L > 0.9 && both.EYE_Close_R > 0.9);
});
