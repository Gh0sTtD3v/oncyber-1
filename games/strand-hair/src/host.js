// The browser host for Strand Hair. It runs the game through the lifecycle
// on the page's canvas, binds the keyboard, the mouse drag, the touch
// controls and the gamepad to the actions game.json declares, and is the
// game's one way to the Oncyber page: identity, the visit, sound, the safe
// areas, loading and pausing, and the way back to the lobby. Each helper is
// the runtime's; the docs are under docs/games/.
import * as THREE from "three/webgpu";
import { GAME_MESSAGE_PREFIX, RuntimeSession } from "@oncyber/game-runtime";
import { connectGameAudio } from "@oncyber/game-runtime/audio-browser";
import { exposeInspect } from "@oncyber/game-runtime/bot";
import { postCheckReport, runCheck } from "@oncyber/game-runtime/check";
import { createDeparture } from "@oncyber/game-runtime/departure";
import { deviceAct } from "@oncyber/game-runtime/device-check";
import { bindDeviceControls } from "@oncyber/game-runtime/device-controls";
import { reportHealth } from "@oncyber/game-runtime/health";
import { bindSessionKeys } from "@oncyber/game-runtime/keys-browser";
import { createLoading, redrawOnResize } from "@oncyber/game-runtime/loading";
import { connectPage } from "@oncyber/game-runtime/page";
import { createPartyLink } from "@oncyber/game-runtime/partyLink";
import {
    PAUSE_REASONS,
    bindPausing,
    sessionPausing,
} from "@oncyber/game-runtime/pausing";
import {
    answerHudRequests,
    hudRects,
    watchSafeArea,
} from "@oncyber/game-runtime/safe-area";
import { connectVoice } from "@oncyber/game-runtime/voice";
import manifest from "../game.json";
import scenario from "../scenario.json";
import createGame, { bridge } from "./game.js";
// Oncyber's UI kit first, so the game's own styles sit on top of it.
import "@oncyber/game-ui/fonts.css";
import "@oncyber/game-ui/oncyber-ui.css";
import "./style.css";

const params = new URLSearchParams(location.search);
const canvas = document.querySelector("#stage");
const check = params.has("check") ? params.get("check") || "scenario" : "";
// Visits of the check that play no scenario: each asks its own questions.
const OWN_VISITS = [
    "avatars",
    "party",
    "results",
    "locomotion",
    "saved",
    "process",
];

// The figure's file is this release's own (public/models): the frame's
// origin is opaque, so the site's copy at /models/ is not ours to read.
THREE.DefaultLoadingManager.setURLModifier((url) =>
    url.startsWith("/models/") ? new URL(`.${url}`, document.baseURI).href : url
);

// Field health first, so a failure while loading is reported too.
const health = reportHealth();
// The party's room: everyone in it looks on their own, but the link keeps
// the trip read the way the page sends it.
const link = createPartyLink();
const page = connectPage({
    arrival: manifest.arrival,
    party: manifest.party,
    identityTimeoutMs: 1500,
});
// Safe areas, before hello: the page answers it with the insets.
const safeArea = watchSafeArea();
const stopHud = answerHudRequests(() => ({ hud: hudRects() }), {
    insets: () => safeArea.insets,
});
// Who is talking comes from the page; the game builds no chat or voice.
const voice = connectVoice(GAME_MESSAGE_PREFIX.slice(0, -1));
// The one sound output, before hello. Lowered while someone else talks.
const sound = connectGameAudio();
voice.onTalking((ids, self) => sound.setTalking(ids.length > (self ? 1 : 0)));
// Every way out asks the page to start the trip back; the page then asks
// for the last frame, which the game stages.
const departure = createDeparture({
    post: (kind, data) => page.post(kind, data),
    stage(reason) {
        if (!bridge.stageDeparture) throw new Error("NOT_READY");
        return bridge.stageDeparture(reason);
    },
});
let pausing = null;
page.on("departure", (reason) => {
    // Leaving wins over a pause: the last frame is drawn whatever held the game.
    for (const held of PAUSE_REASONS) pausing?.release(held);
    departure.receive("departure", { reason });
});
const loading = createLoading({ post: (kind, data) => page.post(kind, data) });
page.hello();

async function call(capability, operation) {
    if (capability === "travel" && operation === "lobby") {
        departure.leave();
        return true;
    }
    throw new Error("HOST_SERVICE_UNAVAILABLE");
}

async function start() {
    const bootStart = performance.now();
    const who = await page.identity();
    bridge.config = {
        embedded: page.embedded,
        check,
        forceWebGL: params.get("renderer") === "webgl",
    };
    bridge.leave = () => departure.leave();
    const graphics = {
        canvas,
        width: window.innerWidth,
        height: window.innerHeight,
        // These visits of the check are about rules, not pixels: draw
        // small (the machine that runs them may have no GPU).
        pixelRatio:
            ["party", "results", "locomotion"].includes(check) ||
            (check === "process" && !params.has("video"))
                ? 0.3
                : Math.min(window.devicePixelRatio || 1, 2),
    };
    const session = new RuntimeSession(createGame, {
        manifest: manifest.runtime,
        graphics,
        services: {
            identity: { id: "visitor", name: who.name || "You" },
            asset: () => Promise.reject(new Error("NO_ASSETS")),
            call,
        },
        sendUI() {},
        onProgress: (value, label) => loading.progress(value, label),
        audio: sound,
        now: () => performance.now(),
    });
    // The host owns the clock. It stops while a check plays its scenario.
    let alive = true,
        checking = false,
        last = performance.now();
    // One pause: a hidden tab, the page's menu, typing in chat. The lab is
    // looked at alone, so the session is suspended and restored.
    pausing = sessionPausing(session, {
        mode: () => "solo",
        onChange: () => {
            last = performance.now();
        },
        onError: (error) => console.error("[strand-hair]", error),
    });
    const stopPausing = bindPausing(pausing, { document, window });
    const keys = bindSessionKeys(session, {
        game: "strand-hair",
        prefix: GAME_MESSAGE_PREFIX,
        input: manifest.runtime.input,
        paused: () => pausing.hold("input"),
        resumed: () => pausing.release("input"),
    });
    // Touch stick, buttons and gamepad, from the same bindings.
    const controls = bindDeviceControls(session, manifest.runtime.input);
    // Dragging on the view turns round the figure: the declared lookX /
    // lookY, in hundreds of pixels. No binding of the runtime draws a drag.
    const live = new AbortController();
    let drag = null;
    const look = (action, pixels) => {
        try {
            session.delta(action, Math.max(-1, Math.min(1, pixels / 100)));
        } catch {
            /* not entered yet, or disposed */
        }
    };
    canvas.addEventListener(
        "pointerdown",
        (e) => (drag = { id: e.pointerId, x: e.clientX, y: e.clientY }),
        { signal: live.signal }
    );
    window.addEventListener(
        "pointermove",
        (e) => {
            if (drag?.id !== e.pointerId) return;
            look("lookX", -(e.clientX - drag.x));
            look("lookY", e.clientY - drag.y);
            drag.x = e.clientX;
            drag.y = e.clientY;
        },
        { signal: live.signal }
    );
    for (const type of ["pointerup", "pointercancel"])
        window.addEventListener(type, () => (drag = null), {
            signal: live.signal,
        });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault(), {
        signal: live.signal,
    });

    const tick = (now) => {
        if (!alive) return;
        requestAnimationFrame(tick);
        graphics.width = window.innerWidth;
        graphics.height = window.innerHeight;
        if (!checking)
            try {
                session.tick(Math.min(0.1, Math.max(0, now - last) / 1000));
            } catch (error) {
                console.error("[strand-hair]", error);
                health.stageFailed("update", error);
            }
        last = now;
    };
    requestAnimationFrame(tick);
    const frame = () =>
        new Promise((resolve) => requestAnimationFrame(resolve));

    // A resize draws at once, paused or not.
    const stopRedraw = redrawOnResize(
        loading,
        () => {
            graphics.width = window.innerWidth;
            graphics.height = window.innerHeight;
            bridge.redraw?.();
        },
        window
    );

    await health.stage("prepare", () => session.prepare());
    exposeInspect(() => ({ ...session.inspect(), hud: hudRects() }));
    // prepare() ends on a drawn frame: say so, then that the game can be
    // entered. (A tab opened in the background gets no animation frame.)
    await Promise.race([
        frame(),
        new Promise((resolve) => setTimeout(resolve, 1000)),
    ]);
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
                position: [0.6, 1.75, 1],
                target: [0, 1.65, 0],
                fov: 40,
                mode: "orbit",
            },
            party: [],
            arrival: visit.arrival,
            trip: visit.trip,
        })
    );
    page.on("party", (trip) => session.party(trip));
    // Two frames in the arrival framing, then hold still until the lobby
    // has revealed the game: the figure stands up in view.
    await frame();
    await frame();
    if (visit.arrival.from === "lobby" && !page.revealed)
        page.on("revealed", () => bridge.entered?.());
    else bridge.entered?.();
    page.arrivalReady();

    if (check && !OWN_VISITS.includes(check))
        postCheckReport(
            await runCheck({
                session,
                scenario,
                backend: session.inspect().backend ?? "webgl2",
                bootMs: performance.now() - bootStart,
                frame,
                pauseHostClock: (paused) => {
                    checking = paused;
                    last = performance.now();
                },
                // ?check=phone and ?check=gamepad press the real controls.
                act: deviceAct(session),
            })
        );

    const dispose = () => {
        if (!alive) return;
        alive = false;
        stopPausing();
        stopRedraw();
        stopHud();
        safeArea.dispose();
        keys.dispose();
        controls.dispose();
        live.abort();
        voice.dispose();
        link.dispose();
        sound.dispose();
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
