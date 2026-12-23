// The avatar stage of `pnpm games:check`: the rule in docs/games/avatar-kit.md,
// checked in a browser. It plays the page's part for a party of two (the
// game is opened with ?check=avatars&party=2) and asks the game what it sees
// through inspect():
//
//   arrival  after the page's `arrival` message, the frame the lobby reveals
//            contains the visitor's avatar: crouched, facing the camera,
//            hands empty. After `entered` it stands up.
//   others   the second player in the room is drawn, as their Oncyber avatar.
//   motion   the visitor's Oncyber avatar moves with the lobby's own clips,
//            which the check's page hands over as the site's does
//            (motion-page.mjs), not with clips of the game's own.
//   change   for a game that says `"avatars": { "change": true }`: the page
//            says the visitor chose another avatar (`avatar`, what its
//            picker sends), and the game wears it in place. The check's
//            page also answers a game's `avatar-picker` request with that
//            avatar, as if the visitor had picked it at once.
//   walk     in a walkable world, test the declared camera switch and the
//            jump poses the game actually sends other players.
//
// A game opts out of either in game.json, with a reason (see readAvatarRule).
// The harness answers in the form the game greeted in (docs/games/contract.md):
// a contract game gets the lobby's view and its party in `enter`, a build
// before it gets `party` and `arrival`.
//
//   GAMES_CHECK_QUERY   appended to the game's URL in this stage, e.g. "&webgl"
//                       for a game with a WebGL fallback on a machine whose
//                       headless WebGPU loses its device. Recorded in the report.
//   GAMES_CHECK_AVATAR  another avatar file to hand the game.
//   GAMES_CHECK_DEBUG   print the game's console.
// A game answers the inspect question with `answerInspect` from the avatar
// kit (games/kits/avatar/src/page.ts); facts come from `kit.inspect()`.
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { GAME_MESSAGE_PREFIX } from "../../games/runtime/src/contract.ts";
import { LOCOMOTION } from "../../games/kits/avatar/src/motion.ts";
import {
    arrivalProblems,
    changeProblems,
    enteredProblems,
    motionProblems,
    othersProblems,
    readAvatarRule,
} from "../../games/kits/avatar/src/facts.js";
import { MOTION_OFFER, motionHarness, serveMotion } from "./motion-page.mjs";
import { launchBrowser } from "./stages.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
// A small Oncyber avatar with no textures, served to the game as both players.
const FIXTURE =
    process.env.GAMES_CHECK_AVATAR ||
    join(root, "games/kits/avatar/test/fixtures/square.vrm");
const TYPES = {
    ".html": "text/html",
    ".js": "text/javascript",
    ".json": "application/json",
    ".jpg": "image/jpeg",
    ".png": "image/png",
    ".css": "text/css",
    ".wasm": "application/wasm",
    ".glb": "model/gltf-binary",
    ".vrm": "model/gltf-binary",
};

// The lobby's last third-person view: its camera four metres in front of an
// avatar turned 0.6 rad, so a game that ignores the avatar's turn fails.
const TURN = 0.6;
const VIEW = {
    cameraOffset: { x: -4 * Math.sin(TURN), y: 2, z: -4 * Math.cos(TURN) },
    cameraTargetOffset: { x: 0, y: 1.2, z: 0 },
    avatarRotation: TURN,
    avatarHeight: 1.8,
    fov: 50,
};

// The page's side of the bridge, for one visitor and one other player.
const harness = (
    id
) => `<!doctype html><meta charset="utf-8"><title>avatar check</title>
<style>html,body{margin:0;height:100%;background:#000}iframe{border:0;width:100%;height:100%}</style>
<iframe id="game" sandbox="allow-scripts allow-pointer-lock" referrerpolicy="no-referrer" src="/game-builds/${id}/index.html?check=avatars&party=2${
    process.env.GAMES_CHECK_QUERY || ""
}"></iframe>
<script>
const frame = document.getElementById("game");
const avatar = location.origin + "/__check/avatar.vrm";
const state = (window.__avatars = { prefix: "", ready: false, error: "", arrivalReady: false, pose: null, inspect: null, nonce: 0, pickerAsked: 0 });
// The avatar the page's picker would hand over: the same file at another
// address, so the game has to fetch and wear it anew.
const chosen = { avatarUrl: avatar + "?chosen", avatarId: "check-avatar-chosen", avatarName: "Check avatar" };
const post = (kind, data = {}) => frame.contentWindow.postMessage({ type: state.prefix + kind, ...data }, "*");
const other = { id: "check-2", name: "Player 2", pfp: "", avatarUrl: avatar + "?2" };
const party = { id: "check-party-2-avatars", size: 2, members: [other] };
// The same party as a contract game's enter() hears it, the room connected.
const trip = { ...party, room: "check-room", self: "check-1", arrived: [other] };
const contract = () => state.prefix === ${JSON.stringify(GAME_MESSAGE_PREFIX)};
${motionHarness}
addEventListener("message", (event) => {
    if (event.source !== frame.contentWindow) return;
    const type = event.data && event.data.type;
    if (typeof type !== "string") return;
    // The lobby's own clips, as the site's page hands them over.
    lobbyMotion(event, frame);
    if (type === "oncyber:inspect-result" && event.data.nonce === state.nonce) state.inspect = event.data.inspect;
    if (type.endsWith(":hello") && !state.prefix) {
        state.prefix = type.slice(0, -"hello".length);
        post("identity", { name: "Check", pfp: "", avatarUrl: avatar, ${MOTION_OFFER} });
        if (!contract()) post("party", { party });
    }
    if (!state.prefix || !type.startsWith(state.prefix)) return;
    const kind = type.slice(state.prefix.length);
    if (kind === "ready") state.ready = true;
    if (kind === "error") state.error = String(event.data.message || "error");
    if (kind === "arrival-ready") state.arrivalReady = true;
    // The page's picker, with a visitor who chooses at once.
    if (kind === "avatar-picker") {
        state.pickerAsked++;
        post("avatar", chosen);
    }
    if (kind === "pose" && [event.data.x, event.data.y, event.data.z, event.data.h].every(Number.isFinite)) {
        state.pose = event.data;
        // Keep transitions even when a slow browser skips several poses
        // between driver polls. Only record during the two key presses.
        const trial = state.jump;
        if (trial && trial.length < 32 && trial.at(-1) !== event.data.a)
            trial.push(event.data.a);
    }
});
// The party's room: this visitor's id, and the other player ten times a
// second, standing beside wherever the game says the visitor is.
window.__room = () => {
    post("self", { id: "check-1" });
    setInterval(() => {
        const at = state.pose || { x: 0, y: 0, z: 0, h: 0 };
        post("peers", { players: [{ id: "check-2", name: "Player 2", pfp: "", vrm: avatar + "?2", x: at.x + 1.2, y: at.y, z: at.z, h: at.h, a: 0, fresh: false, talking: true }] });
    }, 100);
};
window.__send = post;
window.__choose = () => post("avatar", chosen);
// The lobby's hand-over with its view, or (no view) a direct visit.
window.__arrive = (view) => {
    if (contract()) post("enter", { arrival: view ? { from: "lobby", view } : { from: "direct", view: null }, trip });
    else if (view) post("arrival", { view });
};
window.__ask = () => new Promise((done) => {
    state.inspect = null;
    const nonce = ++state.nonce;
    frame.contentWindow.postMessage({ type: "oncyber:inspect", nonce }, "*");
    const started = performance.now();
    const poll = () => (state.inspect || performance.now() - started > 2000 ? done(state.inspect) : setTimeout(poll, 25));
    poll();
});
</script>`;

export function serve(id, out) {
    const server = createServer((req, res) => {
        const url = new URL(req.url, "http://localhost");
        const send = (type, body) => {
            res.writeHead(200, {
                "content-type": type,
                "access-control-allow-origin": "*",
            });
            res.end(body);
        };
        if (url.pathname === "/") return send("text/html", harness(id));
        if (serveMotion(url, res)) return;
        if (url.pathname === "/__check/avatar.vrm")
            return send("model/gltf-binary", readFileSync(FIXTURE));
        const prefix = `/game-builds/${id}/`;
        const path = resolve(
            out,
            `.${decodeURIComponent(url.pathname.slice(prefix.length - 1))}`
        );
        if (
            !url.pathname.startsWith(prefix) ||
            !path.startsWith(out + sep) ||
            !existsSync(path) ||
            statSync(path).isDirectory()
        ) {
            res.writeHead(404);
            return res.end();
        }
        send(
            TYPES[extname(path)] ?? "application/octet-stream",
            readFileSync(path)
        );
    });
    return new Promise((done) =>
        server.listen(0, "127.0.0.1", () => done(server))
    );
}

// A match may bind these keys to unrelated actions. A world with custom
// locomotion can explicitly request the same jump check as the lobby.
export function walkingKeys(manifest) {
    if (manifest.format !== "world" || manifest.arrival?.walkable !== true)
        return {};
    const keyboard = (action) => {
        const keys = manifest.runtime?.input?.[action]?.keyboard;
        return Array.isArray(keys) ? keys[0] : keys;
    };
    const keys = {};
    if (keyboard("camera")) keys.camera = keyboard("camera");
    if (
        keyboard("jump") &&
        (manifest.avatars?.doubleJump === true ||
            (manifest.locomotion === "lobby" &&
                manifest.avatars?.motion !== "own"))
    )
        keys.jump = keyboard("jump");
    return keys;
}

// 3 = jump, 6 = falling fast. 5 must follow the second press, before
// landing. A game that sends 5 for the first jump should fail too.
export function sentDoubleJump(poses, second) {
    const first = poses.indexOf(3);
    const flip = poses.indexOf(5);
    return (
        first >= 0 &&
        first < second &&
        flip >= second &&
        poses.slice(first, flip).every((a) => a === 3 || a === 6)
    );
}

// Compare the kit's actual rig to this check page's pack. Old pages and
// stand-ins may have fewer clips. Older kits do not report the two fields.
export function idleProblems(manifest, { entered, motion }, offered) {
    if (
        manifest.format !== "world" ||
        manifest.arrival?.walkable !== true ||
        manifest.locomotion !== "lobby" ||
        manifest.avatars?.motion === "own"
    )
        return [];
    const standing = (f) =>
        f?.avatarArrival === "standing" &&
        f.avatarSelf === "vrm" &&
        f.avatarMotion === "page" &&
        !f.avatarEmote &&
        !f.seated &&
        !f.crouched &&
        (f.poseCode ?? 0) === 0 &&
        typeof f.avatarPlaying === "string" &&
        Array.isArray(f.avatarClips);
    const first = standing(entered) ? entered : null;
    const latest = standing(motion) ? motion : first;
    if (!latest) return [];
    if (!offered) {
        const file = join(root, "games/kits/avatar/motion/locomotion.json");
        if (!existsSync(file)) return [];
        offered = Object.keys(JSON.parse(readFileSync(file, "utf8")));
    }
    const missing = LOCOMOTION.filter(
        (name) =>
            name !== "WAVING" &&
            offered.includes(name) &&
            !latest.avatarClips.includes(name)
    );
    const problems = [];
    if (missing.length)
        problems.push(
            `the standing avatar is missing lobby clips: ${missing.join(", ")}`
        );
    // The first frame after the crouch uses the ready idle. By the time
    // peers load, several seconds may have passed and the rig can relax.
    const idle = ["IDLE_CC0", "IDLE", "IDLE_ONCYBER"].filter((name) =>
        offered.includes(name)
    );
    if (first && idle[0] === "IDLE_CC0" && first.avatarPlaying !== idle[0])
        problems.push(
            `the first standing idle should be IDLE_CC0, got ${
                first.avatarPlaying || "no clip"
            }`
        );
    else if (idle.length && !idle.includes(latest.avatarPlaying))
        problems.push(
            `expected a standing idle, got ${latest.avatarPlaying || "no clip"}`
        );
    return problems;
}

// The page holds the controls while fitting. Neither the sound output
// nor the default camera should be interrupted by an avatar change.
export function pickerProblems(before, after) {
    const issues = [];
    if (after?.audioSuspended && before?.audioSuspended === false)
        issues.push("the avatar picker suspended the soundtrack");
    if (before?.hostPhase === "entered" && after?.hostPhase === "suspended")
        issues.push("the avatar picker stopped the game clock");
    if (
        before?.walkingCamera &&
        after?.walkingCamera &&
        before.walkingCamera !== after.walkingCamera
    )
        issues.push("changing avatar switched the walking camera");
    return issues;
}

async function checkWalking(page, keys, until, facts, findings) {
    await page.focus("#game");
    if (keys.camera) {
        const view = () =>
            page.evaluate(async () => (await window.__ask())?.walkingCamera);
        const before = await view();
        const after = before === "follow" ? "first-person" : "follow";
        const views = [before];
        for (const wanted of [after, before]) {
            await page.keyboard.press(keys.camera);
            const actual = await until(
                async () => ((await view()) === wanted ? wanted : null),
                8000
            );
            views.push(actual);
            if (!actual) break;
        }
        facts.camera = { key: keys.camera, views };
        if (
            !["follow", "first-person"].includes(before) ||
            views[1] !== after ||
            views[2] !== before
        )
            findings.push({
                code: "AVATAR_CAMERA",
                message: `${keys.camera} must switch inspect().walkingCamera between "follow" and "first-person" and back`,
            });
    }
    if (keys.jump) {
        await page.evaluate(() => {
            window.__avatars.jump = [];
        });
        // Wait for a real launch, then let the game consume the key-up
        // before the second press. No fixed delay tied to the GPU speed.
        await page.keyboard.down(keys.jump);
        await page
            .waitForFunction(() => window.__avatars.jump.includes(3), null, {
                timeout: 8000,
            })
            .catch((error) => {
                if (error.name !== "TimeoutError") throw error;
            });
        await page.keyboard.up(keys.jump);
        const second = await page.evaluate(
            () =>
                new Promise((done) =>
                    requestAnimationFrame(() =>
                        requestAnimationFrame(() =>
                            done(window.__avatars.jump.length)
                        )
                    )
                )
        );
        await page.keyboard.press(keys.jump);
        const trial = () => page.evaluate(() => window.__avatars.jump);
        const poses =
            (await until(async () => {
                const codes = await trial();
                return codes.includes(5) || codes.includes(0, second)
                    ? codes
                    : null;
            }, 8000)) || (await trial());
        facts.jump = { key: keys.jump, poses, second };
        if (!sentDoubleJump(poses, second))
            findings.push({
                code: "AVATAR_DOUBLE_JUMP",
                message: `two presses of ${keys.jump} must send JUMP (a=3), then DOUBLE_JUMP (a=5) before landing; got [${poses}]. Pass the walker's jumpCount to avatar motion and send pose changes immediately`,
            });
    }
}

/**
 * Runs the stage for one game. `findings` block the check; `skipped` lists
 * what the game opted out of, with its reason.
 */
export async function avatarStage({
    id,
    manifest,
    source,
    out,
    chromium,
    headed = false,
    network = null,
}) {
    const rule = readAvatarRule(manifest);
    const findings = rule.problems.map((message) => ({
        code: "AVATAR_RULE",
        message,
    }));
    const skipped = [];
    if (rule.others === "other" && rule.why)
        skipped.push({ check: "others", why: rule.why });
    if (rule.arrival === "none" && rule.arrivalWhy)
        skipped.push({ check: "arrival", why: rule.arrivalWhy });
    if (rule.motion === "own" && rule.motionWhy)
        skipped.push({ check: "motion", why: rule.motionWhy });
    const wantOthers = rule.others === "avatar",
        wantArrival = rule.arrival === "pose",
        wantChange = rule.change,
        wantMotion = rule.motion === "lobby";
    const keys = walkingKeys(manifest);
    const done = (extra = {}) => ({
        status: findings.length ? "failed" : "passed",
        party: 2,
        findings,
        skipped,
        ...extra,
    });
    if (
        findings.length ||
        (!wantOthers &&
            !wantArrival &&
            !wantChange &&
            !keys.jump &&
            !keys.camera)
    )
        return done();

    const server = await serve(id, out);
    const browser = await launchBrowser(chromium, {
        headless: !headed,
        args: ["--enable-unsafe-webgpu", "--ignore-gpu-blocklist"],
    });
    // The game's files under its declared network policy (networkCheck.mjs).
    network?.guard(server);
    network?.patrol(browser);
    const facts = {};
    const started = Date.now();
    let deviceLost = false;
    try {
        const page = await browser.newPage({
            viewport: { width: 1280, height: 720 },
        });
        page.on("console", (m) => {
            if (/device (was )?(lost|destroyed)/i.test(m.text()))
                deviceLost = true;
            if (process.env.GAMES_CHECK_DEBUG)
                console.log(
                    `  [${id} +${Date.now() - started} ms] ${m.type()}: ${m
                        .text()
                        .slice(0, 300)}`
                );
        });
        await page.goto(`http://127.0.0.1:${server.address().port}/`);
        const read = () => page.evaluate(() => ({ ...window.__avatars }));
        const until = async (test, ms) => {
            const deadline = Date.now() + ms;
            let value;
            while (!(value = await test()) && Date.now() < deadline)
                await page.waitForTimeout(100);
            return value;
        };
        const booted = await until(async () => {
            const s = await read();
            return s.ready || s.error ? s : null;
        }, 120_000);
        if (!booted?.ready) {
            findings.push({
                code: "AVATAR_BOOT",
                message: booted?.error || "the game never said ready",
            });
            return done();
        }
        // A game may be busy compiling for its first seconds; ask a few times.
        if (!(await until(() => page.evaluate(() => window.__ask()), 10_000))) {
            findings.push({
                code: "AVATAR_INSPECT",
                message:
                    "the game does not answer the inspect question; call answerInspect(inspect) from the avatar kit",
            });
            return done();
        }
        mkdirSync(join(source, ".check"), { recursive: true });
        await page.evaluate(() => window.__room());
        if (wantArrival) {
            // The lobby's hand-over: its view, then the reveal once the game
            // has framed the visitor (the page waits 1.5 s at most).
            await page.evaluate((view) => window.__arrive(view), VIEW);
            await until(async () => (await read()).arrivalReady, 1500);
            await page.waitForTimeout(150);
            facts.arrival = await page.evaluate(() => window.__ask());
            await page.screenshot({
                path: join(source, ".check/avatar-arrival.png"),
            });
            for (const message of arrivalProblems(facts.arrival))
                findings.push({ code: "AVATAR_ARRIVAL", message });
            await page.evaluate(() => window.__send("entered"));
            // The rise is 0.7 s of game time; a slow headless frame rate stretches it.
            facts.entered = await until(async () => {
                const f = await page.evaluate(() => window.__ask());
                return enteredProblems(f).length ? null : f;
            }, 20_000);
            if (!facts.entered) {
                facts.entered = await page.evaluate(() => window.__ask());
                for (const message of enteredProblems(facts.entered))
                    findings.push({ code: "AVATAR_ENTERED", message });
            }
        } else
            await page.evaluate(() => {
                window.__arrive(null);
                window.__send("entered");
            });
        if (wantOthers) {
            // Avatars load after the room names them.
            facts.others = await until(async () => {
                const f = await page.evaluate(() => window.__ask());
                return othersProblems(f, 1, 1, 1).length ? null : f;
            }, 30_000);
            if (!facts.others) {
                facts.others = await page.evaluate(() => window.__ask());
                for (const message of othersProblems(facts.others, 1, 1, 1))
                    findings.push({ code: "AVATAR_OTHERS", message });
            }
            await page.waitForTimeout(300);
            await page.screenshot({
                path: join(source, ".check/avatar-party.png"),
            });
        }
        if (wantMotion) {
            // The page offered the lobby's clips with the identity: a
            // visitor drawn as their Oncyber avatar moves with them.
            facts.motion = await until(async () => {
                const f = await page.evaluate(() => window.__ask());
                return motionProblems(f).length ? null : f;
            }, 15_000);
            if (!facts.motion) {
                facts.motion = await page.evaluate(() => window.__ask());
                for (const message of motionProblems(facts.motion))
                    findings.push({ code: "AVATAR_MOTION", message });
            }
            if (wantArrival)
                for (const message of idleProblems(manifest, facts))
                    findings.push({ code: "AVATAR_IDLE", message });
        }
        if (wantChange) {
            // The visitor chooses another avatar in the page's picker: the
            // game wears it in place, without starting again.
            const before = await page.evaluate(() => window.__ask());
            await page.evaluate(() => {
                window.__send("input", { paused: true, reason: "avatar" });
                window.__choose();
            });
            facts.change = await until(async () => {
                const f = await page.evaluate(() => window.__ask());
                return changeProblems(before, f).length ? null : f;
            }, 30_000);
            if (!facts.change) {
                facts.change = await page.evaluate(() => window.__ask());
                for (const message of changeProblems(before, facts.change))
                    findings.push({ code: "AVATAR_CHANGE", message });
            }
            for (const message of pickerProblems(before, facts.change))
                findings.push({ code: "AVATAR_CHANGE", message });
            await page.waitForTimeout(300);
            await page.screenshot({
                path: join(source, ".check/avatar-changed.png"),
            });
            await page.evaluate(() =>
                window.__send("input", { paused: false, reason: "" })
            );
        }
        if (keys.jump || keys.camera)
            await checkWalking(page, keys, until, facts, findings);
    } finally {
        await browser.close();
        server.close();
    }
    // Nothing is drawn once the graphics device is gone: say so, not just "0 drawn".
    if (deviceLost && findings.length)
        findings.push({
            code: "AVATAR_GPU_LOST",
            message:
                "the game lost its graphics device in this browser, so nothing was drawn; use PW_CHANNEL=chrome (a real GPU), or GAMES_CHECK_QUERY for the game's fallback renderer",
        });
    return done({
        ms: Date.now() - started,
        ...(process.env.GAMES_CHECK_QUERY
            ? { query: process.env.GAMES_CHECK_QUERY }
            : {}),
        facts,
    });
}
