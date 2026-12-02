/**
 * The page the bench command opens: a lobby's worth of figures, placed
 * and seen as the lobby would have them, drawn several ways, and how
 * long a frame of each takes on this machine. See ../bench.ts.
 */
import * as THREE from "three/webgpu";
import {
    FIGURE_STYLES,
    STAGEHAND_STYLE,
    STANCES,
    DETAIL_PIXELS,
    createFigureCrowd,
    createFigurePoses,
    loadFigure,
    standFigure,
    variedLook,
} from "../../../frontend/features/procedural-avatar/figure/index.ts";

const params = new URLSearchParams(location.search);
const state = window as unknown as { __bench?: Record<string, unknown> };
const asked = (name: string, otherwise: number) => {
    const given = Number(params.get(name) ?? NaN);
    return Number.isFinite(given) ? given : otherwise;
};

/**
 * How the lobby looks at its visitor and draws its picture
 * (features/lobby/createLobbyScene.tsx and webgpu/backend.ts).
 */
const LOBBY = {
    fov: 58,
    near: 0.08,
    far: 100,
    /** How far behind the visitor the camera sits, metres. */
    behind: 5,
    /** How far down it looks, radians, and the height it looks at. */
    down: 0.28,
    at: 1.2,
    /** Samples to a pixel. */
    samples: 4,
};
/** Pixels of the picture to a point of the page: the screen's own, to 2. */
const SCREEN = Math.min(devicePixelRatio || 1, 2);
/** What the lobby starts at: a larger picture, scaled down to the screen. */
const LARGER = Math.min(SCREEN * (SCREEN < 1.5 ? 2 : 1.5), 3);

/** The first few stances are ways of standing still. */
const CALM = 3;

/** One way of drawing the crowd. */
interface Way {
    id: string;
    name: string;
    /**
     * Which figures are drawn: every one; those the lobby's own crowd
     * would draw, by its own test of what is in the picture; those the
     * figure's crowd finds in the picture; or none.
     */
    figures: "all" | "lobby" | "seen" | "none";
    /** Whether those in the picture are drawn nearest first. */
    nearest?: boolean;
    /**
     * Which crowd draws them (figure/crowd.ts): one that draws from the
     * figure's own vertices, each size's scattered through them, as a
     * crowd did; one that also makes each figure's two poses one for the
     * whole figure; or, left out, a crowd as it is made unless asked.
     */
    crowd?: "loose" | "posed";
    /**
     * How much of a pixel a figure's mesh may be off by: 0 draws every
     * figure whole, a great many draws each at its coarsest.
     */
    pixels: number;
    /** Pixels of the picture to a point of the page. */
    ratio: number;
    /**
     * The picture its figures' detail is chosen for, in the same count,
     * where that is not the one drawn.
     */
    thinnedFor?: number;
}
const WAYS: Way[] = [
    {
        id: "lobby",
        crowd: "loose",
        name: "as the lobby draws avatars now: whole, its larger picture",
        figures: "lobby",
        pixels: 0,
        ratio: LARGER,
    },
    {
        id: "whole",
        crowd: "loose",
        name: "all figures whole",
        figures: "all",
        pixels: 0,
        ratio: SCREEN,
    },
    {
        id: "levels",
        crowd: "loose",
        name: "all figures, each as fine as its size shows",
        figures: "all",
        pixels: DETAIL_PIXELS,
        ratio: SCREEN,
    },
    {
        id: "seen",
        crowd: "loose",
        name: "figures in the picture, as fine as their size shows",
        figures: "seen",
        pixels: DETAIL_PIXELS,
        ratio: SCREEN,
    },
    {
        id: "nearest",
        crowd: "loose",
        name: "the same, nearest first",
        figures: "seen",
        nearest: true,
        pixels: DETAIL_PIXELS,
        ratio: SCREEN,
    },
    {
        id: "runs",
        name: "the same, each size's vertices in a run: as a crowd now draws",
        figures: "seen",
        nearest: true,
        pixels: DETAIL_PIXELS,
        ratio: SCREEN,
    },
    {
        id: "posed",
        crowd: "posed",
        name: "as a crowd draws, each figure's two poses made one for it",
        figures: "seen",
        nearest: true,
        pixels: DETAIL_PIXELS,
        ratio: SCREEN,
    },
    {
        id: "quarter",
        name: "as a crowd drew: to within a quarter of a pixel",
        figures: "seen",
        nearest: true,
        pixels: 0.25,
        ratio: SCREEN,
    },
    {
        id: "coarsest",
        name: "as a crowd draws, each figure at its coarsest",
        figures: "seen",
        nearest: true,
        pixels: 1e6,
        ratio: SCREEN,
    },
    {
        id: "seen-larger",
        name: "as a crowd draws, in the lobby's larger picture",
        figures: "seen",
        nearest: true,
        pixels: DETAIL_PIXELS,
        ratio: LARGER,
        // As fine as the picture shows them once it is brought down.
        thinnedFor: SCREEN,
    },
    {
        id: "small",
        name: "as a crowd draws, in a picture a tenth as high",
        figures: "seen",
        nearest: true,
        pixels: DETAIL_PIXELS,
        ratio: SCREEN / 10,
        thinnedFor: SCREEN,
    },
    {
        id: "none",
        name: "no figures",
        figures: "none",
        pixels: 0,
        ratio: SCREEN,
    },
    {
        id: "none-small",
        name: "no figures, a picture a tenth as high",
        figures: "none",
        pixels: 0,
        ratio: SCREEN / 10,
    },
];

/** Numbers that come out the same on every run. */
const random = (() => {
    let seed = 7;
    return () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
})();

const sorted = (values: number[]) => [...values].sort((a, b) => a - b);
/** The value a share of the others lie under. */
const under = (values: number[], share: number) => {
    const order = sorted(values);
    return order.length
        ? order[Math.min(order.length - 1, Math.floor(order.length * share))]
        : null;
};
const next = () => new Promise<void>((done) => setTimeout(done));

// What the page shows: the crowd behind, the table over it.
const panel = document.createElement("section");
const status = document.createElement("p");
const say = (text: string) => {
    status.textContent = text;
    state.__bench = { ...state.__bench, status: "running", doing: text };
    console.log(`bench: ${text}`);
};

/** Who draws: the card and the browser's way of reaching it. */
async function drawnBy(renderer: THREE.WebGPURenderer) {
    const backend = renderer.backend as {
        isWebGPUBackend?: boolean;
        device?: GPUDevice & { adapterInfo?: GPUAdapterInfo };
        gl?: WebGL2RenderingContext;
    };
    if (backend.isWebGPUBackend && backend.device) {
        const info =
            backend.device.adapterInfo ||
            (await navigator.gpu.requestAdapter())?.info;
        return {
            through: "WebGPU",
            card:
                [info?.vendor, info?.architecture, info?.device]
                    .filter(Boolean)
                    .join(" ") +
                (info?.description ? ` (${info.description})` : ""),
        };
    }
    const names = backend.gl?.getExtension("WEBGL_debug_renderer_info");
    return {
        through: "WebGL 2",
        card: String(
            (names && backend.gl.getParameter(names.UNMASKED_RENDERER_WEBGL)) ||
                backend.gl?.getParameter(backend.gl.RENDERER) ||
                "unknown"
        ),
    };
}

async function bench() {
    const count = Math.max(1, Math.round(asked("figures", 200)));
    const within = Math.max(1, asked("within", 24));
    const frames = Math.max(3, Math.round(asked("frames", 120)));
    const rounds = Math.max(1, Math.round(asked("rounds", 3)));
    const samples = Math.max(1, Math.round(asked("samples", LOBBY.samples)));
    const live = Math.max(0, asked("live", 3));
    const only = params.get("ways")?.split(",");
    const ways = WAYS.filter((way) => !only || only.includes(way.id));
    const [wide, high] = [innerWidth, innerHeight];

    say("Loading the figure");
    const renderer = new THREE.WebGPURenderer({
        antialias: samples > 1,
        samples: samples > 1 ? samples : 0,
        alpha: true,
        forceWebGL: params.get("renderer") === "webgl",
        powerPreference: "high-performance",
        trackTimestamp: asked("card", 1) > 0,
    });
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    document.body.prepend(renderer.domElement);
    await renderer.init();
    const backend = renderer.backend as {
        device?: GPUDevice;
        gl?: WebGL2RenderingContext;
        trackTimestamp?: boolean;
    };
    const by = await drawnBy(renderer);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#f5edf0");

    const style = JSON.parse(
        JSON.stringify(
            FIGURE_STYLES[params.get("style") || ""] || STAGEHAND_STYLE
        )
    );
    // A cut for its hair in place of its style's; `none` for no hair.
    const cut = params.get("cut");
    if (cut) style.shape.hair = cut === "none" ? null : cut;
    const { vrm, figure } = await loadFigure("/figure.vrm", style, {
        form: "basic",
    });
    const stances = Object.values(STANCES);
    const poses = createFigurePoses(figure, stances.length);
    stances.forEach((stance, row) => {
        standFigure(vrm, stance, figure.frames.forwardZ);
        poses.capture(row);
    });
    // Three crowds of the same figures, for the ways a crowd can be
    // made; one of them shows at a time.
    const crowds = {
        now: createFigureCrowd(figure, { capacity: count, poses }),
        loose: createFigureCrowd(figure, {
            capacity: count,
            poses,
            packed: false,
        }),
        posed: createFigureCrowd(figure, {
            capacity: count,
            poses,
            blend: "figure",
        }),
    };
    const both = Object.values(crowds);
    for (const one of both) scene.add(one.object);
    let crowd = crowds.now;

    const camera = new THREE.PerspectiveCamera(
        LOBBY.fov,
        wide / high,
        LOBBY.near,
        LOBBY.far
    );
    camera.position.set(
        0,
        LOBBY.at + Math.sin(LOBBY.down) * LOBBY.behind,
        Math.cos(LOBBY.down) * LOBBY.behind
    );
    camera.lookAt(0, LOBBY.at, 0);
    camera.updateMatrixWorld(true);
    const lobbySees = new THREE.Frustum().setFromProjectionMatrix(
        new THREE.Matrix4().multiplyMatrices(
            camera.projectionMatrix,
            camera.matrixWorldInverse
        ),
        camera.coordinateSystem,
        camera.reversedDepth
    );
    const reached = new THREE.Sphere();
    // The visitor's own figure in the middle, its back to the camera;
    // the others anywhere within reach, each in a stance and a look of
    // its own.
    const place = new THREE.Object3D();
    const stands = Array.from({ length: count }, (_, i) => {
        const far = i ? Math.max(0.7, within * Math.sqrt(random())) : 0;
        const round = random() * Math.PI * 2;
        place.position.set(Math.cos(round) * far, 0, Math.sin(round) * far);
        place.rotation.y = i ? random() * Math.PI * 2 : Math.PI;
        place.updateMatrix();
        for (const one of both)
            one.looks.set(i, i ? variedLook(style, i) : style);
        const stance = (i * 5) % stances.length;
        return {
            matrix: place.matrix.clone(),
            look: i,
            pose:
                stance < CALM && i
                    ? ([stance, (stance + 1) % CALM, (i * 0.37) % 1] as [
                          number,
                          number,
                          number
                      ])
                    : stance,
            seed: (i * 0.618) % 1,
            talk: i % 5 === 3 ? 0.7 : 0,
            // What the lobby's own crowd goes by: a ball of 1.8 metres
            // round an avatar's middle (lobby/webgpu/avatarCrowd.ts).
            lobby: lobbySees.intersectsSphere(
                reached.set(reached.center.copy(place.position).setY(0.9), 1.8)
            ),
        };
    });

    /**
     * Wait until the card has drawn what it was sent. Through WebGL that
     * is reading a pixel of the picture back, which cannot be answered
     * before it is drawn; `finish` does not wait in every browser.
     */
    const pixel = new Uint8Array(4);
    const settle = backend.device
        ? () => backend.device.queue.onSubmittedWorkDone()
        : () => {
              const gl = backend.gl;
              const bound = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
              gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
              gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
              gl.bindFramebuffer(gl.READ_FRAMEBUFFER, bound);
              return undefined;
          };
    // The card's own count of how long its passes took, where the
    // browser lets a page ask.
    let asksCard = backend.trackTimestamp === true;
    const cardTime = async () => {
        if (!asksCard) return undefined;
        const answer = await Promise.race([
            renderer.resolveTimestampsAsync("render"),
            new Promise<"late">((late) => setTimeout(late, 2000, "late")),
        ]);
        if (answer === "late") asksCard = false;
        return typeof answer === "number" ? answer : undefined;
    };

    let clock = 0;
    // Asked to, it draws into a picture kept off the page: all that a
    // browser with no card can do through WebGPU. (Through WebGL any
    // browser can show its picture, and the wait above reads the page's.)
    const kept =
        params.get("to") === "target" && backend.device
            ? new THREE.RenderTarget(wide, high, {
                  samples: samples > 1 ? samples : 0,
              })
            : null;
    renderer.setRenderTarget(kept);
    const set = (way: Way) => {
        const size = [
            Math.max(1, Math.round(wide * way.ratio)),
            Math.max(1, Math.round(high * way.ratio)),
        ] as const;
        if (kept) kept.setSize(...size);
        else renderer.setSize(...size, false);
        crowd = crowds[way.crowd ?? "now"];
        for (const one of both) one.object.visible = one === crowd;
        const held =
            way.figures === "lobby"
                ? stands.filter((stand) => stand.lobby)
                : stands;
        held.forEach((stand, at) => crowd.set(at, stand));
        crowd.count = way.figures === "none" ? 0 : held.length;
        // A crowd shown to nobody draws every figure it holds, whole.
        return way.pixels > 0 || way.figures === "seen"
            ? {
                  camera,
                  height: high * (way.thinnedFor ?? way.ratio),
                  pixels: way.pixels,
                  cull: way.figures === "seen",
                  sort: way.nearest === true,
              }
            : undefined;
    };
    const taken = new Map(
        ways.map((way) => [
            way.id,
            {
                update: [] as number[],
                send: [] as number[],
                frame: [] as number[],
                card: [] as number[],
                drawn: { figures: 0, triangles: 0, draws: 0 },
                levels: 0,
            },
        ])
    );
    /**
     * Draw a way some frames over, waiting for the card after each, and
     * keep how long the later ones took.
     */
    const time = async (way: Way, warm: number, timed: number) => {
        const view = set(way);
        const into = taken.get(way.id);
        for (let frame = 0; frame < warm + timed; frame++) {
            const start = performance.now();
            crowd.update(clock, view);
            const updated = performance.now();
            renderer.render(scene, camera);
            const sent = performance.now();
            const waiting = settle();
            if (waiting) await waiting;
            const done = performance.now();
            clock += 1 / 60;
            if (frame >= warm) {
                into.update.push(updated - start);
                into.send.push(sent - updated);
                into.frame.push(done - start);
                const card = await cardTime();
                if (card !== undefined) into.card.push(card);
            }
            // Leave the page room to breathe.
            if (frame % 16 === 15) await next();
        }
        into.drawn = { ...crowd.drawn };
        into.levels = crowd.levels.length;
    };
    // Each way in turn, several times round, so that a machine warming
    // up or slowing down weighs on all of them alike.
    for (let round = 0; round < rounds; round++)
        for (const [at, way] of ways.entries()) {
            say(
                `Round ${round + 1} of ${rounds}, way ${at + 1} of ` +
                    `${ways.length}: ${way.name}`
            );
            await next();
            await time(way, round ? 6 : 24, Math.ceil(frames / rounds));
        }

    // As a visitor has it: drawn once for each beat of the screen, for
    // some seconds, and for longer where that is too few frames to tell
    // by.
    const FEWEST = 12;
    const LONGEST = 20;
    const beats = async (way: Way | null, seconds: number) => {
        const view = way && set(way);
        const stamps: number[] = [];
        await new Promise<void>((done) => {
            const tick = (now: number) => {
                stamps.push(now);
                const run = (now - stamps[0]) / 1000;
                if (
                    (run >= seconds && stamps.length > FEWEST) ||
                    run >= LONGEST
                )
                    return done();
                if (way) {
                    crowd.update(now / 1000, view);
                    renderer.render(scene, camera);
                    // Nobody reads the card's counts here: let them go
                    // before they pile up.
                    if (asksCard && stamps.length % 32 === 0)
                        void renderer.resolveTimestampsAsync("render");
                }
                requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
        });
        // The first few are the change of size settling.
        return stamps
            .slice(1)
            .map((at, i) => at - stamps[i])
            .slice(Math.min(4, stamps.length - 2));
    };
    const lived: {
        id: string;
        name: string;
        frames: number;
        median: number | null;
        most: number | null;
        late: number | null;
    }[] = [];
    let beat: number | null = null;
    // Drawn off the page nothing is shown, and nothing waits on the
    // screen: there are no beats to keep.
    if (live > 0 && !kept) {
        say("Counting the beats of the screen");
        beat = under(await beats(null, 0.7), 0.5);
        for (const id of ["lobby", "runs"]) {
            const way = ways.find((one) => one.id === id);
            if (!way) continue;
            say(`For ${live} s as a visitor has it: ${way.name}`);
            const gaps = await beats(way, live);
            lived.push({
                id,
                name: way.name,
                frames: gaps.length,
                median: under(gaps, 0.5),
                most: under(gaps, 0.95),
                // Frames that came a beat or more late.
                late: beat
                    ? gaps.filter((gap) => gap > beat * 1.5).length /
                      Math.max(1, gaps.length)
                    : null,
            });
        }
    }
    // Left as most would see it.
    const rest = ways.find((way) => way.id === "runs") || ways[0];
    crowd.update(clock, set(rest));
    renderer.render(scene, camera);

    const rows = ways.map((way) => {
        const got = taken.get(way.id);
        return {
            id: way.id,
            name: way.name,
            picture: [
                Math.max(1, Math.round(wide * way.ratio)),
                Math.max(1, Math.round(high * way.ratio)),
            ],
            ...got.drawn,
            levels: got.levels,
            frames: got.frame.length,
            update: under(got.update, 0.5),
            send: under(got.send, 0.5),
            frame: under(got.frame, 0.5),
            most: under(got.frame, 0.95),
            card: under(got.card, 0.5),
        };
    });
    return {
        card: by.card,
        through: by.through,
        samples,
        figures: count,
        within,
        seen:
            taken.get("runs")?.drawn.figures ??
            taken.get("seen")?.drawn.figures ??
            null,
        trianglesEach: crowd.trianglesEach,
        style: style.id,
        cut: style.shape.hair || "none",
        page: [wide, high],
        screen: SCREEN,
        larger: LARGER,
        beat,
        rows,
        lived,
    };
}

type Results = Awaited<ReturnType<typeof bench>>;
const ms = (value: number | null) =>
    value === null ? "" : value < 10 ? value.toFixed(2) : value.toFixed(1);
const many = (value: number) =>
    value >= 1e6
        ? `${(value / 1e6).toFixed(2)} M`
        : value >= 1e4
        ? `${Math.round(value / 1e3)} k`
        : String(value);

/** Who drew, and what. */
const heading = (results: Results) =>
    `${results.card}, through ${results.through}, ${results.samples} ` +
    `sample${results.samples > 1 ? "s" : ""} a pixel. ${results.figures} ` +
    `figures within ${results.within} m of the visitor` +
    (results.seen === null ? "" : `, ${results.seen} of them in the picture`) +
    `; each is ${many(results.trianglesEach)} ` +
    `triangles whole. The page is ${results.page.join(" x ")}` +
    (results.screen === 1
        ? "."
        : `, with ${results.screen} of the screen's pixels to a point.`);

/** A card that is no card: a program drawing in its place. */
const drawnInSoftware = (results: Results) =>
    /swiftshader|llvmpipe|basic render|software/i.test(results.card);

/** The times as a table: its titles, then a row for each way. */
const tableOf = (results: Results) => [
    [
        "Drawn",
        "Picture",
        "Figures",
        "Triangles",
        "Draws",
        "Page, ms",
        "Frame, ms",
        "19 in 20 under",
        "Card, ms",
    ],
    ...results.rows.map((row) => [
        row.name,
        row.picture.join(" x "),
        String(row.figures),
        many(row.triangles),
        String(row.draws),
        ms(
            row.update === null || row.send === null
                ? null
                : row.update + row.send
        ),
        ms(row.frame),
        ms(row.most),
        ms(row.card),
    ]),
];
const COLUMNS =
    "Page: this page's own work for a frame. Frame: from starting a frame " +
    "until the card has drawn it, with nothing waiting on the screen; the " +
    "rows with no figures show how much of that is the wait to hear back " +
    "from the card. Card: the card's own count of its drawing, where the " +
    "browser gives one.";

/** What the times say about where a frame goes. */
function reading(results: Results) {
    const frame = (id: string) =>
        results.rows.find((row) => row.id === id)?.frame ?? null;
    const less = (from: string, to: string) => {
        const [a, b] = [frame(from), frame(to)];
        return a === null || b === null ? null : a - b;
    };
    const lines: string[] = [];
    /**
     * Say what a difference comes to: in `more`'s words if it is what
     * was looked for, in `less`'s if it went the other way.
     */
    const tell = (
        gap: number | null,
        more: (amount: string) => string,
        less?: (amount: string) => string
    ) => {
        if (gap === null) return;
        if (Math.abs(gap) < 0.05 || (gap < 0 && !less))
            lines.push(more("too little to show here (under 0.05 ms a frame)"));
        else if (gap > 0) lines.push(more(`${ms(gap)} ms a frame`));
        else lines.push(less(`${ms(-gap)} ms a frame`));
    };
    // What the figures add to a picture with nothing in it, at the
    // screen's size and at a tenth of it, where there is next to nothing
    // to shade: the second is the vertices and the draws, and the rest
    // of the first is the pixels.
    const [full, small] = [less("runs", "none"), less("small", "none-small")];
    tell(
        full === null || small === null ? null : full - small,
        (gap) => `Shading the figures' pixels costs ${gap}.`
    );
    tell(
        small,
        (gap) => `Placing their vertices and sending their draws costs ${gap}.`
    );
    if (frame("none") !== null)
        lines.push(`A frame with no figures takes ${ms(frame("none"))} ms.`);
    tell(
        less("whole", "levels"),
        (gap) => `Drawing each figure as fine as its size shows saves ${gap}.`,
        (gap) => `Drawing each figure as fine as its size shows costs ${gap}.`
    );
    tell(
        less("levels", "seen"),
        (gap) => `Leaving out the figures outside the picture saves ${gap}.`,
        (gap) => `Leaving out the figures outside the picture costs ${gap}.`
    );
    tell(
        less("seen", "nearest"),
        (gap) => `Drawing them nearest first saves ${gap}.`,
        (gap) => `Drawing them nearest first costs ${gap} here.`
    );
    tell(
        less("nearest", "runs"),
        (gap) => `Keeping each size's vertices in a run saves ${gap}.`,
        (gap) => `Keeping each size's vertices in a run costs ${gap} here.`
    );
    const page = (id: string) => {
        const row = results.rows.find((one) => one.id === id);
        return row && row.update !== null && row.send !== null
            ? row.update + row.send
            : null;
    };
    const pages =
        page("runs") === null || page("posed") === null
            ? "."
            : `; the page's own work goes from ${ms(page("runs"))} to ` +
              `${ms(page("posed"))} ms.`;
    tell(
        less("runs", "posed"),
        (gap) =>
            `Making one pose of each figure's two for the whole figure, ` +
            `not at every vertex, saves ${gap}${pages}`,
        (gap) =>
            `Making one pose of each figure's two for the whole figure, ` +
            `not at every vertex, costs ${gap} here${pages}`
    );
    tell(
        less("quarter", "runs"),
        (gap) =>
            `Letting a mesh be a whole pixel off, not a quarter, saves ${gap}.`
    );
    tell(
        less("seen-larger", "runs"),
        (gap) => `The lobby's larger picture costs ${gap}.`
    );
    for (const way of results.lived)
        lines.push(
            `Drawn once for each beat of the screen (${ms(results.beat)} ` +
                `ms), ${way.name}: a frame every ${ms(way.median)} ms, 19 ` +
                `in 20 within ${ms(way.most)} ms` +
                (way.late === null
                    ? "."
                    : `, ${Math.round(way.late * 100)}% of them late.`)
        );
    return lines;
}

function show(results: Results, table: string[][], lines: string[]) {
    const add = <K extends keyof HTMLElementTagNameMap>(
        to: HTMLElement,
        tag: K,
        text = ""
    ) => {
        const made = document.createElement(tag);
        made.textContent = text;
        to.append(made);
        return made;
    };
    status.textContent = heading(results);
    if (drawnInSoftware(results)) add(panel, "p", SOFTWARE).className = "warn";
    const [titles, ...rows] = table;
    const grid = add(panel, "table");
    const head = add(add(grid, "thead"), "tr");
    for (const title of titles) add(head, "th", title);
    const body = add(grid, "tbody");
    for (const row of rows) {
        const line = add(body, "tr");
        row.forEach((cell, at) => {
            add(line, "td", cell).className = at ? "count" : "";
        });
    }
    add(panel, "p", COLUMNS).className = "note";
    const list = add(panel, "ul");
    for (const line of lines) add(list, "li", line);
}
const SOFTWARE =
    "This is a program drawing in a card's place: its times say nothing " +
    "about a graphics card.";

const title = document.createElement("h1");
title.textContent = "Figures: what a frame costs on this machine";
panel.append(title, status);
document.body.append(panel);
say("Starting");
bench()
    .then((results) => {
        const [table, lines] = [tableOf(results), reading(results)];
        show(results, table, lines);
        state.__bench = {
            status: "ready",
            ...results,
            heading: heading(results),
            software: drawnInSoftware(results) ? SOFTWARE : null,
            table,
            columns: COLUMNS,
            reading: lines,
        };
        // Tell whoever serves the page, who keeps it with the others.
        fetch("/result", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(state.__bench),
        }).catch(() => undefined);
    })
    .catch((error) => {
        status.textContent = `It failed: ${error?.message || error}`;
        state.__bench = {
            status: "error",
            message: String(error?.stack || error),
        };
    });
