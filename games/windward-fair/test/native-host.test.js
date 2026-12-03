import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { build, createServer } from "vite";

const game = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pageRequire = createRequire(resolve(game, "../../frontend/package.json"));
// jsdom is already part of the frontend's Jest installation. A game-only
// npm ci can still run its game rules, animation and native channel tests.
let JSDOM, VirtualConsole;
for (const resolveFrom of [createRequire(import.meta.url), pageRequire]) {
    try {
        ({ JSDOM, VirtualConsole } = resolveFrom("jsdom"));
        break;
    } catch (error) {
        if (error.code !== "MODULE_NOT_FOUND") throw error;
    }
}

async function hostBundle() {
    // Load exactly the aliases and game entry used for the published frame.
    const before = process.cwd();
    process.chdir(game);
    try {
        const result = await build({
            root: game,
            logLevel: "silent",
            plugins: [
                {
                    name: "dom-test-rasterizer",
                    enforce: "pre",
                    transform(code, id) {
                        if (id !== resolve(game, "src/staging.js")) return;
                        assert.ok(
                            code.includes("new T.WebGLRenderer("),
                            "renderer platform seam changed"
                        );
                        return code.replace(
                            "new T.WebGLRenderer(",
                            "new globalThis.SceneProbe("
                        );
                    },
                },
            ],
            build: {
                write: false,
                minify: false,
                emptyOutDir: false,
                rollupOptions: {
                    output: {
                        format: "iife",
                        inlineDynamicImports: true,
                        name: "WindwardHost",
                    },
                },
            },
        });
        return result.output.find(
            (entry) => entry.type === "chunk" && entry.isEntry
        ).code;
    } finally {
        process.chdir(before);
    }
}

const HEADER = "oncyber:game:";
async function visit(bundle, arrival, { trip = null, relay = () => {} } = {}) {
    const origin = "https://oncyber.test";
    const dom = new JSDOM(await readFile(resolve(game, "index.html"), "utf8"), {
        url: origin + "/game-builds/windward-fair/index.html",
        pretendToBeVisual: true,
        runScripts: "outside-only",
        virtualConsole: new VirtualConsole(),
    });
    const w = dom.window;
    const messages = [],
        failures = [];
    let clock = 0,
        handle = 0,
        renders = 0;
    const pending = new Map();
    const send = (type, data = {}) =>
        w.dispatchEvent(
            new w.MessageEvent("message", {
                source: w.parent,
                origin,
                data: { type: HEADER + type, ...data },
            })
        );
    const hostPage = {
        postMessage(message, destination) {
            assert.ok([origin, "*"].includes(destination));
            messages.push(message);
            const kind = message.type.slice(HEADER.length);
            if (kind === "hello")
                queueMicrotask(() => send("identity", { name: "Sailor" }));
            if (kind === "ready")
                queueMicrotask(() => send("enter", { arrival, trip }));
            if (kind === "match") relay(message);
        },
    };
    Object.defineProperty(w, "parent", { value: hostPage });
    Object.assign(w, {
        TextEncoder,
        TextDecoder,
        AbortController,
        AbortSignal,
        fetch,
        matchMedia: () => ({ matches: false }),
        structuredClone: (value) => w.JSON.parse(w.JSON.stringify(value)),
        requestAnimationFrame: (callback) => {
            pending.set(++handle, callback);
            return handle;
        },
        cancelAnimationFrame: (id) => pending.delete(id),
        SceneProbe: class {
            info = {
                render: { calls: 0, triangles: 0 },
                memory: { geometries: 0, textures: 0 },
            };
            setPixelRatio() {}
            setSize() {}
            render(scene, camera) {
                renders++;
                scene.updateMatrixWorld(true);
                camera.updateMatrixWorld(true);
                this.info.render.calls = 0;
                scene.traverseVisible((object) => {
                    if (!object.isMesh) return;
                    this.info.render.calls++;
                    object.onAfterRender(
                        this,
                        scene,
                        camera,
                        object.geometry,
                        object.material,
                        null
                    );
                });
            }
            dispose() {}
        },
    });
    w.HTMLCanvasElement.prototype.getContext = (type) =>
        type === "2d"
            ? {
                  measureText: (text) => ({ width: text.length * 24 }),
                  beginPath() {},
                  rect() {},
                  arc() {},
                  fill() {},
                  fillRect() {},
                  fillText() {},
              }
            : null;
    Object.defineProperty(w, "crypto", { value: webcrypto });
    Object.defineProperty(w.performance, "now", { value: () => clock });
    w.addEventListener("error", (e) => failures.push(e.error || e.message));
    w.eval(bundle);
    async function frame(ms = 1000 / 60) {
        await new Promise((resolve) => setImmediate(resolve));
        clock += ms;
        const callbacks = [...pending.values()];
        pending.clear();
        for (const cb of callbacks) cb(clock);
        const failed = messages.find((m) => /:(fail|error)$/.test(m.type));
        assert.equal(failures[0], undefined, String(failures[0]));
        assert.equal(failed, undefined, JSON.stringify(failed));
        assert.equal(
            w.document.querySelector("#boot-error").hidden,
            true,
            w.document.querySelector("#boot-error").textContent
        );
    }
    async function wait(predicate, max = 100) {
        for (let i = 0; i < max; i++) {
            if (predicate()) return;
            await frame();
        }
        assert.ok(
            predicate(),
            "Timed out. Messages: " +
                messages
                    .map((x) => x.type.slice(HEADER.length))
                    .slice(-10)
                    .join(", ")
        );
    }
    const has = (kind) => messages.some((m) => m.type === HEADER + kind);
    const press = (code, down) =>
        w.dispatchEvent(
            new w.KeyboardEvent(down ? "keydown" : "keyup", {
                code,
                bubbles: true,
                cancelable: true,
            })
        );
    return {
        w,
        dom,
        messages,
        press,
        send,
        frame,
        wait,
        has,
        renders: () => renders,
        inspect: () => w.__oncyberGame.inspect(),
        close() {
            send("dispose");
            dom.window.close();
        },
    };
}

test(
    "native frame draws, accepts the handoff and controls, and posts exactly one result per event",
    {
        skip:
            !JSDOM &&
            "install the Oncyber frontend with pnpm install to run the DOM host test",
    },
    async () => {
        const bundle = await hostBundle();
        const seen = new Set();
        for (const from of ["direct", "lobby"]) {
            const view =
                from === "lobby"
                    ? {
                          cameraOffset: { x: 0, y: 2, z: 5.04 },
                          cameraTargetOffset: { x: 0, y: 1.05, z: 0 },
                          avatarRotation: 0,
                          avatarHeight: 1.7,
                          fov: 58,
                          cameraMode: "third-person",
                      }
                    : null;
            const page = await visit(bundle, { from, view });
            try {
                await page.wait(() => page.has("arrival-ready"));
                assert.ok(page.renders() > 0);
                const names = page.messages.map((m) =>
                    m.type.slice(HEADER.length)
                );
                assert.ok(
                    names.indexOf("first-frame") >= 0 &&
                        names.indexOf("first-frame") < names.indexOf("ready")
                );
                assert.ok(
                    names.indexOf("ready") < names.indexOf("arrival-ready")
                );
                assert.equal(page.inspect().hostArrival, from);
                if (view) {
                    assert.equal(page.inspect().arrival.crouched, true);
                    assert.ok(
                        Math.abs(page.inspect().arrival.fov - view.fov) < 0.1
                    );
                }
                page.send("peers", {
                    players: [
                        {
                            id: "walk-in",
                            name: "Visitor",
                            x: 1.2,
                            y: 0,
                            z: 2,
                            h: 0,
                            a: 0,
                            vrm: "",
                        },
                    ],
                });
                page.send("entered");
                await page.wait(() => page.inspect().standing, 100);
                page.press("KeyW", true);
                for (let i = 0; i < 45; i++) await page.frame();
                page.press("KeyW", false);
                assert.equal(page.inspect().walked, true);
                assert.equal(page.inspect().avatarOthers, 1);
                const poses = page.messages.filter(
                    (m) => m.type === HEADER + "pose"
                );
                assert.ok(
                    poses.length > 1,
                    "the native public room receives the local walker"
                );
                assert.notDeepEqual(poses[0], poses.at(-1));
                page.send("peers", { players: [] });
                assert.equal(page.inspect().avatarOthers, 0);
                const games =
                    from === "lobby" ? ["bells", "kites"] : ["ribbon"];
                for (const id of games) {
                    page.w.document
                        .querySelector('[data-choice="' + id + '"]')
                        .click();
                    page.press("KeyE", true);
                    await page.frame();
                    page.press("KeyE", false);
                    await page.wait(
                        () => page.inspect().phase === "playing",
                        210
                    );
                    assert.equal(page.inspect().game, id);
                    if (id === "ribbon") {
                        page.send("input", { paused: true, reason: "chat" });
                        await page.frame();
                        const frozen = page.inspect().remaining;
                        for (let i = 0; i < 8; i++) await page.frame(100);
                        assert.equal(page.inspect().remaining, frozen);
                        page.send("input", { paused: false, reason: "chat" });
                        await page.frame();
                    }
                    page.press("Space", true);
                    await page.frame();
                    page.press("Space", false);
                    assert.ok(
                        ["jump", "strike", "dash"].includes(
                            page.inspect().action
                        ),
                        page.inspect().action
                    );
                    for (
                        let i = 0;
                        i < 400 && page.inspect().phase !== "results";
                        i++
                    )
                        await page.frame(100);
                    assert.equal(page.inspect().phase, "results");
                    await page.frame();
                    const sent = page.messages.filter(
                        (m) => m.type === HEADER + "result"
                    );
                    const result = sent.at(-1).result;
                    assert.equal(result.format, id);
                    assert.equal(result.teams[0].players[0].kind, "self");
                    assert.equal(result.teams[1].players[0].kind, "cpu");
                    assert.equal(seen.has(result.match), false);
                    seen.add(result.match);
                    for (let i = 0; i < 6; i++) await page.frame();
                    assert.equal(
                        page.messages.filter(
                            (m) => m.type === HEADER + "result"
                        ).length,
                        sent.length
                    );
                    page.press("Backspace", true);
                    await page.frame();
                    page.press("Backspace", false);
                    assert.equal(page.inspect().phase, "lobby");
                }
                page.send("departure", { reason: "self" });
                await page.wait(() => page.has("departure-ready"));
                assert.equal(page.inspect().leaving, true);
            } finally {
                page.close();
            }
        }
        assert.equal(seen.size, 3);
        await partyRound(bundle);
    }
);

// Separate JS realms run complete game frames. Only the page's native room
// relay is local: it authenticates the sender and delivers the production wire packet.
async function partyRound(bundle) {
    const ids = ["visitor-a", "visitor-b"];
    const pages = new Map();
    const members = ids.map((id, order) => ({
        id,
        order,
        name: "Sailor " + order,
        seat: "player",
        state: "here",
    }));
    try {
        for (const id of ids) {
            const others = members.filter((m) => m.id !== id);
            const trip = {
                id: "fair-party",
                size: 2,
                room: "party-room",
                self: id,
                members: others,
                arrived: others,
                roster: { self: id, host: ids[0], online: true, members },
            };
            const page = await visit(
                bundle,
                { from: "direct", view: null },
                {
                    trip,
                    relay(message) {
                        for (const [other, peer] of pages)
                            if (
                                other !== id &&
                                (!message.to || message.to === other)
                            ) {
                                peer.send("match", {
                                    from: id,
                                    data: message.data,
                                });
                            }
                    },
                }
            );
            pages.set(id, page);
        }
        async function step(count, dt = 1000 / 60) {
            for (let i = 0; i < count; i++)
                for (const page of pages.values()) await page.frame(dt);
        }
        const [owner, peer] = pages.values();
        await step(90);
        for (const page of pages.values()) {
            assert.ok(page.has("arrival-ready"));
            assert.equal(page.inspect().partySize, 2);
            assert.equal(page.inspect().players, 2);
        }
        owner.press("KeyE", true);
        await step(1);
        owner.press("KeyE", false);
        await step(210);
        assert.equal(owner.inspect().phase, "playing");
        assert.equal(peer.inspect().phase, "playing");
        assert.equal(peer.inspect().format, "duel");
        peer.press("KeyW", true);
        peer.press("Space", true);
        await step(8);
        peer.press("Space", false);
        await step(355, 100);
        for (const page of pages.values()) {
            assert.equal(page.inspect().phase, "results");
            assert.equal(
                page.messages.filter((m) => m.type === HEADER + "result")
                    .length,
                1
            );
        }
        const resultA = owner.messages.find(
            (m) => m.type === HEADER + "result"
        ).result;
        const resultB = peer.messages.find(
            (m) => m.type === HEADER + "result"
        ).result;
        assert.equal(resultA.match, resultB.match);
        assert.equal(resultA.teams.length, 2);
        assert.equal(resultA.teams[0].players[0].kind, "peer");
        assert.equal(resultB.teams[0].players[0].kind, "self");
        assert.ok(resultA.teams[0].score > resultA.teams[1].score);
        assert.deepEqual(
            Array.from(resultA.teams, (t) => t.score),
            Array.from(resultB.teams, (t) => t.score)
        );
    } finally {
        for (const page of pages.values()) page.close();
    }
}

// These are the actual server functions used by the Next /games/[game] and
// slug pages. A chat-only socialRoom will not relay poses to direct visitors.
test("both native routes resolve the shared plaza and its committed game frame", async () => {
    const frontend = resolve(game, "../../frontend");
    const previous = process.env.GAMES_PREVIEW;
    process.env.GAMES_PREVIEW = "1";
    const server = await createServer({
        root: frontend,
        configFile: false,
        plugins: [
            {
                name: "native-commonjs",
                enforce: "pre",
                transform(code, id) {
                    if (id === resolve(frontend, "utils/reservedLinks.js"))
                        return (
                            'import { createRequire } from "node:module"; export const { isReservedLink } = createRequire(' +
                            JSON.stringify(id) +
                            ")(" +
                            JSON.stringify(id) +
                            ");"
                        );
                },
            },
        ],
        resolve: {
            alias: {
                "@utils": resolve(frontend, "utils"),
                "@features": resolve(frontend, "features"),
            },
        },
        server: {
            middlewareMode: true,
            hmr: { server: createHttpServer() },
            watch: null,
        },
        optimizeDeps: { noDiscovery: true, include: [] },
        logLevel: "silent",
    });
    try {
        const { loadGameRoute, loadGameRouteBySlug } =
            await server.ssrLoadModule("/features/games/gameRouteServer.ts");
        const page = await loadGameRoute("windward-fair");
        const slug = await loadGameRouteBySlug("windward-fair");
        assert.equal(slug.props.game.id, page.game.id);
        assert.equal(slug.props.canonical, page.canonical);
        assert.equal(page.game.room, "oncyber-windward-fair-social-v1");
        assert.equal(page.frame.src, "/game-builds/windward-fair/index.html");
    } finally {
        await server.close();
        if (previous === undefined) delete process.env.GAMES_PREVIEW;
        else process.env.GAMES_PREVIEW = previous;
    }
});
