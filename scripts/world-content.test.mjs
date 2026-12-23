import { test } from "node:test";
import assert from "node:assert/strict";
import { contentCommand, contentPatches } from "./world-content.mjs";

test("a push sends one patch per changed entry, and leaves out what the site keeps", () => {
    const before = {
        info: { headline: "Old", customLink: "mine" },
        artworks: { a: { position: { x: 0 } }, b: { position: { x: 1 } } },
        kitbash: { k: { type: "mesh" } },
    };
    const after = {
        info: { headline: "New", customLink: "theirs" },
        artworks: { a: { position: { x: 2 } } },
        kitbash: { k: { type: "mesh" }, n: { type: "water" } },
    };
    const { patches, skipped } = contentPatches(before, after);
    assert.deepEqual(patches, [
        { op: "replace", path: ["info", "headline"], value: "New" },
        {
            op: "replace",
            path: ["artworks", "a"],
            value: { position: { x: 2 } },
        },
        { op: "remove", path: ["artworks", "b"] },
        { op: "add", path: ["kitbash", "n"], value: { type: "water" } },
    ]);
    assert.deepEqual(skipped, ["info.customLink"]);
});

function files(initial = {}) {
    const disk = new Map(Object.entries(initial));
    return {
        disk,
        readFile: async (path) => {
            if (!disk.has(path)) throw new Error(`no ${path}`);
            return disk.get(path);
        },
        writeFile: async (path, text) => void disk.set(path, text),
        exists: (path) => disk.has(path),
    };
}

test("pull, change, push: only the change goes, then the file is pulled again", async () => {
    let space = {
        id: "s1",
        info: { headline: "Hall" },
        artworks: { a: { position: { x: 0, y: 0, z: 0 } } },
        kitbash: {},
    };
    const calls = [];
    const rpc = async (method, params) => {
        calls.push([method, params]);
        if (method === "get") return structuredClone(space);
        if (method === "update") {
            for (const patch of params.patches)
                space[patch.path[0]][patch.path[1]] = patch.value;
            return { success: true };
        }
    };
    const io = { ...files(), log: () => {} };
    await contentCommand(["pull", "s1"], rpc, io);
    const pulled = JSON.parse(io.disk.get("s1.world.json"));
    pulled.artworks.a.position.x = 3;
    io.disk.set("s1.world.json", JSON.stringify(pulled));
    await contentCommand(["push", "s1"], rpc, io);
    assert.deepEqual(
        calls.find(([method]) => method === "update"),
        [
            "update",
            {
                id: "s1",
                patches: [
                    {
                        op: "replace",
                        path: ["artworks", "a"],
                        value: { position: { x: 3, y: 0, z: 0 } },
                    },
                ],
            },
        ]
    );
    assert.equal(
        JSON.parse(io.disk.get("s1.world.base.json")).artworks.a.position.x,
        3
    );
});

test("a push with no pull says to pull first", async () => {
    await assert.rejects(
        contentCommand(["push", "s1"], async () => ({}), {
            ...files(),
            again: "npx oncyber world",
        }),
        /npx oncyber world pull s1/
    );
});

test("a push the site refuses says so and keeps the file as changed", async () => {
    const space = {
        id: "s1",
        info: {},
        artworks: { a: { x: 0 } },
        kitbash: {},
    };
    const rpc = async (method) =>
        method === "get"
            ? structuredClone(space)
            : { success: false, error: "Get out of here" };
    const io = { ...files(), log: () => {} };
    await contentCommand(["pull", "s1"], rpc, io);
    io.disk.set(
        "s1.world.json",
        JSON.stringify({ ...space, artworks: { a: { x: 9 } } })
    );
    await assert.rejects(
        contentCommand(["push", "s1"], rpc, io),
        /refused the push, nothing was written: this account is not the space's owner/
    );
    assert.equal(JSON.parse(io.disk.get("s1.world.json")).artworks.a.x, 9);
});
