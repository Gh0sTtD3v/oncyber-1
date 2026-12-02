/**
 * The page the bench command opens for `--room`: a room of visitors each
 * with a look of their own, as a lobby has them, and what it costs this
 * machine to get them there and to draw them. See ../bench.ts.
 *
 * Bare, a visitor is one of a few characters, each with a cut of hair
 * grown on it. As the lobby has them, visitors are bald characters, each
 * in the bodysuit its look has, drawn on its body (figure/suit.ts), and
 * the figure's one head of hair, worn from its file.
 *
 * Getting them there is timed stage by stage: the figure's file, the
 * characters made on the page and made by workers (with how long the
 * page stood still for either), their hair, and the first picture of
 * each way of drawing. Drawing is timed as the other page times it.
 *
 * A cast's shaders are compiled before its first picture, in the
 * background, as the lobby has them compiled before a visitor is added:
 * how long that took and how long the page stood still for it are given
 * beside the picture's own time. `shaders=late` in the address leaves
 * them to the first picture, as they were.
 */
import * as THREE from "three/webgpu";
import {
    BODYSUIT,
    FIGURE_STYLES,
    HAIR_CUTS,
    PLAIN_STYLE,
    STAGEHAND_STYLE,
    STANCES,
    createFigureCast,
    createFigureCrowd,
    createFigureMaker,
    bodyOf,
    createFigurePoses,
    loadFigure,
    standFigure,
    styleWearing,
    variedFigure,
    variedLook,
    type FigureStyle,
} from "../../../frontend/features/procedural-avatar/figure/index.ts";
import type {
    CastStage,
    CastWorn,
} from "../../../frontend/features/procedural-avatar/figure/cast.ts";
import { castHairOf } from "../../../frontend/features/procedural-avatar/figure/castHair.ts";
import {
    DETAIL_PIXELS,
    FIGURE_TRIANGLES,
} from "../../../frontend/features/procedural-avatar/figure/crowd.ts";
import { DEFAULT_HAIR } from "../../../frontend/features/procedural-avatar/figure/hairFiles.ts";
import { hairFile } from "../../../frontend/features/procedural-avatar/figure/wearHair.ts";
import { avatarLighting } from "../../../frontend/features/lobby/webgpu/avatarLighting.ts";
import { compileInTurn } from "../../../frontend/features/lobby/webgpu/compileInTurn.ts";
import { vec4 } from "three/tsl";

const params = new URLSearchParams(location.search);
const state = window as unknown as { __bench?: Record<string, unknown> };
const asked = (name: string, otherwise: number) => {
    const given = Number(params.get(name) ?? NaN);
    return Number.isFinite(given) ? given : otherwise;
};
/** How the lobby looks at its visitor: as ./page.ts has it. */
const LOBBY = { fov: 58, near: 0.08, far: 100, behind: 5, down: 0.28, at: 1.2 };
const SCREEN = Math.min(devicePixelRatio || 1, 2);
const FILE = "/figure.packed.vrm";
const CALM = 3;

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
const under = (values: number[], share: number) => {
    const order = sorted(values);
    return order.length
        ? order[Math.min(order.length - 1, Math.floor(order.length * share))]
        : null;
};
const next = () => new Promise<void>((done) => setTimeout(done));
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const panel = document.createElement("section");
const status = document.createElement("p");
const say = (text: string) => {
    status.textContent = text;
    state.__bench = { ...state.__bench, status: "running", doing: text };
    console.log(`bench: ${text}`);
};

/**
 * How long the page stood still at most while `work` went on: the
 * longest wait between two turns it asked for four milliseconds apart.
 */
async function stoodStill<T>(work: () => Promise<T>) {
    let longest = 0;
    let last = performance.now();
    const watch = setInterval(() => {
        const now = performance.now();
        longest = Math.max(longest, now - last);
        last = now;
    }, 4);
    const began = performance.now();
    try {
        const made = await work();
        const now = performance.now();
        return {
            made,
            ms: now - began,
            still: Math.max(longest, now - last),
        };
    } finally {
        clearInterval(watch);
    }
}

/** One way of drawing the room. */
interface Way {
    id: string;
    name: string;
    /** Each character a crowd of its own, or all of them one cast. */
    by: "crowds" | "cast";
    /**
     * Whether they are as the lobby has them: each in the bodysuit,
     * drawn on its body, with the hair from its file, thinned by size.
     */
    suits?: boolean;
    /** How much of a pixel a mesh may be off by: none, and all is whole. */
    pixels: number;
    /**
     * The most triangles one figure is drawn with: the cast's own if left
     * out (`FIGURE_TRIANGLES`), 0 for as many as its size shows.
     */
    most?: number;
    /**
     * Whether bodies and hair read their figure's colours once a vertex
     * and not once a pixel: the same picture (see `looksOnce` in cast.ts).
     */
    once?: boolean;
    /**
     * Whether nothing is worked out for a pixel: every pixel of a figure
     * one flat colour. Not a way to draw anyone: what is left when the
     * pixels cost nothing, to tell what they cost.
     */
    plain?: boolean;
}
/**
 * What the catalogue's one-mesh avatar from a file is drawn with, whole,
 * which is how the lobby draws it within thirty metres: what a figure
 * is measured against.
 */
const FILE_AVATAR = 2756;
const WAYS: Way[] = [
    {
        id: "apart",
        name: "bare, hair grown: each character a crowd of its own",
        by: "crowds",
        pixels: DETAIL_PIXELS,
    },
    {
        id: "together",
        name: "bare, hair grown: all one cast",
        by: "cast",
        pixels: DETAIL_PIXELS,
    },
    {
        id: "whole",
        name: "in bodysuits and their hair, every mesh whole",
        by: "cast",
        suits: true,
        pixels: 0,
    },
    {
        id: "suits",
        name: `the same, each as fine as its size shows and none over ${FIGURE_TRIANGLES} triangles: as the lobby draws`,
        by: "cast",
        suits: true,
        pixels: DETAIL_PIXELS,
    },
    {
        id: "sized",
        name: "as the lobby drew them: each as fine as its size shows, however many triangles",
        by: "cast",
        suits: true,
        pixels: DETAIL_PIXELS,
        most: 0,
    },
    {
        id: "once",
        name: "as the lobby draws, colours read once a vertex",
        by: "cast",
        suits: true,
        pixels: DETAIL_PIXELS,
        once: true,
    },
    {
        id: "plain",
        name: "as the lobby draws, nothing worked out for a pixel",
        by: "cast",
        suits: true,
        pixels: DETAIL_PIXELS,
        plain: true,
    },
    {
        id: "fine",
        name: "as the lobby drew them before that: to within a quarter of a pixel",
        by: "cast",
        suits: true,
        pixels: 0.25,
        most: 0,
    },
    {
        id: "loose",
        name: "as the lobby draws, with twice the leave",
        by: "cast",
        suits: true,
        pixels: DETAIL_PIXELS * 2,
    },
];

async function bench() {
    const count = Math.max(1, Math.round(asked("figures", 200)));
    const within = Math.max(1, asked("within", 24));
    const frames = Math.max(3, Math.round(asked("frames", 120)));
    const rounds = Math.max(1, Math.round(asked("rounds", 3)));
    const samples = Math.max(1, Math.round(asked("samples", 4)));
    const characters = Math.max(1, Math.round(asked("characters", 8)));
    const only = params.get("ways")?.split(",");
    const ways = WAYS.filter((way) => !only || only.includes(way.id));
    const [wide, high] = [innerWidth, innerHeight];

    say("Starting the card");
    const renderer = new THREE.WebGPURenderer({
        antialias: samples > 1,
        samples: samples > 1 ? samples : 0,
        alpha: true,
        forceWebGL: params.get("renderer") === "webgl",
        powerPreference: "high-performance",
    });
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    document.body.prepend(renderer.domElement);
    await renderer.init();
    const backend = renderer.backend as {
        isWebGPUBackend?: boolean;
        device?: GPUDevice & { adapterInfo?: GPUAdapterInfo };
        gl?: WebGL2RenderingContext;
    };
    const info =
        backend.device &&
        (backend.device.adapterInfo ||
            (await navigator.gpu.requestAdapter())?.info);
    const names = backend.gl?.getExtension("WEBGL_debug_renderer_info");
    const by = backend.device
        ? {
              through: "WebGPU",
              card:
                  [info?.vendor, info?.architecture, info?.device]
                      .filter(Boolean)
                      .join(" ") +
                  (info?.description ? ` (${info.description})` : ""),
          }
        : {
              through: "WebGL 2",
              card: String(
                  (names &&
                      backend.gl.getParameter(names.UNMASKED_RENDERER_WEBGL)) ||
                      backend.gl?.getParameter(backend.gl.RENDERER) ||
                      "unknown"
              ),
          };

    // --- Who is in the room: a few characters (a style in a cut of
    // hair), each visitor one of them in a look of its own.
    const cuts = ["swept", "crop", "bob", "curls", "tail", "fringe", "layered"];
    const bases = [STAGEHAND_STYLE, FIGURE_STYLES.usher, PLAIN_STYLE];
    const kinds: FigureStyle[] = Array.from({ length: characters }, (_, i) => {
        const base = copy(bases[i % bases.length]);
        const cut = cuts[i % cuts.length];
        return {
            ...base,
            hair: base.hair ?? copy(STAGEHAND_STYLE.hair),
            shape: { ...base.shape, hair: HAIR_CUTS[cut] ? cut : "crop" },
        };
    });

    /**
     * Which variation of its character each visitor is: the first of
     * each character as drawn, the rest people of their own.
     */
    const personOf = (i: number) => (i < characters ? 0 : i);

    // --- Getting them there.
    const arriving: [string, number, number | null][] = [];
    say("Fetching the figure's file");
    let began = performance.now();
    const bytes = await (await fetch(FILE)).arrayBuffer();
    arriving.push([
        `the figure's file fetched from this machine (${Math.round(
            bytes.byteLength / 1024
        )} kB)`,
        performance.now() - began,
        null,
    ]);

    say("Reading the bare figure");
    const bare = await stoodStill(() =>
        loadFigure(
            FILE,
            {
                ...copy(PLAIN_STYLE),
                shape: { ...copy(PLAIN_STYLE.shape), hair: undefined },
            },
            { form: "basic" }
        )
    );
    arriving.push(["the bare figure read and made ready", bare.ms, bare.still]);
    const stances = Object.values(STANCES);
    const posesOf = ({ vrm, figure }: typeof bare.made) => {
        const poses = createFigurePoses(figure, stances.length);
        stances.forEach((stance, row) => {
            standFigure(vrm, stance, figure.frames.forwardZ);
            poses.capture(row);
        });
        return poses;
    };
    const poses = posesOf(bare.made);

    say(`Making ${characters} characters on the page`);
    const onPage = await stoodStill(async () => {
        const made = [];
        for (const style of kinds) {
            made.push(await loadFigure(FILE, copy(style), { form: "basic" }));
            await next();
        }
        return made;
    });
    arriving.push([
        `${characters} characters made on the page, one after another`,
        onPage.ms,
        onPage.still,
    ]);

    say(`Making ${characters} characters with workers`);
    const maker = createFigureMaker(bytes, { keep: false });
    const byWorkers = await stoodStill(() =>
        Promise.all(kinds.map((style) => maker.make(copy(style))))
    );
    const worked =
        ((globalThis as { __figureWorkers?: number }).__figureWorkers ?? 0) > 0;
    arriving.push([
        `${characters} characters made by workers` +
            (worked ? "" : " (none could be started: made on the page)"),
        byWorkers.ms,
        byWorkers.still,
    ]);
    // As the lobby has them: no hair grown, and each visitor one of the
    // bodies its character comes in (figure/vary.ts), so the few shapes
    // there are, whoever asks.
    const bald = await stoodStill(() =>
        Promise.all(
            Array.from({ length: count }, (_, i) =>
                maker.make(
                    styleWearing(
                        variedFigure(copy(kinds[i % characters]), personOf(i)),
                        null
                    )
                )
            )
        )
    );
    arriving.push([
        `every visitor as the lobby has them, no hair grown and each in ` +
            `a body of its own (${new Set(bald.made).size} shapes), by workers`,
        bald.ms,
        bald.still,
    ]);

    // --- The ways of drawing them.
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#f5edf0");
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
    renderer.setSize(
        Math.max(1, Math.round(wide * SCREEN)),
        Math.max(1, Math.round(high * SCREEN)),
        false
    );
    // Asked to, it draws into a picture kept off the page: all that a
    // browser with no card can do through WebGPU (see ./page.ts).
    if (params.get("to") === "target" && backend.device)
        renderer.setRenderTarget(
            new THREE.RenderTarget(
                Math.max(1, Math.round(wide * SCREEN)),
                Math.max(1, Math.round(high * SCREEN)),
                { samples: samples > 1 ? samples : 0 }
            )
        );

    const place = new THREE.Object3D();
    const stands = Array.from({ length: count }, (_, i) => {
        const far = i ? Math.max(0.7, within * Math.sqrt(random())) : 0;
        const round = random() * Math.PI * 2;
        place.position.set(Math.cos(round) * far, 0, Math.sin(round) * far);
        place.rotation.y = i ? random() * Math.PI * 2 : Math.PI;
        // As tall as this one of its character stands.
        place.scale.setScalar(bodyOf(personOf(i)).tall);
        place.updateMatrix();
        const stance = (i * 5) % stances.length;
        const kind = i % characters;
        return {
            kind,
            look: i < characters ? kinds[kind] : variedLook(kinds[kind], i),
            own: {
                matrix: place.matrix.clone(),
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
            },
        };
    });

    /** Something that draws the room one way. */
    interface Drawer {
        object: THREE.Object3D;
        update(time: number, pixels: number, most?: number): void;
        drawn(): { figures: number; triangles: number; draws: number };
        /** Have the card compile what it is drawn with before it is drawn. */
        ready?(): Promise<unknown>;
    }
    /** Compiled as the scene draws it, in the background, in its turn. */
    const compile = (stage: CastStage) =>
        compileInTurn(renderer, () =>
            stage((object) => renderer.compileAsync(object, camera, scene))
        );
    const late = params.get("shaders") === "late";
    const drawers = new Map<string, Drawer>();
    const boneNames = bare.made.figure.meshes.body.skeleton.bones.map(
        (bone: THREE.Bone) => bone.name
    );
    const view = (pixels: number, most?: number) => ({
        camera,
        height: high * SCREEN,
        pixels,
        most,
    });

    if (ways.some((way) => way.by === "crowds")) {
        say("Standing each character's own crowd");
        const crowds = onPage.made.map((made, kind) => {
            const mine = stands.filter((stand) => stand.kind === kind);
            const crowd = createFigureCrowd(made.figure, {
                capacity: Math.max(1, mine.length),
                poses: posesOf(made),
                blend: "figure",
            });
            mine.forEach((stand, at) => {
                crowd.looks.set(at, stand.look);
                crowd.set(at, { ...stand.own, look: at });
            });
            crowd.count = mine.length;
            return crowd;
        });
        const object = new THREE.Group();
        for (const crowd of crowds) object.add(crowd.object);
        drawers.set("crowds", {
            object,
            update: (time, pixels) =>
                crowds.forEach((crowd) => crowd.update(time, view(pixels))),
            drawn: () =>
                crowds.reduce(
                    (sum, crowd) => ({
                        figures: sum.figures + crowd.drawn.figures,
                        triangles: sum.triangles + crowd.drawn.triangles,
                        draws: sum.draws + crowd.drawn.draws,
                    }),
                    { figures: 0, triangles: 0, draws: 0 }
                ),
        });
    }
    const castFor = async (suits: boolean, once = false, plain = false) => {
        const cast = createFigureCast(bare.made.figure, {
            capacity: count,
            poses,
            looksOnce: once,
        });
        // As the lobby has them, hair is worn from its file, lit as the
        // lobby lights avatars: one mesh for all, thinned by size.
        let hair: CastWorn | null = null;
        if (suits) {
            const material = new THREE.MeshLambertNodeMaterial();
            material.vertexColors = true;
            material.colorNode = vec4(cast.wearer.brows, 1);
            material.lightsNode = avatarLighting(Math.PI);
            hair = castHairOf(
                DEFAULT_HAIR,
                await hairFile(DEFAULT_HAIR),
                boneNames.findIndex((name: string) => /_C_Head$/.test(name)),
                material
            );
        }
        const characters1 = new Set<number>();
        stands.forEach((stand, i) => {
            const character = suits
                ? cast.add(bald.made[i], [hair])
                : cast.add(byWorkers.made[stand.kind]);
            characters1.add(character);
            cast.set(i, {
                ...stand.own,
                character,
                // A suit is its wearer's look: nothing else is made for it.
                look: suits ? { ...stand.look, suit: BODYSUIT } : stand.look,
            });
        });
        cast.count = count;
        if (plain)
            // Every pixel of every figure one colour, nothing worked out.
            for (const material of [
                cast.materials.body,
                cast.materials.face,
                cast.materials.ink,
                cast.materials.hair,
                hair?.material,
            ])
                if (material) material.outputNode = vec4(0.7, 0.55, 0.5, 1);
        return {
            object: cast.object,
            update: (time: number, pixels: number, most?: number) =>
                cast.update(time, view(pixels, most)),
            drawn: () => ({ ...cast.drawn }),
            ready: () =>
                Promise.all(
                    [...characters1].map((character) =>
                        cast.rehearse(compile, character)
                    )
                ),
        } satisfies Drawer;
    };
    // The hair worn from its file is fetched once.
    if (ways.some((way) => way.suits)) {
        say("Fetching the hair worn from its file");
        const fetched = await stoodStill(() => hairFile(DEFAULT_HAIR));
        arriving.push([
            "the hair file fetched and read",
            fetched.ms,
            fetched.still,
        ]);
    }
    /** What a cast is kept by: who is in it and how they are drawn. */
    const castKey = (way: Pick<Way, "suits" | "once" | "plain">) =>
        `cast${way.suits ? " suits" : ""}${way.once ? " once" : ""}${
            way.plain ? " plain" : ""
        }`;
    let suited = false;
    for (const [suits, once, plain] of [
        [false, false, false],
        [true, false, false],
        [true, true, false],
        [true, false, true],
    ] as const)
        if (
            ways.some(
                (way) =>
                    way.by === "cast" &&
                    !!way.suits === suits &&
                    !!way.once === once &&
                    !!way.plain === plain
            )
        ) {
            const how = `${once ? ", colours once a vertex" : ""}${
                plain ? ", pixels plain" : ""
            }`;
            say(
                suits ? `Standing a cast in bodysuits${how}` : "Standing a cast"
            );
            const made = await stoodStill(() => castFor(suits, once, plain));
            if (suits && !suited) {
                suited = true;
                arriving.push([
                    "everyone in a bodysuit and their hair, with nothing " +
                        "more to fetch",
                    made.ms,
                    made.still,
                ]);
            }
            drawers.set(castKey({ suits, once, plain }), made.made);
        }
    for (const drawer of drawers.values()) {
        drawer.object.visible = false;
        scene.add(drawer.object);
    }

    const pixel = new Uint8Array(4);
    const settle = backend.device
        ? () => backend.device.queue.onSubmittedWorkDone()
        : () => {
              const gl = backend.gl;
              gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
              return undefined;
          };
    const drawerOf = (way: Way) =>
        drawers.get(way.by === "crowds" ? "crowds" : castKey(way));
    const taken = new Map(
        ways.map((way) => [
            way.id,
            {
                first: null as number | null,
                /** Its shaders compiled ahead: how long, the page still how long. */
                ahead: null as { ms: number; still: number } | null,
                shaders: 0,
                update: [] as number[],
                frame: [] as number[],
                drawn: { figures: 0, triangles: 0, draws: 0 },
            },
        ])
    );
    let clock = 0;
    const time = async (way: Way, warm: number, timed: number) => {
        const drawer = drawerOf(way);
        const into = taken.get(way.id);
        for (const other of drawers.values())
            other.object.visible = other === drawer;
        if (into.first === null) {
            // Its first picture: its shaders written and made ready, at
            // that picture or in the background before it.
            let written = 0;
            const debug = renderer.debug as {
                onNodeBuilderCreated?: (() => void) | null;
            };
            debug.onNodeBuilderCreated = () => written++;
            if (drawer.ready && !late) {
                const readied = await stoodStill(() => drawer.ready());
                into.ahead = { ms: readied.ms, still: readied.still };
            }
            const start = performance.now();
            drawer.update(clock, way.pixels, way.most);
            renderer.render(scene, camera);
            const waiting = settle();
            if (waiting) await waiting;
            into.first = performance.now() - start;
            into.shaders = written;
            debug.onNodeBuilderCreated = null;
        }
        for (let frame = 0; frame < warm + timed; frame++) {
            const start = performance.now();
            drawer.update(clock, way.pixels, way.most);
            const updated = performance.now();
            renderer.render(scene, camera);
            const waiting = settle();
            if (waiting) await waiting;
            const done = performance.now();
            clock += 1 / 60;
            if (frame >= warm) {
                into.update.push(updated - start);
                into.frame.push(done - start);
            }
            if (frame % 16 === 15) await next();
        }
        into.drawn = drawer.drawn();
    };
    for (let round = 0; round < rounds; round++)
        for (const [at, way] of ways.entries()) {
            say(
                `Round ${round + 1} of ${rounds}, way ${at + 1} of ` +
                    `${ways.length}: ${way.name}`
            );
            await next();
            await time(way, round ? 6 : 24, Math.ceil(frames / rounds));
        }
    maker.dispose();

    return {
        ...by,
        samples,
        wide: Math.round(wide * SCREEN),
        high: Math.round(high * SCREEN),
        figures: count,
        within,
        characters,
        arriving: arriving.map(([what, ms, still]) => ({ what, ms, still })),
        ways: ways.map((way) => {
            const into = taken.get(way.id);
            return {
                id: way.id,
                name: way.name,
                ...into.drawn,
                first: into.first,
                ahead: into.ahead,
                shaders: into.shaders,
                page: under(into.update, 0.5),
                frame: under(into.frame, 0.5),
                slow: under(into.frame, 0.9),
            };
        }),
    };
}

type Results = Awaited<ReturnType<typeof bench>>;
const ms = (value: number | null) =>
    value === null ? "" : value < 10 ? value.toFixed(2) : value.toFixed(1);
const many = (value: number) => Math.round(value).toLocaleString("en-US");
const heading = (results: Results) =>
    `A room of ${results.figures} visitors within ${results.within} m: ` +
    `${results.characters} characters, each visitor a look, a body ` +
    `and a height of its own. ${results.through}, ${results.card}; ` +
    `${results.wide} x ${results.high}, ${results.samples} ` +
    `sample${results.samples === 1 ? "" : "s"} a pixel.`;
const COLUMNS =
    "Shaders: how many were written for its first picture, or ahead of " +
    "it. Ahead: for a cast, how long its shaders took to compile in the " +
    "background before that picture, and the longest the page stood " +
    "still meanwhile. First: that picture, milliseconds, with the card " +
    "done. Page: the page's own work for a frame. Frame: a whole frame " +
    "until the card has drawn it, the middle one and the slowest in ten.";
const tableOf = (results: Results) => [
    [
        "Way",
        "Figures",
        "Triangles",
        "Draws",
        "Shaders",
        "Ahead",
        "First",
        "Page",
        "Frame",
        "1 in 10",
    ],
    ...results.ways.map((way) => [
        way.name,
        many(way.figures),
        many(way.triangles),
        many(way.draws),
        many(way.shaders),
        way.ahead ? `${ms(way.ahead.ms)} (${ms(way.ahead.still)})` : "",
        ms(way.first),
        ms(way.page),
        ms(way.frame),
        ms(way.slow),
    ]),
];
function reading(results: Results) {
    const lines = results.arriving.map(
        ({ what, ms: took, still }) =>
            `Arriving: ${what}: ${many(took)} ms` +
            (still === null
                ? ""
                : `, the page still for ${many(still)} ms at most`)
    );
    const of = (id: string) => results.ways.find((way) => way.id === id);
    const [apart, together, whole, suits, sized, once, plain, fine, loose] = [
        of("apart"),
        of("together"),
        of("whole"),
        of("suits"),
        of("sized"),
        of("once"),
        of("plain"),
        of("fine"),
        of("loose"),
    ];
    if (apart?.frame && together?.frame)
        lines.push(
            `One cast for every character: ${many(together.draws)} draws ` +
                `where a crowd each takes ${many(apart.draws)}, and a frame ` +
                `of ${ms(together.frame)} ms against ${ms(apart.frame)}.`
        );
    if (whole?.frame && suits?.frame)
        lines.push(
            `As the lobby draws: ${many(suits.triangles)} ` +
                `triangles where every mesh whole is ${many(
                    whole.triangles
                )} (${many(
                    suits.triangles / Math.max(1, suits.figures)
                )} a figure in the picture against ${many(
                    whole.triangles / Math.max(1, whole.figures)
                )}), and a frame of ${ms(suits.frame)} ms against ${ms(
                    whole.frame
                )}. The same figures as a one-mesh avatar from a file of ` +
                `${many(FILE_AVATAR)} triangles would be ${many(
                    suits.figures * FILE_AVATAR
                )}.`
        );
    if (suits?.frame && sized?.frame)
        lines.push(
            `No figure over ${many(FIGURE_TRIANGLES)} triangles (but a ` +
                `near one as many as keep it within three pixels): ${many(
                    suits.triangles
                )} triangles where each as fine as its size shows is ${many(
                    sized.triangles
                )}, and a frame of ${ms(suits.frame)} ms against ${ms(
                    sized.frame
                )}. ?triangles=0 draws by size alone for a visit to the ` +
                `lobby; ?worst=0 holds every figure to the most.`
        );
    if (sized?.frame && fine?.frame)
        lines.push(
            `To within a quarter of a pixel, as it was at first, not a ` +
                `whole one: ${many(fine.triangles)} triangles where a ` +
                `whole one is ${many(sized.triangles)}, and a frame of ` +
                `${ms(fine.frame)} ms against ${ms(sized.frame)}.`
        );
    if (suits?.frame && loose?.frame)
        lines.push(
            `With twice the leave: ${many(loose.triangles)} triangles and ` +
                `a frame of ${ms(loose.frame)} ms. ?detail=<pixels> sets ` +
                `the leave for a visit to the lobby.`
        );
    if (suits?.frame && once?.frame)
        lines.push(
            `Colours read once a vertex and not once a pixel (the same ` +
                `picture; a suit's own numbers are read by the pixel ` +
                `either way): a frame of ${ms(once.frame)} ms against ${ms(
                    suits.frame
                )}. Where it is the shorter here, ?looks=vertex does the ` +
                `same in the lobby for a visit.`
        );
    if (suits?.frame && plain?.frame)
        lines.push(
            `What the pixels cost at most: with nothing worked out for any ` +
                `pixel of a figure a frame is ${ms(plain.frame)} ms against ` +
                `${ms(suits.frame)}. No shorter shader can save more than ` +
                `the difference.`
        );
    return lines;
}

const add = (to: Element, tag: string, text = "") => {
    const made = document.createElement(tag);
    made.textContent = text;
    to.append(made);
    return made;
};
const title = document.createElement("h1");
title.textContent = "Figures: what a room costs on this machine";
panel.append(title, status);
document.body.append(panel);
say("Starting");
bench()
    .then((results) => {
        const [table, lines] = [tableOf(results), reading(results)];
        status.textContent = heading(results);
        const grid = add(panel, "table");
        table.forEach((row, at) => {
            const line = add(grid, "tr");
            row.forEach((cell, column) => {
                const made = add(line, at ? "td" : "th", cell);
                if (at && column) made.className = "count";
            });
        });
        add(panel, "p", COLUMNS).className = "note";
        const list = add(panel, "ul");
        for (const line of lines) add(list, "li", line);
        const software = /swiftshader|llvmpipe|software/i.test(results.card);
        state.__bench = {
            status: "ready",
            ...results,
            // Kept beside the other page's results, under a name of its own.
            through: `room ${results.through}`,
            heading: heading(results),
            software: software
                ? "This is a program drawing in a card's place: its times " +
                  "say nothing about a graphics card."
                : null,
            table,
            columns: COLUMNS,
            reading: lines,
        };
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
