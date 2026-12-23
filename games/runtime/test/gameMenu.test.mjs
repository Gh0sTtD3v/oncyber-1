import assert from "node:assert/strict";
import test from "node:test";
import { connectGameMenu } from "../src/gameMenu.ts";

const items = [
    { id: "map", label: "Park map" },
    { id: "camera", label: "Switch camera" },
];
function setup({ embedded = true, onAction } = {}) {
    const sent = [],
        ready = [],
        actions = [];
    const parent = {
        postMessage(data, origin) {
            sent.push({ data, origin });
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
    const menu = connectGameMenu({
        window: win,
        items,
        onReady: (ids) => ready.push(ids),
        onAction: onAction ?? ((id) => actions.push(id)),
    });
    const receive = (kind, data, extra) =>
        handle?.({
            origin: "https://example.com",
            source: parent,
            data: { type: "oncyber:game:" + kind, ...data },
            ...extra,
        });
    return { menu, sent, ready, actions, receive };
}
test("only a complete acknowledgement from the parent retires the local actions", () => {
    const { menu, sent, ready, actions, receive } = setup();
    assert.deepEqual(sent, [
        {
            data: { type: "oncyber:game:menu", items },
            origin: "https://example.com",
        },
    ]);
    const match = { ids: ["map", "camera"] };
    receive("menu-ready", match, { source: {} });
    receive("menu-ready", match, { origin: "https://elsewhere.example" });
    receive("menu-ready", { ids: ["map"] });
    receive("menu-ready", { ids: ["camera", "map"] });
    receive("menu-action", { id: "map" });
    assert.deepEqual(actions, []);
    assert.deepEqual(ready, []);
    receive("menu-ready", match);
    receive("menu-ready", match);
    assert.deepEqual(ready, [match.ids]);
    receive("menu-action", { id: "camera" }, { source: {} });
    receive("menu-action", { id: "camera" }, { origin: "null" });
    receive("menu-action", { id: "credits" });
    receive("menu-action", { id: "camera" });
    assert.deepEqual(actions, ["camera"]);
    menu.dispose();
    menu.dispose();
    receive("menu-action", { id: "map" });
    assert.deepEqual(actions, ["camera"]);
    assert.equal(sent.length, 2);
    assert.deepEqual(sent[1].data.items, []);
});
test("a standalone game keeps its own controls", () => {
    const { menu, sent, ready, actions } = setup({ embedded: false });
    menu.dispose();
    assert.deepEqual([sent, ready, actions], [[], [], []]);
});

test("reply ports travel only on confirmed parent menu actions", () => {
    const received = [];
    const { receive } = setup({
        onAction: (id, port) => received.push([id, port]),
    });
    const port = {};
    const action = { id: "camera" };
    receive("menu-action", action, { ports: [port] });
    receive("menu-ready", { ids: ["map", "camera"] });
    receive("menu-action", action, { ports: [port], source: {} });
    receive("menu-action", action, { ports: [port], origin: "null" });
    receive("menu-action", action, { ports: [port] });
    receive("menu-action", action);
    assert.deepEqual(received, [
        ["camera", port],
        ["camera", undefined],
    ]);
});
