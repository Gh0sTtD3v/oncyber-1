import assert from "node:assert/strict";
import test from "node:test";
import {
    MORPHS,
    REST,
    axisAngle,
    createFaceState,
    faceMorphs,
    gazeOf,
    headTurn,
    idleMotion,
    quatOfMatrix,
    readInto,
    stepFace,
    withRest,
} from "../src/face.js";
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
    assert.ok(round.MTH_O > 0.9);
    assert.ok(round.MTH_A < 0.4);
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
