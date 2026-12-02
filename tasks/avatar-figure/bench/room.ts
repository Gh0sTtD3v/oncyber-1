/**
 * The page the bench command opens for `--room`: a room of visitors each
 * with a look of their own, as a lobby has them, and what it costs this
 * machine to get them there and to draw them. See ../bench.ts.
 *
 * Undressed, a visitor is one of a few characters, each with a cut of
 * hair grown on it. In bodysuits, visitors are as the lobby has them:
 * bald characters, their hair the original worn from its file, each in
 * the suit its look has, drawn on its body (figure/suit.ts). Dressed,
 * they are as the lobby had them, and has them where a visit asks for
 * outfits (`?clothes=cloth`): the same in an outfit each, a mesh from a
 * file.
 *
 * Getting them there is timed stage by stage: the figure's file, the
 * characters made on the page and made by workers (with how long the
 * page stood still for either), their clothes, and the first picture of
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
    characterOf,
    createFigureCast,
    createFigureCrowd,
    createFigureMaker,
    createFigurePoses,
    loadFigure,
    standFigure,
    styleWearing,
    variedLook,
    type FigureStyle,
} from "../../../frontend/features/procedural-avatar/figure/index.ts";
import type {
    CastOutfit,
    CastStage,
} from "../../../frontend/features/procedural-avatar/figure/cast.ts";
import { castHairOf } from "../../../frontend/features/procedural-avatar/figure/castHair.ts";
import {
    loadCastOutfit,
    type TriangleCutter,
} from "../../../frontend/features/procedural-avatar/figure/castOutfit.ts";
import { DEFAULT_HAIR } from "../../../frontend/features/procedural-avatar/figure/hairFiles.ts";
import { OUTFIT_FILES } from "../../../frontend/features/procedural-avatar/figure/outfitFiles.ts";
import { hairFile } from "../../../frontend/features/procedural-avatar/figure/wearHair.ts";
import { avatarLighting } from "../../../frontend/features/lobby/webgpu/avatarLighting.ts";
import { compileInTurn } from "../../../frontend/features/lobby/webgpu/compileInTurn.ts";
import { vec4 } from "three/tsl";
import { MeshoptSimplifier } from "meshoptimizer";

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
    /** Whether they are dressed, and whether cloth is cut down by size. */
    clothes?: "whole" | "levels";
    /**
     * Whether each wears the bodysuit in place of an outfit: drawn on
     * its body, with hair from the files, cut down by size.
     */
    suits?: boolean;
    /** How much of a pixel a mesh may be off by. */
    pixels: number;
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
const WAYS: Way[] = [
    {
        id: "apart",
        name: "undressed, hair grown: each character a crowd of its own",
        by: "crowds",
        pixels: 0.25,
    },
    {
        id: "together",
        name: "undressed, hair grown: all one cast",
        by: "cast",
        pixels: 0.25,
    },
    {
        id: "dressed",
        name: "dressed, hair from files: one cast, all of it whole",
        by: "cast",
        clothes: "whole",
        pixels: 0.25,
    },
    {
        id: "levels",
        name: "dressed, clothes and hair by size: as the lobby drew",
        by: "cast",
        clothes: "levels",
        pixels: 0.25,
    },
    {
        id: "suits",
        name: "in bodysuits, hair by size: as the lobby draws",
        by: "cast",
        suits: true,
        pixels: 0.25,
    },
    {
        id: "once",
        name: "the same, colours read once a vertex and not once a pixel",
        by: "cast",
        suits: true,
        pixels: 0.25,
        once: true,
    },
    {
        id: "plain",
        name: "as the lobby draws, nothing worked out for a pixel",
        by: "cast",
        suits: true,
        pixels: 0.25,
        plain: true,
    },
    {
        id: "loose",
        name: "as the lobby draws, to within a pixel and a half",
        by: "cast",
        suits: true,
        pixels: 1.5,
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
    // hair), each visitor one of them in a look and clothes of its own.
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
    const outfitIds = [...Object.keys(OUTFIT_FILES), null];
    // Worn from a file, everyone's hair is the original, as in the lobby.
    const hairIds = [DEFAULT_HAIR];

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
    // As the lobby has them: no hair grown, so the few shapes there are.
    const bald = await stoodStill(() =>
        Promise.all(
            kinds.map((style) => maker.make(styleWearing(copy(style), null)))
        )
    );
    arriving.push([
        `the same without hair grown on them (${
            new Set(bald.made).size
        } shapes), by workers`,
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
        place.updateMatrix();
        const stance = (i * 5) % stances.length;
        const kind = i % characters;
        return {
            kind,
            look: i < characters ? kinds[kind] : variedLook(kinds[kind], i),
            outfit: outfitIds[(i * 3 + Math.floor(i / 7)) % outfitIds.length],
            hair: hairIds[(i + Math.floor(i / 5)) % hairIds.length],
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
        update(time: number, pixels: number): void;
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
    const view = (pixels: number) => ({
        camera,
        height: high * SCREEN,
        pixels,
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
    const castFor = async (
        clothes: Way["clothes"],
        once = false,
        plain = false,
        suits = false
    ) => {
        const cast = createFigureCast(bare.made.figure, {
            capacity: count,
            poses,
            looksOnce: once,
        });
        const outfits = new Map<
            string,
            Awaited<ReturnType<typeof loadCastOutfit>>
        >();
        if (clothes)
            for (const id of outfitIds)
                if (id)
                    outfits.set(
                        id,
                        await loadCastOutfit(boneNames, cast.wearer, id, {
                            levels: clothes === "levels",
                        })
                    );
        // Dressed or in suits, hair is worn from the files, lit as the
        // lobby lights avatars: one mesh a file for all who wear it.
        const hairs = new Map<string, CastOutfit>();
        if (clothes || suits) {
            let cutter: TriangleCutter | undefined;
            if (clothes === "levels" || suits) {
                await MeshoptSimplifier.ready;
                cutter = MeshoptSimplifier as TriangleCutter;
            }
            const head = boneNames.findIndex((name: string) =>
                /_C_Head$/.test(name)
            );
            for (const id of hairIds) {
                const material = new THREE.MeshLambertNodeMaterial();
                material.vertexColors = true;
                material.colorNode = vec4(cast.wearer.brows, 1);
                material.lightsNode = avatarLighting(Math.PI);
                hairs.set(
                    id,
                    castHairOf(id, await hairFile(id), head, material, cutter)
                );
            }
        }
        const characters1 = new Set<number>();
        stands.forEach((stand, i) => {
            const character =
                clothes || suits
                    ? cast.add(
                          bald.made[stand.kind],
                          (clothes &&
                              stand.outfit &&
                              outfits.get(stand.outfit)) ||
                              null,
                          [hairs.get(stand.hair)]
                      )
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
                ...[...outfits.values(), ...hairs.values()].map(
                    (worn) => worn?.material
                ),
            ])
                if (material) material.outputNode = vec4(0.7, 0.55, 0.5, 1);
        return {
            object: cast.object,
            update: (time: number, pixels: number) =>
                cast.update(time, view(pixels)),
            drawn: () => ({ ...cast.drawn }),
            ready: () =>
                Promise.all(
                    [...characters1].map((character) =>
                        cast.rehearse(compile, character)
                    )
                ),
        } satisfies Drawer;
    };
    // The hair worn from a file is fetched once, whoever wears it first.
    if (ways.some((way) => way.clothes || way.suits)) {
        say("Fetching the hair worn from a file");
        const fetched = await stoodStill(() =>
            Promise.all(hairIds.map((id) => hairFile(id)))
        );
        arriving.push([
            hairIds.length === 1
                ? "the hair file fetched and read"
                : `${hairIds.length} hair files fetched and read`,
            fetched.ms,
            fetched.still,
        ]);
    }
    /** What a cast is kept by: how its figures are dressed and drawn. */
    const castKey = (way: Pick<Way, "clothes" | "suits" | "once" | "plain">) =>
        `cast ${way.clothes ?? ""}${way.suits ? " suits" : ""}${
            way.once ? " once" : ""
        }${way.plain ? " plain" : ""}`;
    let suited = false;
    for (const [clothes, once, plain, suits] of [
        [undefined, false, false, false],
        ["whole", false, false, false],
        ["levels", false, false, false],
        [undefined, false, false, true],
        [undefined, true, false, true],
        [undefined, false, true, true],
    ] as const)
        if (
            ways.some(
                (way) =>
                    way.by === "cast" &&
                    way.clothes === clothes &&
                    !!way.suits === suits &&
                    !!way.once === once &&
                    !!way.plain === plain
            )
        ) {
            const how = `${once ? ", colours once a vertex" : ""}${
                plain ? ", pixels plain" : ""
            }`;
            say(
                clothes
                    ? `Dressing a cast (clothes ${clothes}${how})`
                    : suits
                    ? `Standing a cast in bodysuits${how}`
                    : "Standing a cast"
            );
            const made = await stoodStill(() =>
                castFor(clothes, once, plain, suits)
            );
            if (clothes === "whole")
                arriving.push([
                    `${
                        outfitIds.length - 1
                    } outfits fetched and read, and everyone dressed`,
                    made.ms,
                    made.still,
                ]);
            if (suits && !suited) {
                suited = true;
                arriving.push([
                    "everyone in a bodysuit, with nothing more to fetch",
                    made.ms,
                    made.still,
                ]);
            }
            drawers.set(castKey({ clothes, suits, once, plain }), made.made);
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
            drawer.update(clock, way.pixels);
            renderer.render(scene, camera);
            const waiting = settle();
            if (waiting) await waiting;
            into.first = performance.now() - start;
            into.shaders = written;
            debug.onNodeBuilderCreated = null;
            // Clothes and hair cut down by size come a moment later.
            await new Promise((done) => setTimeout(done, 250));
        }
        for (let frame = 0; frame < warm + timed; frame++) {
            const start = performance.now();
            drawer.update(clock, way.pixels);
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
        outfits: outfitIds.length - 1,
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
    `${results.characters} characters, ${results.outfits} outfits, each ` +
    `visitor a look of its own. ${results.through}, ${results.card}; ` +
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
    const [apart, together, dressed, levels, suits, once, plain] = [
        of("apart"),
        of("together"),
        of("dressed"),
        of("levels"),
        of("suits"),
        of("once"),
        of("plain"),
    ];
    if (apart?.frame && together?.frame)
        lines.push(
            `One cast for every character: ${many(together.draws)} draws ` +
                `where a crowd each takes ${many(apart.draws)}, and a frame ` +
                `of ${ms(together.frame)} ms against ${ms(apart.frame)}.`
        );
    if (together?.frame && dressed?.frame)
        lines.push(
            `Dressed, with hair from files, all whole: ${many(
                dressed.triangles - together.triangles
            )} more triangles than undressed with grown hair, and ${ms(
                dressed.frame - together.frame
            )} ms more a frame.`
        );
    if (dressed?.frame && levels?.frame)
        lines.push(
            `Clothes and worn hair cut down by size: ${many(
                dressed.triangles - levels.triangles
            )} fewer triangles and ${ms(
                dressed.frame - levels.frame
            )} ms less a frame.`
        );
    if (levels?.frame && suits?.frame)
        lines.push(
            `In bodysuits, drawn on their bodies, and not in outfits: ` +
                `${many(suits.draws)} draws where outfits take ${many(
                    levels.draws
                )}, ${many(suits.triangles)} triangles against ${many(
                    levels.triangles
                )}, and a frame of ${ms(suits.frame)} ms against ${ms(
                    levels.frame
                )}. No outfit is fetched or kept on the card. ` +
                `?clothes=cloth puts outfits on for a visit to the lobby.`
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
