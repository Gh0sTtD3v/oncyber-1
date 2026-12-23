// The safe-area stage of `pnpm games:check` (see docs/games/safe-area.md).
//
// Opens the game under stand-ins for what the Oncyber page floats over it
// (the social controls where the catalog puts them, and the party chat the
// lobby keeps on screen), at a desktop and two phone viewport sizes. For
// each size it measures the overlays, sends the game the same insets the
// real page would (frontend/features/games/contract/safeArea.ts), in the form the
// game greeted in (docs/games/contract.md), asks the game where
// its HUD is (`inspect().hud`, through "oncyber:hud-request") and fails when a
// HUD rectangle shares pixels with an overlay.
//
// A game that never answers is reported as "unreported", which doesn't fail
// the check: it hasn't adopted the safe area yet.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { GAME_MESSAGE_PREFIX } from "../../games/runtime/src/contract.ts";

export const SAFE_AREA_VIEWPORTS = [
    { name: "desktop", width: 1280, height: 720, touch: false },
    { name: "phone", width: 390, height: 844, touch: true },
    { name: "phone-landscape", width: 844, height: 390, touch: true },
];

/**
 * The stand-in page. The overlays copy the placement and box of the real
 * game page's chrome, measured on GamePage.tsx at each size: the header
 * (back, the game's name, the Oncyber mark, sign-in), the dock (avatar,
 * sound, Search worlds, More), plus the party chat
 * the lobby keeps on screen over a game a party travelled to. Keep them in
 * step with the real page: its screenshot is how the game will look there.
 */
export function safeAreaHarness(id, title = id) {
    const name = String(title).replace(/[<>&"]/g, "");
    const round =
        "display:grid;place-items:center;width:40px;height:40px;border-radius:999px;background:rgba(20,22,28,0.62);backdrop-filter:blur(18px)";
    return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>safe area</title>
<style>
html,body{margin:0;height:100%;background:#000}
main{position:fixed;inset:0;color:#fff;font:500 14px/1 system-ui,sans-serif}
iframe{border:0;width:100%;height:100%;display:block}
#header{position:absolute;top:0;left:24px;right:24px;height:88px;display:flex;align-items:center;justify-content:center}
#place{position:absolute;left:0;top:24px;height:40px;width:129px;display:flex;align-items:center;gap:12px;white-space:nowrap}
#place i{${round};border-radius:12px;font-style:normal}
#mark{letter-spacing:0.3em;font-weight:600;font-size:15px}
#signin{position:absolute;right:0;top:24px;height:40px;padding:0 16px;display:flex;align-items:center;border-radius:12px;background:#1f55ff}
#dock{position:absolute;left:50%;bottom:20px;transform:translateX(-50%);width:184px;height:40px;display:flex;justify-content:space-between}
#dock span{${round}}
#party-chat{position:absolute;z-index:21;left:24px;bottom:max(20px,calc(env(safe-area-inset-bottom) + 8px));width:340px;max-width:calc(100% - 32px);font:14px system-ui,sans-serif}
#party-chat button{display:flex;align-items:center;gap:8px;padding:8px 11px;background:#17191ee8;border:1px solid #ffffff15;border-radius:11px;font-size:12px;margin:5px 0;color:inherit}
@media (max-width:550px){
#header{left:10px;right:10px}
#place{top:22px;height:36px;width:110px}
#mark{letter-spacing:0;font-size:0}#mark::before{content:"oo";font-size:22px;font-weight:800}
#dock{left:16px;right:16px;width:auto;transform:none;height:50px}
#dock span{width:50px;height:50px}
#party-chat{display:none}
}
</style>
<main>
<iframe id="game" sandbox="allow-scripts allow-pointer-lock" referrerpolicy="no-referrer" allow="gamepad" src="/game-builds/${id}/index.html"></iframe>
<header id="header" data-game-overlay="header" data-game-overlay-edge="top"><div id="place" data-game-overlay="place" data-game-overlay-edge="top"><i>&larr;</i><span>${name}</span></div><span id="mark">ONCYBER</span><span id="signin">Sign in &rarr;</span></header>
<div id="dock" data-game-overlay="dock" data-game-overlay-edge="bottom"><span>&#9786;</span><span>&#9834;</span><span>&#9906;</span><span>&middot;&middot;&middot;</span></div>
<div id="party-chat" data-game-overlay="party-chat"><button>Your parties</button></div>
</main>
<script>
const frame = document.getElementById("game");
window.__hud = {};
addEventListener("message", (event) => {
    if (event.source !== frame.contentWindow) return;
    const type = event.data && event.data.type;
    if (typeof type !== "string") return;
    if (type === "oncyber:hud-report") window.__hud[event.data.request] = event.data;
    if (type.endsWith(":hello")) {
        // The game is answered in the form it greeted in: oncyber:game:<kind>
        // from a contract game, <id>:<kind> from a build before it.
        const prefix = (window.__prefix = type.slice(0, -"hello".length));
        frame.contentWindow.postMessage({ type: prefix + "identity", name: "Check", pfp: "", avatarUrl: "" }, "*");
        // A contract game waits for its visit: a direct one, alone.
        if (prefix === ${JSON.stringify(GAME_MESSAGE_PREFIX)})
            frame.contentWindow.postMessage({ type: prefix + "enter", arrival: { from: "direct", view: null }, trip: null }, "*");
    }
    if (type.endsWith(":ready")) {
        window.__ready = true;
        frame.contentWindow.postMessage({ type: type.slice(0, -"ready".length) + "entered" }, "*");
    }
    if (type.endsWith(":error")) window.__gameError = String(event.data.message || "error");
});
</script>`;
}

/** Overlay boxes relative to the game frame, as the real page measures them. */
const measure = (page) =>
    page.evaluate(() => {
        const box = document.getElementById("game").getBoundingClientRect();
        const round = (n) => Math.round(n * 10) / 10;
        return {
            width: Math.round(box.width),
            height: Math.round(box.height),
            overlays: [...document.querySelectorAll("[data-game-overlay]")].map(
                (element) => {
                    const rect = element.getBoundingClientRect();
                    const edge = element.getAttribute("data-game-overlay-edge");
                    return {
                        ...(edge ? { edge } : {}),
                        id: element.getAttribute("data-game-overlay"),
                        x: round(rect.left - box.left),
                        y: round(rect.top - box.top),
                        width: round(rect.width),
                        height: round(rect.height),
                    };
                }
            ),
        };
    });

/** Sends the insets, then asks for the HUD until the game answers or `waitMs` passes. */
async function askGame(page, id, area, request, waitMs) {
    const deadline = Date.now() + waitMs;
    for (;;) {
        const report = await page.evaluate(
            ({ id, area, request }) => {
                const target = document.getElementById("game").contentWindow;
                target.postMessage(
                    {
                        type: `${window.__prefix ?? `${id}:`}safe-area`,
                        ...area,
                    },
                    "*"
                );
                target.postMessage(
                    { type: "oncyber:hud-request", request },
                    "*"
                );
                return new Promise((resolve) =>
                    setTimeout(
                        () => resolve(window.__hud[request] ?? null),
                        250
                    )
                );
            },
            { id, area, request }
        );
        if (report || Date.now() > deadline) return report;
    }
}

export async function checkSafeArea({ browser, origin, id, title, shots }) {
    const { computeSafeInsets } = await import(
        "../../frontend/features/games/contract/safeArea.ts"
    );
    const {
        findHudOverlaps,
        outsideSafeArea,
        readHudRects,
        readSafeInsets,
        sameInsets,
    } = await import("../../games/runtime/src/safe-area.ts");
    const html = safeAreaHarness(id, title);
    const url = `${origin}/__safe-area`;
    const viewports = [];
    const findings = [];
    let answered = false;
    // One boot per kind of device; the phone is then turned on its side,
    // which is also a resize the game has to follow.
    for (const touch of [false, true]) {
        const sizes = SAFE_AREA_VIEWPORTS.filter((v) => v.touch === touch);
        const context = await browser.newContext({
            viewport: { width: sizes[0].width, height: sizes[0].height },
            hasTouch: touch,
            isMobile: touch,
        });
        try {
            const page = await context.newPage();
            await page.route(url, (route) =>
                route.fulfill({ contentType: "text/html", body: html })
            );
            await page.goto(url);
            const booted = await page
                .waitForFunction(
                    () => window.__ready || window.__gameError,
                    null,
                    { timeout: 120_000 }
                )
                .then(
                    () => page.evaluate(() => !window.__gameError),
                    () => false
                );
            if (!booted) {
                findings.push({
                    code: "SAFE_AREA_BOOT",
                    message: `the game did not get ready under the page's overlays (${sizes[0].name})`,
                });
                continue;
            }
            for (const [index, size] of sizes.entries()) {
                if (index)
                    await page.setViewportSize({
                        width: size.width,
                        height: size.height,
                    });
                // Let the game lay out (and finish entrance animations).
                await page.waitForTimeout(1200);
                const { width, height, overlays } = await measure(page);
                const insets = computeSafeInsets(width, height, overlays);
                // The first question waits for a game that is still wiring up.
                const report = await askGame(
                    page,
                    id,
                    { insets, width, height },
                    `${size.name}-${Date.now()}`,
                    answered || index ? 3000 : 8000
                );
                mkdirSync(shots, { recursive: true });
                await page.screenshot({
                    path: join(shots, `safe-area-${size.name}.png`),
                });
                // How the game looks on Oncyber: inside the page's header
                // and dock, as a visitor sees it.
                if (size.name === "desktop" || size.name === "phone")
                    await page.screenshot({
                        path: join(
                            shots,
                            size.name === "desktop"
                                ? "in-page.png"
                                : "in-page-phone.png"
                        ),
                    });
                if (!report) {
                    viewports.push({
                        name: size.name,
                        width,
                        height,
                        insets,
                        overlays,
                        hud: null,
                        overlaps: [],
                        outside: [],
                    });
                    continue;
                }
                answered = true;
                const hud = readHudRects(report.hud);
                const overlaps = findHudOverlaps(hud, overlays);
                const held = readSafeInsets(report.insets);
                viewports.push({
                    name: size.name,
                    width,
                    height,
                    insets,
                    overlays,
                    hud,
                    overlaps,
                    outside: outsideSafeArea(hud, insets, width, height),
                });
                for (const o of overlaps)
                    findings.push({
                        code: "SAFE_AREA_OVERLAP",
                        message: `${size.name} ${width}x${height}: "${o.hud}" is under the page's ${o.overlay} (${o.area} px² shared)`,
                    });
                if (!held || !sameInsets(held, insets))
                    findings.push({
                        code: "SAFE_AREA_IGNORED",
                        message: `${
                            size.name
                        } ${width}x${height}: the game holds insets ${JSON.stringify(
                            held
                        )}, the page sent ${JSON.stringify(insets)}`,
                    });
                if (!hud.length)
                    findings.push({
                        code: "SAFE_AREA_EMPTY",
                        message: `${size.name} ${width}x${height}: inspect().hud lists no rectangles`,
                    });
            }
        } finally {
            await context.close();
        }
    }
    const status = findings.length
        ? "failed"
        : answered
        ? "passed"
        : "unreported";
    return { status, viewports, findings };
}

/** One line per viewport for the console. */
export function describeSafeArea(result) {
    if (!result) return [];
    if (result.status === "skipped")
        return [`safe area: skipped (${result.reason})`];
    if (result.status === "unreported")
        return [
            "safe area: the game doesn't report its HUD (inspect().hud); see docs/games/safe-area.md",
        ];
    return result.viewports.map((v) => {
        const i = v.insets;
        return `safe area ${v.name} ${v.width}x${v.height}: insets ${i.top}/${
            i.right
        }/${i.bottom}/${i.left}, ${v.hud?.length ?? 0} HUD boxes, ${
            v.overlaps.length
        } under an overlay`;
    });
}
