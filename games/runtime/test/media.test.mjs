import assert from "node:assert/strict";
import test from "node:test";
import {
    connectMedia,
    readCameraAsk,
    readFace,
    readMediaStates,
} from "../src/media.ts";

const PREFIX = "oncyber:game:";

/** A frame's window inside a page at https://oncyber.io. */
function framed() {
    const listeners = new Set();
    const sent = [];
    const page = {
        postMessage: (message, origin) => sent.push({ message, origin }),
    };
    const scope = {
        parent: page,
        location: new URL("https://oncyber.io/game-builds/face-lab/index.html"),
        addEventListener: (type, fn) => listeners.add(fn),
        removeEventListener: (type, fn) => listeners.delete(fn),
    };
    const fromPage = (data) =>
        listeners.forEach((fn) =>
            fn({ source: page, origin: "https://oncyber.io", data })
        );
    return { scope, sent, fromPage };
}

test("an ask goes to the page with the page's limits", () => {
    const { scope, sent } = framed();
    const media = connectMedia(scope);
    media.ask({ face: { fps: 500 }, camera: { width: 9999 } });
    assert.deepEqual(sent[0].message, {
        type: `${PREFIX}media-ask`,
        camera: { width: 1280, fps: 30 },
        microphone: false,
        face: { fps: 60, body: false, lips: false },
    });
    assert.equal(sent[0].origin, "https://oncyber.io");
    media.ask({ face: { body: true } });
    assert.deepEqual(sent[1].message.face, {
        fps: 30,
        body: true,
        lips: false,
    });
});

test("face readings and states reach the game; others' messages do not", () => {
    const { scope, fromPage } = framed();
    const media = connectMedia(scope);
    const faces = [];
    const states = [];
    media.onFace((face) => faces.push(face));
    media.onState((state) => states.push(state.face));
    const matrix = Array.from({ length: 16 }, (_, i) => (i % 5 ? 0 : 1));
    fromPage({ type: `${PREFIX}media`, state: { face: "on" } });
    fromPage({
        type: `${PREFIX}face`,
        face: { shapes: { jawOpen: 2, x: "no" }, matrix },
        at: 5,
    });
    fromPage({ type: `${PREFIX}face`, face: null, at: 6 });
    assert.deepEqual(states, ["off", "on"]);
    assert.deepEqual(faces, [{ shapes: { jawOpen: 1 }, matrix }, null]);
});

test("standalone, there is no camera to ask for", () => {
    const scope = {
        location: new URL("http://127.0.0.1:14760/"),
        addEventListener() {},
        removeEventListener() {},
    };
    scope.parent = scope;
    const media = connectMedia(scope);
    media.ask({ face: true });
    assert.equal(media.state.face, "unavailable");
});

test("readers keep to the shapes they promise", () => {
    assert.equal(readFace({ shapes: {}, matrix: [1, 2] }), null);
    const matrix = Array.from({ length: 16 }, (_, i) => (i % 5 ? 0 : 1));
    const shoulders = { left: [0.2, 0.4, 0], right: [-0.2, 0.4, 0.1] };
    assert.deepEqual(readFace({ shapes: {}, matrix, body: { shoulders } }), {
        shapes: {},
        matrix,
        body: { shoulders },
    });
    assert.deepEqual(
        readFace({ shapes: {}, matrix, body: { shoulders: { left: [1] } } }),
        { shapes: {}, matrix }
    );
    const lips = Array.from({ length: 120 }, (_, i) => i / 100);
    assert.deepEqual(readFace({ shapes: {}, matrix, lips }).lips, lips);
    assert.equal(
        readFace({ shapes: {}, matrix, lips: [1, 2] }).lips,
        undefined
    );
    assert.deepEqual(readMediaStates({ camera: "on", face: "weird" }), {
        camera: "on",
        microphone: "off",
        face: "off",
    });
    assert.equal(readCameraAsk(false), null);
});
