import {
    counters,
    gpuBytes,
    gpuIdle,
    instrumentWebGPU,
    resetCounters,
    summary,
} from "./harness";
import type { BenchOptions, CreateScene } from "./scene";

instrumentWebGPU();

const params = new URLSearchParams(location.search);
const panel = document.getElementById("panel")!;
const results = document.getElementById("results")!;
const status = document.getElementById("status")!;
const pageStart = performance.now();

const AVATARS: Record<string, string> = {
    light: "avatar-light.glb",
    heavy: "avatar-heavy.glb",
};
interface Case {
    engine: "three" | "pixi";
    mode: "skinned" | "baked";
    count: number;
    avatar: "light" | "heavy";
}

const RAF_FRAMES = Number(params.get("frames")) || 300;
const WARMUP_FRAMES = 90;
const COST_FRAMES = params.has("cost") ? Number(params.get("cost")) : 120;

const nextFrame = () =>
    new Promise<number>((resolve) => requestAnimationFrame(resolve));
const fmt = (v: number, digits = 2) =>
    Number.isFinite(v) ? v.toFixed(digits) : "—";
const mb = (v: number) => `${(v / 1048576).toFixed(1)} MB`;
const loadedModules = new Set<string>();

async function run(c: Case) {
    const marks: Record<string, number> = { start: performance.now() };
    const mark = (name: string) => (marks[name] = performance.now());
    const canvas = document.createElement("canvas");
    canvas.className = "view";
    document.body.prepend(canvas);
    const options: BenchOptions = {
        count: c.count,
        avatarUrl: AVATARS[c.avatar],
        mode: c.mode,
        shadows: params.get("shadows") === "1",
        pixelRatio:
            Number(params.get("dpr")) ||
            Math.min(window.devicePixelRatio || 1, 2),
        width: window.innerWidth,
        height: window.innerHeight,
        webgl: params.get("renderer") === "webgl",
    };
    canvas.style.width = `${options.width}px`;
    canvas.style.height = `${options.height}px`;
    const firstLoad = !loadedModules.has(c.engine);
    const module: { createScene: CreateScene } =
        c.engine === "pixi" ? await import("./pixi") : await import("./three");
    loadedModules.add(c.engine);
    mark("engine-loaded");
    const scene = await module.createScene(canvas, options, mark);
    try {
        const start = performance.now();
        let last = start;
        for (let i = 0; i < WARMUP_FRAMES; i++) {
            const now = await nextFrame();
            scene.frame(
                (now - start) / 1000,
                Math.min(0.1, (now - last) / 1000),
            );
            last = now;
            if (i === 0) {
                await gpuIdle();
                mark("first-frame");
            }
        }
        // 1. Paced by the display, as a visitor sees it.
        const intervals: number[] = [];
        const cpu: number[] = [];
        let previous = await nextFrame();
        for (let i = 0; i < RAF_FRAMES; i++) {
            const now = await nextFrame();
            intervals.push(now - previous);
            const t0 = performance.now();
            scene.frame((now - start) / 1000, (now - previous) / 1000);
            cpu.push(performance.now() - t0);
            previous = now;
        }
        // 2. One frame's whole cost, script plus GPU, not paced by the display.
        const cost: number[] = [];
        let t = (performance.now() - start) / 1000;
        for (let i = 0; i < COST_FRAMES; i++) {
            const t0 = performance.now();
            scene.frame(t, 1 / 60);
            await gpuIdle();
            cost.push(performance.now() - t0);
            t += 1 / 60;
        }
        // 3. What one frame sends to the GPU.
        resetCounters();
        scene.frame(t, 1 / 60);
        const perFrame = { ...counters };
        await gpuIdle();
        const memory = (performance as any).memory;
        const since = (name: string) => marks[name] - marks.start;
        return {
            ...c,
            backend: scene.backend,
            pixelRatio: options.pixelRatio,
            size: `${options.width}x${options.height}`,
            userAgent: navigator.userAgent,
            load: {
                engineModule: firstLoad ? since("engine-loaded") : null,
                rendererReady: since("renderer-ready"),
                avatarParsed: since("avatar-parsed"),
                crowdBuilt: since("crowd-built"),
                compiled: since("compiled"),
                firstFrame: since("first-frame"),
            },
            fps: 1000 / summary(intervals).mean,
            intervalMs: summary(intervals),
            cpuMs: summary(cpu),
            frameCostMs: summary(cost),
            perFrame,
            engineStats: scene.engineStats?.(),
            triangles: scene.triangles,
            gpuMemory: gpuBytes(),
            jsHeap: memory ? memory.usedJSHeapSize : null,
        };
    } finally {
        scene.dispose();
        canvas.remove();
    }
}

function row(r: any) {
    if (r.error)
        return `<tr><td>${r.engine}</td><td>${r.mode}</td><td>${r.avatar}</td><td>${r.count}</td><td colspan="8" class="err">${r.error}</td></tr>`;
    return `<tr><td>${r.engine === "pixi" ? "PixiJS 3D" : "three.js"}${r.backend === "webgl2" ? " (WebGL2)" : ""}</td><td>${r.mode}</td><td>${r.avatar}</td><td>${r.count}</td>
<td>${fmt(r.fps, 0)}</td><td>${fmt(r.intervalMs.p95, 1)}</td><td>${fmt(r.cpuMs.p50)}</td><td>${fmt(r.cpuMs.p95)}</td><td>${fmt(r.frameCostMs.p50)}</td>
<td>${r.perFrame.draws}</td><td>${fmt(r.load.firstFrame, 0)}</td><td>${r.jsHeap ? mb(r.jsHeap) : "—"}</td></tr>`;
}
const HEAD = `<tr><th>engine</th><th>mode</th><th>avatar</th><th>avatars</th><th>fps</th><th>frame p95 ms</th><th>JS p50 ms</th><th>JS p95 ms</th><th>full frame ms</th><th>draws</th><th>ready ms</th><th>JS heap</th></tr>`;
const all: any[] = [];
function render() {
    results.innerHTML = all.length
        ? `<div class="scroll"><table>${HEAD}${all.map(row).join("")}</table></div>
<p class="note">fps and frame p95: paced by the display. JS: script time per frame (animation + scene update + command encoding). Full frame: script plus GPU until the GPU finishes, not paced, so lower is better. Draws: draw commands sent per frame.</p>
<button id="copy">Copy results as JSON</button>`
        : "";
    document.getElementById("copy")?.addEventListener("click", async () => {
        const text = JSON.stringify(all);
        try {
            await navigator.clipboard.writeText(text);
            status.textContent = "Copied.";
        } catch {
            status.textContent = "Copy failed; the JSON is in the console.";
            console.log(text);
        }
    });
    (window as any).__results = all;
}

async function runCases(cases: Case[]) {
    for (const button of panel.querySelectorAll("button"))
        (button as HTMLButtonElement).disabled = true;
    panel.classList.add("running");
    for (const [i, c] of cases.entries()) {
        status.textContent = `Running ${i + 1} of ${cases.length}: ${c.engine} ${c.mode} ${c.count} avatars…`;
        let result: any;
        try {
            result = await run(c);
        } catch (error) {
            result = {
                ...c,
                error: String((error as Error)?.message || error),
            };
        }
        all.push(result);
        render();
    }
    status.textContent = `Done: ${cases.length} run${cases.length > 1 ? "s" : ""}.`;
    panel.classList.remove("running");
    for (const button of panel.querySelectorAll("button"))
        (button as HTMLButtonElement).disabled = false;
    return all;
}

const SUITE: Case[] = [];
for (const count of [64, 256, 1000])
    for (const mode of ["skinned", "baked"] as const)
        for (const engine of ["three", "pixi"] as const)
            SUITE.push({ engine, mode, count, avatar: "light" });
SUITE.push(
    { engine: "three", mode: "skinned", count: 64, avatar: "heavy" },
    { engine: "pixi", mode: "skinned", count: 64, avatar: "heavy" },
);

const value = (id: string) =>
    (document.getElementById(id) as HTMLSelectElement).value;
document.getElementById("run-one")!.addEventListener("click", () =>
    runCases([
        {
            engine: value("engine") as Case["engine"],
            mode: value("mode") as Case["mode"],
            count: Number(value("count")),
            avatar: value("avatar") as Case["avatar"],
        },
    ]),
);
document
    .getElementById("run-suite")!
    .addEventListener("click", () => runCases(SUITE));

// Scripted runs: ?engine=pixi&mode=baked&count=256 runs one case on load.
if (params.has("engine")) {
    runCases([
        {
            engine: params.get("engine") === "pixi" ? "pixi" : "three",
            mode: params.get("mode") === "baked" ? "baked" : "skinned",
            count: Math.max(
                1,
                Math.min(4000, Number(params.get("count")) || 64),
            ),
            avatar: params.get("avatar") === "heavy" ? "heavy" : "light",
        },
    ]).then((r) => ((window as any).__bench = r[0]));
}
void pageStart;
