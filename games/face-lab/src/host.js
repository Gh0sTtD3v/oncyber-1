// The browser host for Face Lab. It runs the game through the lifecycle
// on the page's canvas, binds the keys game.json declares, and is the
// game's way to the Oncyber page: loading, pausing, and live editing
// (docs/games/live.md): a new version of src/game.js, pushed as a draft,
// swaps in without reloading. Each helper is the runtime's.
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import * as VRM from "@pixiv/three-vrm";
import * as Figure from "@oncyber/figure";
import { GAME_MESSAGE_PREFIX } from "@oncyber/game-runtime";
import { exposeInspect } from "@oncyber/game-runtime/bot";
import { reportHealth } from "@oncyber/game-runtime/health";
import { bindSessionKeys } from "@oncyber/game-runtime/keys-browser";
import {
    LiveSession,
    connectLive,
    shareModules,
} from "@oncyber/game-runtime/live";
import { createLoading, redrawOnResize } from "@oncyber/game-runtime/loading";
import { connectPage } from "@oncyber/game-runtime/page";
import { bindPausing, sessionPausing } from "@oncyber/game-runtime/pausing";
import { watchSafeArea } from "@oncyber/game-runtime/safe-area";
import manifest from "../game.json";
import createGame from "./game.js";
import "@oncyber/game-ui/fonts.css";
import "@oncyber/game-ui/oncyber-ui.css";
import "./style.css";

// One copy of each for every version of the game (game.json live.shared).
shareModules({
    three: THREE,
    "three/webgpu": THREE,
    "three/tsl": TSL,
    "@pixiv/three-vrm": VRM,
    "@oncyber/figure": Figure,
});

// The figure's files are this release's own (public/models): the frame's
// origin is opaque, so the site's copies at /models/ are not ours to read.
THREE.DefaultLoadingManager.setURLModifier((url) =>
    url.startsWith("/models/") ? new URL(`.${url}`, document.baseURI).href : url
);

const canvas = document.querySelector("#stage");
const health = reportHealth();
// The page's own controls over the frame (its live pill, the camera
// indicator), as --oncyber-safe-* insets the corners keep clear of. Before
// hello: the page answers it with the insets (docs/games/safe-area.md).
watchSafeArea();
const page = connectPage({ identityTimeoutMs: 1500 });
const loading = createLoading({ post: (kind, data) => page.post(kind, data) });
page.hello();

async function start() {
    const who = await page.identity();
    const graphics = {
        canvas,
        width: window.innerWidth,
        height: window.innerHeight,
        pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    };
    const live = connectLive({ swap: (...args) => session.swap(...args) });
    const session = new LiveSession(createGame, {
        manifest: manifest.runtime,
        graphics,
        services: {
            identity: { id: "visitor", name: who.name || "You" },
            asset: () => Promise.reject(new Error("NO_ASSETS")),
            call: () => Promise.reject(new Error("HOST_SERVICE_UNAVAILABLE")),
        },
        sendUI() {},
        onProgress: (value, label) => loading.progress(value, label),
        onSwap: (swap) => {
            live.report(swap);
            if (swap.state !== "applied")
                console.error("[face-lab] draft", swap.version, swap.error);
        },
        now: () => performance.now(),
    });
    const pausing = sessionPausing(session, {
        mode: () => "solo",
        onError: (error) => console.error("[face-lab]", error),
    });
    const stopPausing = bindPausing(pausing, { document, window });
    const keys = bindSessionKeys(session, {
        game: "face-lab",
        prefix: GAME_MESSAGE_PREFIX,
        input: manifest.runtime.input,
    });
    let alive = true;
    let last = performance.now();
    const tick = (now) => {
        if (!alive) return;
        requestAnimationFrame(tick);
        graphics.width = window.innerWidth;
        graphics.height = window.innerHeight;
        try {
            session.tick(Math.min(0.1, Math.max(0, now - last) / 1000));
        } catch (error) {
            console.error("[face-lab]", error);
            health.stageFailed("update", error);
        }
        last = now;
    };
    const stopRedraw = redrawOnResize(
        loading,
        () => {
            graphics.width = window.innerWidth;
            graphics.height = window.innerHeight;
        },
        window
    );
    await health.stage("prepare", () => session.prepare());
    exposeInspect(() => session.inspect());
    await new Promise((resolve) => requestAnimationFrame(resolve));
    loading.firstFrame({
        width: window.innerWidth,
        height: window.innerHeight,
    });
    page.ready();
    const visit = page.embedded
        ? await page.enterData()
        : { arrival: { from: "direct", view: null }, trip: null };
    await health.stage("enter", () =>
        session.enter({
            avatar: {
                id: "visitor",
                position: [0, 0, 0],
                rotation: [0, 0, 0, 1],
            },
            camera: {
                position: [0, 1.5, 1.2],
                target: [0, 1.5, 0],
                fov: 17,
                mode: "fixed",
            },
            party: [],
            arrival: visit.arrival,
            trip: visit.trip,
        })
    );
    requestAnimationFrame(tick);
    page.arrivalReady();

    const dispose = () => {
        if (!alive) return;
        alive = false;
        stopPausing();
        stopRedraw();
        keys.dispose();
        live.stop();
        page.dispose();
        void session.dispose();
    };
    page.on("dispose", dispose);
    window.addEventListener("pagehide", dispose, { once: true });
}

start().catch((error) => {
    console.error(error);
    page.fail(error?.message || "boot failed");
});
