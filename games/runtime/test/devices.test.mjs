import assert from "node:assert/strict";
import test from "node:test";
import {
    TOUCH,
    touchFollowTurn,
} from "../../../frontend/features/lobby/touchPad.ts";
import { RuntimeSession, runScenario } from "../src/index.ts";
import {
    describeDevices,
    gamepadMap,
    parseGamepad,
    parseTouch,
    readGamepad,
    scanDeviceCode,
    stickValues,
    touchLayout,
} from "../src/devices.ts";
import { checkProfile, deviceAct } from "../src/deviceCheck.ts";

const input = {
    up: {
        keyboard: ["KeyW"],
        touch: "stick-up",
        gamepad: ["left-stick-up", "dpad-up"],
    },
    down: { touch: "stick-down", gamepad: "left-stick-down" },
    moveX: { touch: "stick-x", gamepad: "left-stick-x" },
    jump: { keyboard: ["Space"], touch: "button", gamepad: "button-a" },
    hit: { touch: "button:Hit", gamepad: ["left-bumper", "right-bumper"] },
    roster: { touch: "roster" },
    mute: { keyboard: ["KeyN"] },
};
const pad = (buttons = {}, axes = [0, 0, 0, 0]) => ({
    axes,
    buttons: Array.from({ length: 17 }, (_, i) => ({
        pressed: Boolean(buttons[i]),
        value: buttons[i] ? 1 : 0,
    })),
});

test("touch bindings name a stick direction, an axis or a labelled button", () => {
    assert.deepEqual(parseTouch("stick-up"), {
        kind: "stick",
        axis: "y",
        sign: 1,
    });
    assert.deepEqual(parseTouch("stick-x"), {
        kind: "stick",
        axis: "x",
        sign: 0,
    });
    assert.deepEqual(parseTouch("button", "jump"), {
        kind: "button",
        label: "Jump",
    });
    assert.deepEqual(parseTouch("button:Hit", "flat"), {
        kind: "button",
        label: "Hit",
    });
    assert.equal(parseTouch("roster"), null);
    assert.equal(parseTouch(undefined), null);
    const layout = touchLayout(input);
    assert.deepEqual(
        layout.stick.map((s) => s.action),
        ["up", "down", "moveX"]
    );
    assert.deepEqual(layout.buttons, [
        { action: "jump", label: "Jump" },
        { action: "hit", label: "Hit" },
    ]);
    assert.deepEqual(layout.custom, ["roster"]);
});

test("the stick reports directions from 0 to 1 and axes from -1 to 1, never past full tilt", () => {
    const { stick } = touchLayout(input);
    assert.deepEqual(stickValues(stick, 0, 1), { up: 1, down: 0, moveX: 0 });
    assert.deepEqual(stickValues(stick, -0.5, -1), {
        up: 0,
        down: 0.894,
        moveX: -0.447,
    });
    assert.deepEqual(stickValues(stick, 0, 0), { up: 0, down: 0, moveX: 0 });
});

test("gamepad bindings follow the standard mapping, up and right positive", () => {
    assert.deepEqual(parseGamepad("button-a"), { kind: "button", index: 0 });
    assert.deepEqual(parseGamepad("dpad-right"), { kind: "button", index: 15 });
    assert.deepEqual(parseGamepad("right-stick-y"), {
        kind: "axis",
        index: 3,
        sign: 0,
        invert: true,
    });
    assert.equal(parseGamepad("left-stick"), null);
    const map = gamepadMap(input);
    assert.deepEqual(
        map.map((m) => m.action),
        ["up", "down", "moveX", "jump", "hit"]
    );
    // Stick pushed fully up (axis 1 is -1) and right.
    assert.deepEqual(readGamepad(map, pad({}, [1, -1, 0, 0])), {
        up: 0.707,
        down: 0,
        moveX: 0.707,
        jump: 0,
        hit: 0,
    });
    // Inside the dead zone nothing moves; the d-pad and either bumper still count.
    assert.deepEqual(
        readGamepad(map, pad({ 12: true, 5: true }, [0.1, 0.15, 0, 0])),
        { up: 1, down: 0, moveX: 0, jump: 0, hit: 1 }
    );
    assert.deepEqual(readGamepad(map, pad({ 0: true }, [0, 1, 0, 0])), {
        up: 0,
        down: 1,
        moveX: 0,
        jump: 1,
        hit: 0,
    });
});

test("game.json devices are described, with what each claimed device lacks", () => {
    const none = describeDevices({ runtime: { input } });
    assert.deepEqual(none.declared, []);
    assert.equal(none.findings[0].code, "DEVICES_UNDECLARED");
    const bad = describeDevices({
        devices: ["desktop", "headset"],
        runtime: { input },
    });
    assert.deepEqual(bad.declared, ["desktop"]);
    assert.ok(bad.findings.some((f) => f.code === "DEVICES_INVALID"));
    const all = describeDevices(
        { devices: ["desktop", "phone", "gamepad"], runtime: { input } },
        ["up", "jump", "roster", "mute"]
    );
    assert.deepEqual(all.declared, ["desktop", "phone", "gamepad"]);
    assert.match(
        all.findings.find((f) => f.code === "PHONE_ACTIONS_UNREACHABLE")
            .message,
        /roster, mute/
    );
    assert.match(
        all.findings.find((f) => f.code === "GAMEPAD_ACTIONS_UNREACHABLE")
            .message,
        /roster, mute/
    );
    // Named with its binding, and told apart from a mistake: a host may
    // bind a touch itself (the starter's drag to look).
    const custom = all.findings.find((f) => f.code === "TOUCH_CUSTOM");
    assert.match(custom.message, /roster: "roster"/);
    assert.match(custom.message, /Nothing to do when the game's host binds/);
    const typo = describeDevices({
        devices: ["gamepad"],
        runtime: { input: { jump: { gamepad: "button-z" } } },
    });
    assert.ok(typo.findings.some((f) => f.code === "GAMEPAD_BINDING_UNKNOWN"));
});

test("source that reads touch or gamepad events itself is pointed out", () => {
    const findings = scanDeviceCode([
        {
            path: "src/input.js",
            text: 'const a = 1;\nwindow.addEventListener("touchstart", go);\nnavigator.getGamepads();',
        },
        {
            path: "src/game.js",
            text: "if (ctx.pressed.jump) jump();\n// touch the ball",
        },
    ]);
    assert.equal(findings.length, 1);
    assert.match(findings[0].message, /^src\/input\.js:2 .*2 lines/);
});

const continuity = {
    avatar: { id: "v", position: [0, 0, 0], rotation: [0, 0, 0, 1] },
    camera: {
        position: [0, 1, 4],
        target: [0, 1, 0],
        fov: 50,
        mode: "third-person",
    },
    party: [],
};
async function entered() {
    let jumps = 0;
    const session = new RuntimeSession(
        (ctx) => ({
            async prepare() {},
            enter() {},
            update() {
                if (ctx.pressed.jump) jumps++;
            },
            suspend() {
                return { jumps };
            },
            restore(v) {
                jumps = v.jumps;
            },
            dispose() {},
            inspect() {
                return { jumps };
            },
        }),
        {
            manifest: { input, assets: [], capabilities: [] },
            graphics: {},
            sendUI() {},
            services: {
                identity: { id: "v", name: "V" },
                asset: async () => new ArrayBuffer(0),
                call: async () => true,
            },
        }
    );
    await session.prepare();
    await session.enter(continuity);
    return session;
}
const scenario = {
    version: 1,
    steps: [
        { type: "action", action: "jump" },
        { type: "wait", frames: 1 },
        { type: "action", action: "jump", value: 0 },
        { type: "assert", key: "jumps", equals: 1 },
    ],
};

test("the check profile comes from ?check and only device profiles get a driver", async () => {
    assert.equal(checkProfile(""), null);
    assert.equal(checkProfile("?check"), "desktop");
    assert.equal(checkProfile("?check=phone"), "phone");
    assert.equal(checkProfile("?a=1&check=gamepad"), "gamepad");
    assert.equal(deviceAct(await entered(), "desktop"), undefined);
    assert.equal(deviceAct(await entered(), null), undefined);
});

test("a device scenario step passes only once the device's input reaches the session", async () => {
    const session = await entered();
    let handler,
        asked = [];
    // Stands in for the check script: it presses the control, then answers.
    const act = deviceAct(session, "phone", {
        post(message) {
            asked.push(message);
            queueMicrotask(() => {
                session.action(message.action, message.value);
                handler({
                    type: "oncyber:check-input-done",
                    id: message.id,
                    error: null,
                });
            });
        },
        listen(h) {
            handler = h;
            return () => {};
        },
        wait: async () => {},
    });
    await runScenario(session, scenario, async () => {}, act);
    assert.deepEqual(
        asked.map((m) => [m.profile, m.action, m.value]),
        [
            ["phone", "jump", 1],
            ["phone", "jump", 0],
        ]
    );
});

test("a control that is missing, or pressed without effect, fails the step", async () => {
    let handler;
    const missing = deviceAct(await entered(), "phone", {
        post(message) {
            queueMicrotask(() =>
                handler({
                    type: "oncyber:check-input-done",
                    id: message.id,
                    error: "NO_TOUCH_CONTROL:jump",
                })
            );
        },
        listen(h) {
            handler = h;
            return () => {};
        },
        wait: async () => {},
    });
    await assert.rejects(
        runScenario(await entered(), scenario, async () => {}, missing),
        /NO_TOUCH_CONTROL:jump/
    );
    const session = await entered();
    const dead = deviceAct(session, "gamepad", {
        post(message) {
            queueMicrotask(() =>
                handler({
                    type: "oncyber:check-input-done",
                    id: message.id,
                    error: null,
                })
            );
        },
        listen(h) {
            handler = h;
            return () => {};
        },
        wait: async () => {},
    });
    await assert.rejects(
        runScenario(session, scenario, async () => {}, dead),
        /DEVICE_INPUT_LOST:jump/
    );
    const silent = deviceAct(await entered(), "phone", {
        post() {},
        listen() {
            return () => {};
        },
        wait: async () => {},
        timeoutMs: 20,
    });
    await assert.rejects(silent("jump", 1), /DEVICE_DRIVER_TIMEOUT/);
});

test("a gamepad sends nothing while the page has paused input, and a button still down counts again", async () => {
    const { bindDeviceControls } = await import("../src/deviceControls.ts");
    const held = { 0: false };
    const frames = [];
    const globals = {
        window: { addEventListener() {}, removeEventListener() {} },
        navigator: { getGamepads: () => [pad(held)] },
        requestAnimationFrame: (run) => frames.push(run),
        cancelAnimationFrame() {},
    };
    const before = Object.fromEntries(
        Object.keys(globals).map((key) => [
            key,
            Object.getOwnPropertyDescriptor(globalThis, key),
        ])
    );
    for (const [key, value] of Object.entries(globals))
        Object.defineProperty(globalThis, key, {
            configurable: true,
            writable: true,
            value,
        });
    try {
        const session = await entered();
        const sent = [];
        const action = session.action.bind(session);
        session.action = (name, value) => {
            sent.push([name, value]);
            action(name, value);
        };
        const controls = bindDeviceControls(session, input);
        const poll = () => frames.shift()();
        held[0] = true;
        poll();
        assert.deepEqual(sent, [["jump", 1]]);
        session.setInputPaused(true, "chat");
        poll();
        poll();
        assert.deepEqual(sent, [["jump", 1]], "nothing is sent while paused");
        session.setInputPaused(false);
        poll();
        assert.deepEqual(
            sent.at(-1),
            ["jump", 1],
            "still down when input resumes: a new press"
        );
        assert.equal(sent.length, 2);
        held[0] = false;
        poll();
        assert.deepEqual(sent.at(-1), ["jump", 0]);
        controls.dispose();
    } finally {
        for (const [key, descriptor] of Object.entries(before))
            if (descriptor) Object.defineProperty(globalThis, key, descriptor);
            else delete globalThis[key];
    }
});

function phoneDom(t) {
    let css;
    const nodes = new Map();
    const buttons = new Map();
    class Control extends EventTarget {
        style = {};
        attributes = new Map();
        setAttribute(name, value) {
            nodes.set(name, this);
            this.attributes.set(name, value);
            if (name === "data-oncyber-action") buttons.set(value, this);
        }
        removeAttribute(name) {
            this.attributes.delete(name);
        }
        append() {}
        remove() {}
        setPointerCapture() {}
        getBoundingClientRect() {
            return {
                left: 120,
                top: 300,
                width: TOUCH.diameter,
                height: TOUCH.diameter,
            };
        }
    }
    const globals = {
        window: new EventTarget(),
        document: {
            head: {
                prepend(style) {
                    css = style.textContent;
                },
            },
            body: new Control(),
            createElement: () => new Control(),
        },
        cancelAnimationFrame() {},
    };
    for (const [key, value] of Object.entries(globals)) {
        const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
        Object.defineProperty(globalThis, key, { value, configurable: true });
        t.after(() => {
            if (descriptor) Object.defineProperty(globalThis, key, descriptor);
            else delete globalThis[key];
        });
    }
    return { nodes, buttons, styles: () => css };
}

test("a phone steers with the lobby pad and gives the other finger the camera", async (t) => {
    const { bindDeviceControls } = await import("../src/deviceControls.ts");
    const { nodes, buttons } = phoneDom(t);
    const held = {};
    const sink = {
        action(name, value) {
            held[name] = value;
        },
        inputPaused: false,
    };
    const controls = bindDeviceControls(sink, {
        moveX: { touch: "stick-x" },
        up: { touch: "stick-up" },
        jump: { touch: "button:Jump" },
    });
    controls.showTouch();
    const pad = nodes.get("data-oncyber-stick");
    const fire = (el, type, id, dx = 0, dy = 0) =>
        el.dispatchEvent(
            Object.assign(new Event(type), {
                pointerId: id,
                clientX: 120 + TOUCH.diameter / 2 + dx,
                clientY: 300 + TOUCH.diameter / 2 + dy,
            })
        );
    fire(pad, "pointerdown", 1, 15);
    assert.equal(held.moveX, 0.5);
    assert.equal(controls.touchTurn(0.05), touchFollowTurn(0.5, 0, 0.05));
    assert.equal(controls.touchTurn(0.05, true), 0);
    fire(nodes.get("data-oncyber-action"), "pointerdown", 2);
    assert.equal(held.jump, 1);
    fire(pad, "pointerup", 2);
    assert.equal(held.moveX, 0.5);
    fire(pad, "pointermove", 1, 30, -30);
    assert.equal(held.up, 0.707); // Action values round to three decimals.
    sink.inputPaused = true;
    assert.equal(controls.touchTurn(0.05), 0);
    sink.inputPaused = false;
    window.dispatchEvent(new Event("blur"));
    assert.deepEqual(held, { moveX: 0, up: 0, jump: 0 });
    assert.equal(controls.touchTurn(0.05), 0);
    fire(pad, "pointerdown", 3, -30);
    assert.equal(held.moveX, -1);
    fire(pad, "lostpointercapture", 3);
    assert.equal(held.moveX, 0);
    assert.equal(
        buttons.get("jump").attributes.get("data-oncyber-movement"),
        "jump"
    );
    controls.dispose();
});

test("standard movement actions get icons, custom captions stay text", async (t) => {
    const { bindDeviceControls } = await import("../src/deviceControls.ts");
    const { nodes, buttons, styles } = phoneDom(t);
    const held = {};
    const sink = {
        action(name, value) {
            held[name] = value;
        },
    };
    const actions = {
        jump: { touch: "button:Jump" },
        run: { touch: "button" },
    };
    const controls = bindDeviceControls(sink, actions);
    controls.showTouch();
    assert.ok(
        nodes
            .get("data-oncyber-buttons")
            .attributes.has("data-oncyber-movement-row")
    );
    assert.match(styles(), /arrow-up\.svg/);
    assert.match(styles(), /run\.svg/);
    for (const [action, caption] of [
        ["jump", "Jump"],
        ["run", "Run"],
    ]) {
        const button = buttons.get(action);
        assert.equal(button.attributes.get("data-oncyber-movement"), action);
        assert.equal(button.attributes.get("aria-label"), caption);
        assert.equal(button.attributes.get("data-hud"), "control-" + action);
        assert.equal(button.textContent, caption);
        button.dispatchEvent(new Event("pointerdown"));
    }
    assert.deepEqual(held, { jump: 1, run: 1 });
    buttons.get("run").dispatchEvent(new Event("pointercancel"));
    assert.deepEqual(held, { jump: 1, run: 0 });
    controls.dispose();
    assert.deepEqual(held, { jump: 0, run: 0 });

    const mixed = bindDeviceControls(sink, {
        go: { touch: "button:Go" },
        ...actions,
        jump: { touch: "button:Vault" },
    });
    mixed.showTouch();
    assert.ok(
        !nodes
            .get("data-oncyber-buttons")
            .attributes.has("data-oncyber-movement-row")
    );
    assert.ok(!buttons.get("go").attributes.has("data-oncyber-movement"));
    assert.ok(!buttons.get("jump").attributes.has("data-oncyber-movement"));
    assert.equal(buttons.get("jump").textContent, "Vault");
    assert.equal(
        buttons.get("run").attributes.get("data-oncyber-movement"),
        "run"
    );
    mixed.dispose();
});
