import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { createServer } from "vite";
import * as THREE from "three";

const game = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const bytes = await readFile(
    resolve(game, "../kits/avatar/test/fixtures/square.vrm")
);

// Vite resolves the native TS kit and the embedded transcoder URLs. Attach HMR to an
// unbound HTTP server so this integration test never needs a listening port.
test("carried and changed native VRMs share the arena clock; outside social visitors stay in the plaza", async () => {
    const originalDocument = globalThis.document;
    const server = await createServer({
        root: game,
        configFile: false,
        resolve: {
            alias: {
                "@oncyber/avatar-kit": resolve(
                    game,
                    "../kits/avatar/src/index.ts"
                ),
            },
            dedupe: ["three", "@pixiv/three-vrm"],
        },
        server: {
            middlewareMode: true,
            hmr: { server: createHttpServer() },
            watch: null,
        },
        optimizeDeps: { noDiscovery: true, include: [] },
        logLevel: "error",
    });
    const scene = new THREE.Scene(),
        camera = new THREE.PerspectiveCamera(50, 1, 0.1, 80);
    let characters;
    try {
        // Canvas used by Oncyber's native peer nameplates.
        globalThis.document = {
            createElement: () => ({
                getContext: () =>
                    new Proxy(
                        { measureText: (s) => ({ width: s.length * 12 }) },
                        { get: (o, k) => o[k] ?? (() => {}) }
                    ),
            }),
        };
        const { createCharacters } = await server.ssrLoadModule(
            "/src/characters.js"
        );
        const services = {
            identity: { avatar: "self-model" },
            avatar: async () =>
                bytes.buffer.slice(
                    bytes.byteOffset,
                    bytes.byteOffset + bytes.byteLength
                ),
        };
        camera.position.set(0, 5, 10);
        camera.lookAt(0, 1, 0);
        characters = createCharacters({
            THREE,
            scene,
            camera,
            renderer: { extensions: { has: () => false } },
            context: { signal: new AbortController().signal, services },
        });
        assert.equal(await characters.prepare(), true);
        assert.equal(await characters.wear("changed-model"), true);
        const me = {
            id: "self",
            x: 0,
            y: 0,
            z: 0,
            vx: 0,
            vz: 0,
            facing: 0,
            color: 0xaaddcc,
            index: 1,
            action: "idle",
            actionTime: 0,
        };
        characters.enter({ arrival: { view: null } });
        characters.peers([
            { id: "pal", name: "Pal", x: 2, z: 3, vrm: "pal-model" },
            { id: "guest", name: "Guest", x: 1, z: 3 },
        ]);
        const social = characters.peersRoot.getObjectByName("other-players");
        let delta = 0;
        while (!social.children[0]?.getObjectByName("vrm") && delta++ < 120) {
            characters.update([me], "self", 1 / 60, delta / 60, "lobby");
            await new Promise((resolve) => setImmediate(resolve));
        }
        assert.equal(characters.inspect().avatarSelf, "vrm");
        assert.equal(characters.inspect().avatarSelfChanges, 1);
        assert.equal(characters.inspect().avatarOthers, 2);
        assert.ok(social.children[0].getObjectByName("vrm"));
        assert.ok(
            social.children[1].children.some((child) =>
                child.name.startsWith("Windward ")
            )
        );
        for (const action of [
            "strike",
            "catch",
            "dash",
            "stumble",
            "celebrate",
            "idle",
        ]) {
            const player = { ...me, action, actionTime: 0.15 };
            characters.update(
                [player, { ...player, id: "pal", x: 4 }],
                "self",
                1 / 60,
                1,
                "playing"
            );
            assert.equal(social.children[0].position.x, 4);
            assert.equal(social.children[1].visible, false);
            scene.updateMatrixWorld(true);
            scene.traverse((o) =>
                assert.ok(o.matrixWorld.elements.every(Number.isFinite))
            );
        }
        characters.depart();
        assert.equal(characters.peersRoot.visible, false);
    } finally {
        characters?.dispose();
        assert.equal(scene.children.length, 0);
        if (originalDocument) globalThis.document = originalDocument;
        else delete globalThis.document;
        await server.close();
    }
});
