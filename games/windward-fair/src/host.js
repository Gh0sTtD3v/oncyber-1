import { GAME_MESSAGE_PREFIX, RuntimeSession } from "@oncyber/game-runtime";
import { connectGameAudio } from "@oncyber/game-runtime/audio-browser";
import { connectAvatar } from "@oncyber/game-runtime/avatar";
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
import { createResults } from "@oncyber/game-runtime/results";
import {
    answerHudRequests,
    hudRects,
    watchSafeArea,
} from "@oncyber/game-runtime/safe-area";
import { connectVoice } from "@oncyber/game-runtime/voice";
import { answerInspect, pageAvatarService } from "@oncyber/avatar-kit/page";
import manifest from "../game.json";
import scenario from "../scenario.json";
import createGame, { bridge } from "./game.js";

const params = new URLSearchParams(location.search);
const check = params.has("check") ? params.get("check") || "scenario" : "";
const separateChecks = new Set([
    "avatars",
    "party",
    "results",
    "locomotion",
    "saved",
    "process",
]);
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
const health = reportHealth();
// The party link processes the roster before the lifecycle receives the same trip.
const link = createPartyLink();
const page = connectPage({
    arrival: manifest.arrival,
    party: manifest.party,
    identityTimeoutMs: 1500,
});
const avatarService = pageAvatarService();
const avatarPicker = connectAvatar();
const voice = connectVoice(GAME_MESSAGE_PREFIX.slice(0, -1));
const sound = connectGameAudio();
const safeArea = watchSafeArea();
const stopHud = answerHudRequests(() => ({ hud: hudRects() }), {
    insets: () => safeArea.insets,
});
const loading = createLoading({ post: (kind, data) => page.post(kind, data) });
const results = createResults((result) => page.post("result", { result }));
const cleanups = [];
let session, identity, pausing;
let alive = true,
    checking = false,
    holdingArrival = false,
    departing = false;
let frameId = 0,
    last = performance.now(),
    peers = [];

function deliverPeers() {
    bridge.peers?.(
        peers.map((peer) => ({
            ...peer,
            talking: peer.talking || voice.isTalking(peer.id),
        }))
    );
}
page.on("peers", (players) => {
    peers = players;
    for (const peer of peers) {
        avatarService.vouch(peer.vrm);
        avatarService.vouch(peer.avatarUrl);
    }
    deliverPeers();
});
voice.onTalking((ids, self) => {
    sound.setTalking(ids.length > (self ? 1 : 0));
    deliverPeers();
});
link.on("roster", (roster) => {
    for (const member of roster.members) avatarService.vouch(member.avatarUrl);
});
page.on("self", (id) => bridge.onSelf?.(id));
page.on("net", (event) => bridge.onNet?.(event));
avatarPicker.on((chosen) => {
    avatarService.vouch(chosen.url);
    if (identity) identity.avatar = chosen.url;
    bridge.wear?.(chosen.url);
});

const departure = createDeparture({
    post: (kind, data) => page.post(kind, data),
    stage: (reason) => {
        if (!bridge.stageDeparture) throw new Error("DEPARTURE_NOT_READY");
        return bridge.stageDeparture(reason);
    },
});
page.on("departure", (reason) => {
    departing = true;
    for (const reasonHeld of PAUSE_REASONS) pausing?.release(reasonHeld);
    departure.receive("departure", { reason });
});

async function call(capability, operation, value) {
    if (capability === "results") {
        if (operation === "begin") return results.begin(value?.match);
        if (operation === "report") return results.report(value).match;
        if (operation === "abandon") {
            results.abandon();
            return true;
        }
    }
    if (capability === "travel" && operation === "lobby") {
        departure.leave();
        return true;
    }
    throw new Error("HOST_SERVICE_UNAVAILABLE");
}

function dispose() {
    if (!alive) return;
    alive = false;
    cancelAnimationFrame(frameId);
    window.removeEventListener("pagehide", dispose);
    for (const cleanup of cleanups.reverse()) cleanup();
    stopHud();
    safeArea.dispose();
    voice.dispose();
    avatarPicker.dispose();
    link.dispose();
    page.dispose();
    void Promise.resolve(session?.dispose()).finally(() => {
        sound.dispose();
        health.dispose();
    });
}
page.on("dispose", dispose);
window.addEventListener("pagehide", dispose, { once: true });
page.hello();

async function start() {
    const bootStart = performance.now();
    const who = await page.identity();
    if (!alive) return;
    identity = {
        id: page.selfId || "self",
        name: who.name || "You",
        pfp: who.pfp,
        avatar: who.avatarUrl || "",
    };
    avatarService.vouch(identity.avatar);
    Object.assign(bridge, {
        link,
        selfId: () => page.selfId || link.roster.self || "self",
        net: (packet) => page.net(packet),
        pose: (pose) => page.pose(pose),
        changeAvatar: avatarPicker.available
            ? () => avatarPicker.ask()
            : undefined,
        config: {
            embedded: page.embedded,
            autoplay: params.has("autoplay"),
            round: Math.min(600, Math.max(0, Number(params.get("round")) || 0)),
            game: params.get("game") || "ribbon",
            check,
        },
    });

    const graphics = {
        canvas: document.querySelector("#stage"),
        width: innerWidth,
        height: innerHeight,
        pixelRatio:
            ["party", "results", "locomotion"].includes(check) ||
            (check === "process" && !params.has("video"))
                ? 0.4
                : Math.min(devicePixelRatio || 1, 1.75),
    };
    session = new RuntimeSession(createGame, {
        manifest: manifest.runtime,
        graphics,
        services: {
            identity,
            call,
            avatar: avatarService.avatar,
            asset: () => Promise.reject(new Error("NO_ASSETS")),
        },
        sendUI() {},
        onProgress: (value, label) => loading.progress(value, label),
        audio: sound,
        now: () => performance.now(),
    });
    pausing = sessionPausing(session, {
        mode: () => (departing || bridge.versus?.() ? "multiplayer" : "solo"),
        away: (away) => bridge.away?.(away),
        onChange: () => {
            last = performance.now();
        },
        onError: (error) => health.stageFailed("update", error),
    });
    const stopPausing = bindPausing(pausing, { document, window });
    const keys = bindSessionKeys(session, {
        game: "windward-fair",
        prefix: GAME_MESSAGE_PREFIX,
        input: manifest.runtime.input,
        paused: () => {
            if (bridge.soloMatch?.()) pausing.hold("input");
        },
        resumed: () => pausing.release("input"),
    });
    const devices = bindDeviceControls(session, manifest.runtime.input);
    const size = () => {
        graphics.width = innerWidth;
        graphics.height = innerHeight;
    };
    const stopRedraw = redrawOnResize(
        loading,
        () => {
            size();
            bridge.redraw?.();
        },
        window
    );
    cleanups.push(
        () => keys.dispose(),
        () => devices.dispose(),
        stopRedraw,
        stopPausing
    );
    await health.stage("prepare", () => session.prepare());
    if (!alive) return;
    const inspect = () => ({
        ...session.inspect(),
        ...results.inspect(),
        hud: hudRects(),
    });
    exposeInspect(inspect);
    cleanups.push(answerInspect(inspect));
    loading.firstFrame({ width: graphics.width, height: graphics.height });
    page.ready();
    const visit = await page.enterData();
    if (!alive) return;
    const at = [0, 0, 3];
    await health.stage("enter", () =>
        session.enter({
            avatar: { id: identity.id, position: at, rotation: [0, 0, 0, 1] },
            camera: {
                position: [0, 2, 8],
                target: [0, 1.05, 3],
                fov: visit.arrival.view?.fov ?? 58,
                mode: "third-person",
            },
            party: [],
            arrival: visit.arrival,
            trip: visit.trip,
        })
    );
    if (!alive) return;
    deliverPeers();
    if (JSON.stringify(page.trip) !== JSON.stringify(visit.trip))
        session.party(page.trip);
    page.on("party", (trip) => session.party(trip));
    holdingArrival = visit.arrival.from === "lobby" && !page.revealed;
    const reveal = () => {
        holdingArrival = false;
        last = performance.now();
        bridge.entered?.();
    };
    if (holdingArrival) page.on("revealed", reveal);
    else reveal();
    const tick = (now) => {
        if (!alive) return;
        size();
        // The pause helper separately advances hidden multiplayer sessions.
        if (!checking && !holdingArrival && !document.hidden) {
            try {
                session.tick(Math.max(0, now - last) / 1000);
            } catch (error) {
                health.stageFailed("update", error);
                throw error;
            }
        }
        last = now;
        frameId = requestAnimationFrame(tick);
    };
    last = performance.now();
    frameId = requestAnimationFrame(tick);
    await frame();
    if (!alive) return;
    bridge.redraw?.();
    await frame();
    if (!alive) return;
    page.arrivalReady();

    if (check && !separateChecks.has(check)) {
        postCheckReport(
            await runCheck({
                session,
                scenario,
                backend: "webgl2",
                bootMs: performance.now() - bootStart,
                frame,
                pauseHostClock: (paused) => {
                    checking = paused;
                    last = performance.now();
                },
                act: deviceAct(session),
            })
        );
    }
}

start().catch((error) => {
    if (!alive) return;
    console.error(error);
    page.fail(error?.message ?? "Windward Fair could not start.");
    const notice = document.querySelector("#boot-error");
    notice.hidden = false;
    notice.textContent =
        "Windward Fair could not start. Reload the game to try again.";
    dispose();
});
