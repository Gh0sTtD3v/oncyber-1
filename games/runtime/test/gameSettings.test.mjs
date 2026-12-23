import assert from "node:assert/strict";
import test from "node:test";
import { connectGameSettings, settingValue } from "../src/gameSettings.ts";

const settings = [
    {
        id: "graphics",
        label: "Graphics",
        kind: "choice",
        value: "auto",
        options: [
            { id: "auto", label: "Auto" },
            { id: "high", label: "High" },
        ],
    },
    {
        id: "exposure",
        label: "Exposure",
        kind: "range",
        value: 0,
        min: -1.5,
        max: 1.5,
        step: 0.1,
        unit: "EV",
    },
    { id: "edges", label: "Smooth edges", kind: "toggle", value: true },
];
const ids = ["graphics", "exposure", "edges"];
function setup({ embedded = true } = {}) {
    const sent = [],
        ready = [],
        changes = [];
    const parent = {
        postMessage(data, origin) {
            sent.push({ data: structuredClone(data), origin });
        },
    };
    let handle;
    const win = {
        parent,
        location: new URL(
            "http://localhost:5173/#oncyber-page=https://example.com"
        ),
        addEventListener(name, fn) {
            assert.equal(name, "message");
            handle = fn;
        },
        removeEventListener(name, fn) {
            assert.equal(name, "message");
            assert.equal(fn, handle);
            handle = null;
        },
    };
    if (!embedded) win.parent = win;
    const handleOf = connectGameSettings({
        window: win,
        settings,
        onReady: (list) => ready.push(list),
        onChange: (id, value) => changes.push([id, value]),
    });
    const receive = (kind, data, extra) =>
        handle?.({
            origin: "https://example.com",
            source: parent,
            data: { type: "oncyber:game:" + kind, ...data },
            ...extra,
        });
    return { settings: handleOf, sent, ready, changes, receive };
}

test("the page's panel replaces the game's only after a full acknowledgement", () => {
    const { settings: handle, sent, ready, changes, receive } = setup();
    assert.deepEqual(sent, [
        {
            data: { type: "oncyber:game:settings", settings },
            origin: "https://example.com",
        },
    ]);
    receive("settings-ready", { ids }, { source: {} });
    receive("settings-ready", { ids }, { origin: "https://elsewhere.example" });
    receive("settings-ready", { ids: ["graphics"] });
    receive("setting-change", { id: "edges", value: false });
    assert.deepEqual([ready, changes], [[], []]);
    receive("settings-ready", { ids });
    receive("settings-ready", { ids });
    assert.deepEqual(ready, [ids]);
    handle.dispose();
    handle.dispose();
    receive("setting-change", { id: "edges", value: false });
    assert.deepEqual(changes, []);
    assert.deepEqual(sent[1].data.settings, []);
    assert.equal(sent.length, 2);
});

test("a change is heard once, only from the page, only when it fits", () => {
    const { settings: handle, changes, receive } = setup();
    receive("settings-ready", { ids });
    receive("setting-change", { id: "edges", value: false }, { source: {} });
    receive(
        "setting-change",
        { id: "edges", value: false },
        { origin: "null" }
    );
    receive("setting-change", { id: "edges", value: "off" });
    receive("setting-change", { id: "volume", value: 1 });
    receive("setting-change", { id: "graphics", value: "ultra" });
    receive("setting-change", { id: "exposure", value: 9 });
    receive("setting-change", { id: "exposure", value: NaN });
    assert.deepEqual(changes, []);
    receive("setting-change", { id: "edges", value: false });
    receive("setting-change", { id: "edges", value: false });
    receive("setting-change", { id: "graphics", value: "high" });
    receive("setting-change", { id: "exposure", value: 0.30000000000000004 });
    assert.deepEqual(changes, [
        ["edges", false],
        ["graphics", "high"],
        ["exposure", 0.3],
    ]);
    assert.deepEqual(handle.values(), {
        graphics: "high",
        exposure: 0.3,
        edges: false,
    });
    // The caller's own list is never written to.
    assert.equal(settings[2].value, true);
});

test("the game's own change and a new list reach the page", () => {
    const { settings: handle, sent, ready, changes, receive } = setup();
    receive("settings-ready", { ids });
    assert.equal(handle.set("edges", "no"), false);
    assert.equal(handle.set("nothing", true), false);
    assert.equal(sent.length, 1);
    assert.equal(handle.set("edges", false), true);
    assert.equal(sent[1].data.settings[2].value, false);
    // Same ids: a label may follow a value without a new handshake.
    const relabelled = structuredClone(settings);
    relabelled[0].options[0].label = "Balanced · Auto";
    handle.update(relabelled);
    assert.equal(sent[2].data.settings[0].options[0].label, "Balanced · Auto");
    receive("settings-ready", { ids });
    assert.deepEqual(ready, [ids]);
    // Other ids: wait for the page again.
    handle.update(relabelled.slice(1));
    receive("setting-change", { id: "edges", value: false });
    receive("settings-ready", { ids: ids.slice(1) });
    assert.deepEqual(ready, [ids, ids.slice(1)]);
    assert.deepEqual(changes, []);
});

test("a standalone game keeps its own settings panel", () => {
    const {
        settings: handle,
        sent,
        ready,
        changes,
    } = setup({
        embedded: false,
    });
    assert.equal(handle.set("edges", false), true);
    handle.dispose();
    assert.deepEqual([sent, ready, changes], [[], [], []]);
});

test("a range value lands on the setting's steps, inside its ends", () => {
    const range = settings[1];
    assert.equal(settingValue(range, 0.14), 0.1);
    assert.equal(settingValue(range, 1.52), 1.5);
    assert.equal(settingValue(range, -1.5), -1.5);
    assert.equal(settingValue(range, 1.6), undefined);
    assert.equal(settingValue(range, "1"), undefined);
});
