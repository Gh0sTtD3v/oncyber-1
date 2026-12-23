// The page `oncyber look` draws one thing in: six views on one sheet, and
// the numbers of what the thing is made of.
//
// look.mjs serves this file through the game's own dev server, so it loads
// the module the way the game does and draws it with the game's own three.
// What it does not have is the game: no scene, no fog, no camera of the
// game's. The thing stands alone under plain studio light, which is the
// point. A shape that reads wrong here reads wrong everywhere.
import * as THREE from "three";
import * as extras from "./look-extras.mjs";
import {
    METAL,
    REPEATS,
    VISITOR,
    gridStep,
    gridStrong,
    pickExport,
    pickObject,
} from "./look-facts.mjs";

const options = window.__lookOptions ?? {};

/** One view on the sheet, the size it is drawn at first, and a probe's. */
const CELL = 512;
const DRAWN = 1024;
const PROBE = 256;
const GAP = 2;
const CAPTION = 64;
const COLUMNS = 3;
const ROWS = 2;

/**
 * The paper a thing is drawn on. Light reads as a drawing and shows dark
 * things; dark is the night a glow is made for.
 */
const PAPERS = {
    light: {
        paper: 0xb4bbc6,
        ground: 0xc6ccd5,
        rule: 0x9aa3b0,
        strong: 0x7b8593,
        origin: 0x566070,
        arrow: 0x39414d,
        gutter: "#1f232a",
    },
    dark: {
        paper: 0x1d2129,
        ground: 0x272c36,
        rule: 0x3a414d,
        strong: 0x4d5665,
        origin: 0x8a94a3,
        arrow: 0xd5dae2,
        gutter: "#4d5665",
    },
};
const INK = PAPERS[options.paper === "dark" ? "dark" : "light"];
const FIGURE = 0xf08a4b;
/** The arrow that marks the front, against the picture's width. */
const ARROW_SIZE = 0.035;
/** The sizes of thing, in metres, a visitor is drawn beside. */
const FIGURE_FROM = 0.6;
const FIGURE_TO = 60;

/** A mistake in what was asked: said as it is, with no stack. */
class LookError extends Error {}
const fail = (message) => {
    throw new LookError(message);
};

const nextFrame = () =>
    new Promise((done) => {
        const timer = setTimeout(done, 150);
        requestAnimationFrame(() => {
            clearTimeout(timer);
            done();
        });
    });

/** Resolves when the default loading manager has nothing left to load. */
function watchLoads() {
    const manager = THREE.DefaultLoadingManager;
    const { onStart, onLoad } = manager;
    let loading = false;
    let settled = () => {};
    manager.onStart = (...args) => {
        loading = true;
        onStart?.(...args);
    };
    manager.onLoad = (...args) => {
        loading = false;
        settled();
        onLoad?.(...args);
    };
    return (ms = 8000) =>
        loading
            ? Promise.race([
                  new Promise((done) => (settled = done)),
                  new Promise((done) => setTimeout(done, ms)),
              ])
            : Promise.resolve();
}

const materialsOf = (part) =>
    Array.isArray(part.material)
        ? part.material.filter(Boolean)
        : part.material
        ? [part.material]
        : [];

/** A glow, a decal: drawn over things, not a surface of the thing. */
const isEffect = (part) =>
    part.isSprite ||
    (materialsOf(part).length > 0 &&
        materialsOf(part).every(
            (material) => material.transparent && material.depthWrite === false
        ));

const kindOf = (part) =>
    part.isSprite
        ? "Sprite"
        : part.geometry?.type && part.geometry.type !== "BufferGeometry"
        ? part.geometry.type
        : part.type;

const SEGMENTS = [
    "widthSegments",
    "heightSegments",
    "depthSegments",
    "radialSegments",
    "tubularSegments",
    "capSegments",
    "segments",
    "thetaSegments",
    "phiSegments",
    "curveSegments",
    "detail",
];

/** The numbers a built-in geometry was made with that set its triangles. */
function detailOf(geometry) {
    const made = geometry?.parameters;
    if (!made) return "";
    // A box's `widthSegments 1` says nothing: only what was raised.
    return SEGMENTS.filter((key) => Number.isFinite(made[key]) && made[key] > 1)
        .map((key) => `${key} ${made[key]}`)
        .join(", ");
}

function trianglesOf(part) {
    if (!part.isMesh || !part.geometry) return 0;
    const geometry = part.geometry;
    let corners = geometry.index
        ? geometry.index.count
        : geometry.attributes.position?.count ?? 0;
    const range = geometry.drawRange;
    if (range && Number.isFinite(range.count))
        corners = Math.max(0, Math.min(corners - range.start, range.count));
    const triangles = Math.floor(corners / 3);
    return part.isInstancedMesh ? triangles * part.count : triangles;
}

const point = new THREE.Vector3();
const isFiniteBox = (box) =>
    [box.min, box.max].every((corner) =>
        [corner.x, corner.y, corner.z].every(Number.isFinite)
    );

/** A part's box in the thing's own space. Empty when it has no shape. */
function boxOf(part) {
    const box = new THREE.Box3();
    if (part.isSprite) {
        const scale = part.getWorldScale(new THREE.Vector3());
        const half = Math.max(scale.x, scale.y) / 2;
        const at = part.getWorldPosition(new THREE.Vector3());
        return box.set(at.clone().subScalar(half), at.clone().addScalar(half));
    }
    const geometry = part.geometry;
    const position = geometry?.attributes?.position;
    if (!position) return box;
    if (
        (part.isInstancedMesh || part.isSkinnedMesh) &&
        typeof part.computeBoundingBox === "function"
    ) {
        part.computeBoundingBox();
        return box.copy(part.boundingBox).applyMatrix4(part.matrixWorld);
    }
    if (position.count <= 40_000) {
        for (let i = 0; i < position.count; i++) {
            point.fromBufferAttribute(position, i);
            // One bad number is the whole part's fault.
            if (!Number.isFinite(point.x + point.y + point.z)) {
                box.min.set(NaN, NaN, NaN);
                return box;
            }
            box.expandByPoint(point.applyMatrix4(part.matrixWorld));
        }
        return box;
    }
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    return box.copy(geometry.boundingBox).applyMatrix4(part.matrixWorld);
}

/** How far apart two boxes are; 0 when they touch or overlap. */
function gapBetween(a, b) {
    let sum = 0;
    for (const axis of ["x", "y", "z"]) {
        const apart = Math.max(
            0,
            a.min[axis] - b.max[axis],
            b.min[axis] - a.max[axis]
        );
        sum += apart * apart;
    }
    return Math.sqrt(sum);
}

/** Everything that draws, with whether an ancestor hides it. */
function partsOf(root) {
    const shown = [];
    let hidden = 0;
    (function walk(node, visible) {
        const draws =
            node.isMesh || node.isLine || node.isPoints || node.isSprite;
        const seen = visible && node.visible;
        if (draws) seen ? shown.push(node) : hidden++;
        for (const child of node.children) walk(child, seen);
    })(root, true);
    return { shown, hidden };
}

async function loadModel(renderer) {
    const { GLTFLoader } = await extras.gltf();
    const loader = new GLTFLoader();
    // Compressed geometry and textures decode with the game's own three.
    if (extras.meshopt)
        loader.setMeshoptDecoder((await extras.meshopt()).MeshoptDecoder);
    if (extras.draco && options.decoders?.draco) {
        const { DRACOLoader } = await extras.draco();
        loader.setDRACOLoader(
            new DRACOLoader().setDecoderPath(options.decoders.draco)
        );
    }
    if (extras.ktx2 && options.decoders?.basis) {
        const { KTX2Loader } = await extras.ktx2();
        loader.setKTX2Loader(
            new KTX2Loader()
                .setTranscoderPath(options.decoders.basis)
                .detectSupport(renderer)
        );
    }
    let model;
    try {
        model = await loader.loadAsync(options.url);
    } catch (error) {
        fail(
            `${options.file} could not be read as a model: ${
                error?.message ?? error
            }`
        );
    }
    return { value: model, name: options.base, call: "" };
}

/** What was thrown, as an error whose message can be added to. */
const asError = (thrown) =>
    thrown instanceof Error ? thrown : new Error(String(thrown));
/** An error's words with no full stop of their own, to go on from. */
const wordsOf = (error) => String(error.message).replace(/[.\s]+$/, "");

async function loadExport() {
    let module;
    try {
        module = await extras.thing();
    } catch (thrown) {
        // The module's own code, run as it loads, before any export is
        // called. (A file the server could not serve is said by the server.)
        const error = asError(thrown);
        if (
            !/dynamically imported module|Failed to fetch|Outdated/i.test(
                error.message
            )
        )
            error.message = `${options.file} threw as it loaded, before ${
                options.export ?? "an export"
            } could be called: ${wordsOf(
                error
            )}. What it does as it loads (reading the page, starting the game) belongs in a function.`;
        throw error;
    }
    const names = Object.keys(module);
    const picked = pickExport({
        names,
        usable: names.filter(
            (name) =>
                typeof module[name] === "function" || module[name]?.isObject3D
        ),
        asked: options.export,
        file: options.file,
        command: options.command,
    });
    if (picked.problem) fail(picked.problem);
    const made = module[picked.name];
    const name = picked.name === "default" ? options.base : picked.name;
    if (typeof made !== "function") return { value: made, name, call: "" };
    const args = options.args ?? [];
    const call = `(${args.map((arg) => JSON.stringify(arg)).join(", ")})`;
    let value;
    try {
        value = /^class\b/.test(Function.prototype.toString.call(made))
            ? new made(...args)
            : made(...args);
        value = await value;
    } catch (thrown) {
        // The game's own error, with where it was thrown.
        const error = asError(thrown);
        error.message = `${name}${call} threw: ${wordsOf(error)}.${
            args.length
                ? ""
                : ` If it takes arguments, pass them: ${options.command} ${options.file} ${picked.name} --args "[...]"`
        }`;
        throw error;
    }
    return { value, name, call };
}

/**
 * A square of ground lines, a see-through floor, the two lines that cross
 * at the thing's origin, and an arrow that says which way is front.
 */
function groundOf(span, centre, front) {
    const group = new THREE.Group();
    const step = gridStep(span);
    const every = gridStrong(step);
    // Lines out past what the cameras frame, on whole steps.
    const steps = Math.ceil((span * 1.6) / step);
    const reach = steps * step;
    const snap = (value) => Math.round(value / step) * step;
    const cx = snap(centre.x);
    const cz = snap(centre.z);
    const thin = [];
    const strong = [];
    const origin = [];
    for (let line = -steps; line <= steps; line++) {
        const at = line * step;
        const column = Math.round((cx + at) / step);
        (column === 0 ? origin : column % every === 0 ? strong : thin).push(
            cx + at,
            0,
            cz - reach,
            cx + at,
            0,
            cz + reach
        );
        const row = Math.round((cz + at) / step);
        (row === 0 ? origin : row % every === 0 ? strong : thin).push(
            cx - reach,
            0,
            cz + at,
            cx + reach,
            0,
            cz + at
        );
    }
    for (const [positions, color] of [
        [thin, INK.rule],
        [strong, INK.strong],
        [origin, INK.origin],
    ]) {
        if (!positions.length) continue;
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute(
            "position",
            new THREE.Float32BufferAttribute(positions, 3)
        );
        const lines = new THREE.LineSegments(
            geometry,
            new THREE.LineBasicMaterial({ color, fog: false })
        );
        // A hair above the ground, so a floor at y = 0 does not hide them.
        lines.position.y = 0.0004 * span;
        group.add(lines);
    }
    // What is under the ground shows through it, dimmed.
    const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(reach * 2, reach * 2),
        new THREE.MeshBasicMaterial({
            color: INK.ground,
            transparent: true,
            opacity: 0.55,
            depthWrite: false,
            side: THREE.DoubleSide,
            fog: false,
        })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(cx, -0.0005 * span, cz);
    // Before the thing's own see-through parts: a glow is over the floor,
    // not under it.
    floor.renderOrder = -1000;
    group.add(floor);
    // The front: an arrow on the ground before the thing, pointing along +z.
    const size = span * ARROW_SIZE;
    const arrow = new THREE.BufferGeometry();
    arrow.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(
            [
                front.x + size,
                0,
                front.z + size * 1.5,
                front.x - size,
                0,
                front.z + size * 1.5,
                front.x,
                0,
                front.z + size * 4,
            ],
            3
        )
    );
    const head = new THREE.Mesh(
        arrow,
        new THREE.MeshBasicMaterial({
            color: INK.arrow,
            side: THREE.DoubleSide,
            fog: false,
        })
    );
    head.position.y = 0.001 * span;
    group.add(head);
    return { group, step };
}

/** A visitor, for scale: as tall as the avatar kit makes an avatar. */
function visitor() {
    const material = new THREE.MeshBasicMaterial({ color: FIGURE, fog: false });
    const group = new THREE.Group();
    const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.13, 0.2, VISITOR - 0.3, 14),
        material
    );
    body.position.y = (VISITOR - 0.3) / 2;
    const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.14, 14, 10),
        material
    );
    head.position.y = VISITOR - 0.14;
    group.add(body, head);
    return group;
}

const VIEWS = [
    { name: "three-quarter", from: [0.62, 0.42, 0.66], lens: "persp" },
    { name: "front", from: [0, 0, 1] },
    { name: "right", from: [1, 0, 0] },
    {
        name: "three-quarter from behind",
        from: [-0.62, 0.42, -0.66],
        lens: "persp",
    },
    { name: "back", from: [0, 0, -1] },
    { name: "top", from: [0, 1, 0], up: [0, 0, -1] },
];

/** A camera for one view that holds all of `box`. */
function cameraFor(view, box) {
    const centre = box.getCenter(new THREE.Vector3());
    const radius = Math.max(
        box.getSize(new THREE.Vector3()).length() / 2,
        1e-4
    );
    const from = new THREE.Vector3(...view.from).normalize();
    const corners = [];
    for (const x of [box.min.x, box.max.x])
        for (const y of [box.min.y, box.max.y])
            for (const z of [box.min.z, box.max.z])
                corners.push(new THREE.Vector3(x, y, z));
    const aim = (camera, distance) => {
        camera.up.set(...(view.up ?? [0, 1, 0]));
        camera.position.copy(centre).addScaledVector(from, distance);
        camera.lookAt(centre);
        camera.updateMatrixWorld(true);
    };
    if (view.lens === "persp") {
        const half = (15 * Math.PI) / 180;
        const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 1000);
        let distance = radius / Math.sin(half);
        // Closer until the corners fill nine tenths of the frame.
        for (let pass = 0; pass < 8; pass++) {
            camera.near = Math.max(distance / 500, 1e-4);
            camera.far = distance + radius * 6;
            camera.updateProjectionMatrix();
            aim(camera, distance);
            const reach = Math.max(
                ...corners.map((corner) => {
                    const seen = corner.clone().project(camera);
                    return Math.max(Math.abs(seen.x), Math.abs(seen.y));
                })
            );
            if (Math.abs(reach - 0.9) < 0.01) break;
            distance *= Math.min(1.6, Math.max(0.6, reach / 0.9));
        }
        // The near plane as far out as the picture allows: half way to
        // the nearest thing in it, a corner or the ground at the frame's
        // lower edge. A near plane at the lens leaves so little depth for
        // a wide scene that the ground and a floor 2 cm under it flicker
        // through each other.
        const forward = camera.getWorldDirection(new THREE.Vector3());
        let nearest = distance;
        for (const corner of corners)
            nearest = Math.min(
                nearest,
                corner.clone().sub(camera.position).dot(forward)
            );
        const down = Math.asin(Math.min(1, Math.max(-1, -forward.y))) + half;
        if (camera.position.y > 0 && down > 0)
            nearest = Math.min(
                nearest,
                (camera.position.y / Math.sin(Math.min(down, Math.PI / 2))) *
                    Math.cos(half)
            );
        camera.near = Math.max(nearest / 2, distance / 500, 1e-4);
        camera.updateProjectionMatrix();
        return camera;
    }
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 1000);
    aim(camera, radius * 3 + 1);
    const right = new THREE.Vector3().setFromMatrixColumn(
        camera.matrixWorld,
        0
    );
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    let half = 1e-4;
    for (const corner of corners) {
        const off = corner.clone().sub(centre);
        half = Math.max(half, Math.abs(off.dot(right)), Math.abs(off.dot(up)));
    }
    half /= 0.9;
    camera.left = camera.bottom = -half;
    camera.right = camera.top = half;
    camera.far = radius * 6 + 2;
    camera.updateProjectionMatrix();
    return camera;
}

async function rendererFor(nodes) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = DRAWN;
    if (!nodes) {
        const renderer = new THREE.WebGLRenderer({
            canvas,
            antialias: true,
            preserveDrawingBuffer: true,
        });
        renderer.setPixelRatio(1);
        renderer.setSize(DRAWN, DRAWN, false);
        return {
            renderer,
            canvas,
            kind: "webgl",
            calls: () => ({
                calls: renderer.info.render.calls,
                triangles: renderer.info.render.triangles,
            }),
            read(target) {
                const pixels = new Uint8Array(target.width * target.height * 4);
                renderer.readRenderTargetPixels(
                    target,
                    0,
                    0,
                    target.width,
                    target.height,
                    pixels
                );
                return pixels;
            },
        };
    }
    if (!extras.webgpu)
        fail(
            "this thing has node materials (TSL), which need three r167 or later; the game's three is older."
        );
    const { WebGPURenderer } = await extras.webgpu();
    // The WebGL 2 backend: it draws the same nodes, and it is there in
    // every headless browser.
    const renderer = new WebGPURenderer({
        canvas,
        antialias: true,
        forceWebGL: true,
    });
    await renderer.init();
    renderer.setPixelRatio(1);
    renderer.setSize(DRAWN, DRAWN, false);
    return {
        renderer,
        canvas,
        kind: "webgl, node materials",
        calls: () => ({
            calls:
                renderer.info.render.drawCalls ??
                renderer.info.render.calls ??
                0,
            triangles: renderer.info.render.triangles ?? 0,
        }),
        read: (target) =>
            renderer.readRenderTargetPixelsAsync(
                target,
                0,
                0,
                target.width,
                target.height
            ),
    };
}

async function main() {
    const idle = watchLoads();
    const isModel = Boolean(options.model);
    // A model's compressed textures ask the renderer what it can read, so
    // it comes first; a model's materials are never nodes.
    let stage = isModel ? await rendererFor(false) : null;
    const loaded = isModel
        ? await loadModel(stage.renderer)
        : await loadExport();
    const picked = pickObject(loaded.value);
    if (picked.problem) fail(`${loaded.name}${loaded.call}: ${picked.problem}`);
    let thing = picked.object;
    if (picked.objects) {
        thing = new THREE.Group();
        thing.add(...picked.objects);
    }
    let title = `${loaded.name}${loaded.call}`;
    if (options.part) {
        const part = thing.getObjectByName(options.part);
        if (!part) {
            const named = [];
            thing.traverse((node) => {
                if (node.name && !named.includes(node.name))
                    named.push(node.name);
            });
            fail(
                `${title} has nothing named "${options.part}". ${
                    named.length
                        ? `Its named parts: ${named.slice(0, 16).join(", ")}${
                              named.length > 16 ? ", ..." : ""
                          }.`
                        : "None of its parts has a name: set `.name` on the one to look at."
                }`
            );
        }
        // The part as it was made, at its own origin.
        part.removeFromParent();
        part.position.set(0, 0, 0);
        part.quaternion.identity();
        thing = part;
        title += ` > ${options.part}`;
    }

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(INK.paper);
    scene.add(thing);
    scene.updateMatrixWorld(true);
    await idle();

    // Its own lights would light it twice.
    const lights = [];
    thing.traverse((node) => node.isLight && lights.push(node));
    if (!options.ownLight) for (const light of lights) light.visible = false;

    const { shown, hidden } = partsOf(thing);
    if (!shown.length)
        fail(
            `${title} has nothing to draw: no mesh, line, points or sprite in it${
                hidden ? ` (${hidden} set invisible)` : ""
            }.`
        );

    // Each part: where it is, what it costs.
    const parts = shown.map((part) => ({
        part,
        box: boxOf(part),
        triangles: trianglesOf(part),
        effect: isEffect(part),
    }));
    const broken = parts.filter(
        ({ box }) => !box.isEmpty() && !isFiniteBox(box)
    );
    const sound = parts.filter(({ box }) => !box.isEmpty() && isFiniteBox(box));
    if (!sound.length) {
        // A size that was never given is the usual reason for NaN.
        const bare = !options.model && !(options.args ?? []).length;
        fail(
            broken.length
                ? `${title} cannot be drawn: its positions are not numbers (NaN).${
                      bare
                          ? ` It was called with no arguments: if it takes some, pass them, as in ${
                                options.command
                            } ${options.file}${
                                options.export ? ` ${options.export}` : ""
                            } --args "[1.75]"`
                          : ""
                  }`
                : `${title} cannot be drawn: its geometry is empty.`
        );
    }
    const whole = new THREE.Box3();
    for (const { box } of sound) whole.union(box);

    // What it is measured and framed by: its surfaces and lines. A glow
    // around a lamp and stars over a yard are part of the thing and are
    // drawn, but a lamp is not as wide as its glow, and a picture framed
    // on the stars shows the yard as a dot.
    const framing = sound.filter(
        ({ part, effect }) => !effect && (part.isMesh || part.isLine)
    );
    const body = new THREE.Box3();
    for (const { box } of framing.length ? framing : sound) body.union(box);
    const framed = body.clone();
    // `--span`: that many metres around its origin, and as many up.
    if (options.span > 0) {
        const half = options.span / 2;
        const low = Math.max(framed.min.y, -half);
        const column = new THREE.Box3(
            new THREE.Vector3(-half, low, -half),
            new THREE.Vector3(half, low + options.span, half)
        );
        const all = framed.clone();
        framed.makeEmpty();
        for (const { box } of framing.length ? framing : sound)
            if (box.intersectsBox(column))
                framed.union(box.clone().intersect(column));
        if (framed.isEmpty())
            fail(
                `nothing of ${title} is within ${
                    options.span
                } m of its origin: it reaches from x ${all.min.x.toFixed(
                    1
                )} to ${all.max.x.toFixed(1)} and z ${all.min.z.toFixed(
                    1
                )} to ${all.max.z.toFixed(1)}.`
            );
    }
    const extent = framed.getSize(new THREE.Vector3());
    const largest = Math.max(extent.x, extent.y, extent.z, 1e-4);

    const nodes = sound.some(({ part }) =>
        materialsOf(part).some((material) => material.isNodeMaterial)
    );
    stage ??= await rendererFor(nodes);
    const { renderer, canvas } = stage;

    // Alone, as it is: what one frame of it costs.
    const quarter = cameraFor(VIEWS[0], whole);
    if (!options.ownLight) addLights(scene);
    renderer.setSize(64, 64, false);
    renderer.render(scene, quarter);
    await nextFrame();
    renderer.render(scene, quarter);
    const cost = stage.calls();

    // The stage: ground, the front, a visitor beside it.
    const view = framed.clone();
    // A visitor for scale, where one reads: beside a coin it fills the
    // picture, beside a city it is two pixels.
    const figure =
        largest >= FIGURE_FROM && largest <= FIGURE_TO ? visitor() : null;
    if (figure) {
        // Off its front left corner: beside it from every side, never
        // before it.
        const away = Math.max(0.35, largest * 0.06) + 0.2;
        figure.position.set(framed.min.x - away, 0, framed.max.z + away);
        scene.add(figure);
        view.union(new THREE.Box3().setFromObject(figure));
    }
    const span = Math.max(...view.getSize(new THREE.Vector3()).toArray(), 1e-4);
    const ground = groundOf(
        span,
        view.getCenter(new THREE.Vector3()),
        new THREE.Vector3(
            (framed.min.x + framed.max.x) / 2,
            0,
            Math.max(framed.max.z, figure ? figure.position.z + 0.2 : -Infinity)
        )
    );
    scene.add(ground.group);
    // Room for the arrow in front of it.
    view.max.z = Math.max(view.max.z, framed.max.z) + span * ARROW_SIZE * 4.5;

    // The sheet.
    const sheet = document.createElement("canvas");
    sheet.width = COLUMNS * CELL + (COLUMNS + 1) * GAP;
    sheet.height = ROWS * CELL + (ROWS + 1) * GAP + CAPTION;
    const paper = sheet.getContext("2d");
    paper.fillStyle = INK.gutter;
    paper.fillRect(0, 0, sheet.width, sheet.height);
    paper.fillStyle = "#1f232a";
    paper.fillRect(0, sheet.height - CAPTION, sheet.width, CAPTION);
    paper.imageSmoothingQuality = "high";
    const cameras = VIEWS.map((one) => cameraFor(one, view));
    renderer.setSize(DRAWN, DRAWN, false);
    // Once to make the materials, then for the picture.
    renderer.render(scene, cameras[0]);
    await nextFrame();
    const font =
        "system-ui, -apple-system, 'Segoe UI', Roboto, 'DejaVu Sans', sans-serif";
    VIEWS.forEach((one, index) => {
        renderer.render(scene, cameras[index]);
        const x = GAP + (index % COLUMNS) * (CELL + GAP);
        const y = GAP + Math.floor(index / COLUMNS) * (CELL + GAP);
        paper.drawImage(canvas, x, y, CELL, CELL);
        paper.font = `600 15px ${font}`;
        const label =
            one.name === "top" ? "top (front at the bottom)" : one.name;
        const wide = paper.measureText(label).width + 16;
        paper.fillStyle = "rgba(255,255,255,0.82)";
        paper.fillRect(x + 8, y + 8, wide, 24);
        paper.fillStyle = "#1f232a";
        paper.textBaseline = "middle";
        paper.fillText(label, x + 16, y + 21);
    });

    // Faces seen from behind: the same six views, the thing alone, front
    // faces green and back faces red. Where red is nearest, a one-sided
    // material draws nothing and the game shows a hole.
    ground.group.visible = false;
    if (figure) figure.visible = false;
    const behind = await measureBehind({ stage, scene, cameras, parts: sound });

    const size = body.getSize(new THREE.Vector3());
    const facts = {
        name: options.part ? `${loaded.name}-${options.part}` : loaded.name,
        title: `${title}  ${options.file}`,
        size: size.toArray(),
        min: body.min.toArray(),
        max: body.max.toArray(),
        framed:
            options.span > 0
                ? { span: options.span, whole: size.toArray() }
                : null,
        triangles:
            cost.triangles ||
            sound.reduce((sum, one) => sum + one.triangles, 0),
        drawCalls: cost.calls,
        meshes: shown.filter((part) => part.isMesh).length,
        lines: shown.filter((part) => part.isLine).length,
        points: shown.filter((part) => part.isPoints).length,
        sprites: shown.filter((part) => part.isSprite).length,
        hidden,
        ...materialFacts(shown),
        heaviest: heaviest(sound),
        repeats: repeats(shown),
        behind: behind.views,
        behindParts: behind.parts,
        cards: behind.cards,
        apart: apart(sound, largest),
        broken: broken.map(({ part }) => ({ name: label(part) })),
        lights: lights.length,
        ownLight: Boolean(options.ownLight),
        // Parts that add their light to what is behind them: a glow.
        glows: shown.filter((part) =>
            materialsOf(part).some(
                (material) => material.blending === THREE.AdditiveBlending
            )
        ).length,
        paper: options.paper === "dark" ? "dark" : "light",
        figure: Boolean(figure),
        grid: ground.step,
        renderer: stage.kind,
        three: THREE.REVISION,
    };

    paper.textBaseline = "alphabetic";
    paper.fillStyle = "#f2f4f7";
    paper.font = `600 17px ${font}`;
    const top = ROWS * CELL + (ROWS + 1) * GAP;
    const number = (value) => Number(value.toFixed(2));
    paper.fillText(
        `${title}   ${number(size.x)} x ${number(size.y)} x ${number(
            size.z
        )} m (wide, tall, deep)   ${facts.triangles.toLocaleString(
            "en-US"
        )} triangles   ${facts.drawCalls} draw call${
            facts.drawCalls === 1 ? "" : "s"
        }`,
        12,
        top + 26,
        sheet.width - 24
    );
    paper.fillStyle = "#aab2be";
    paper.font = `400 14px ${font}`;
    paper.fillText(
        `Grid squares: ${ground.step} m.${
            figure ? ` The orange figure is a ${VISITOR} m visitor.` : ""
        } The two boldest lines cross at its origin. The arrow on the ground points to its front (+z).`,
        12,
        top + 49,
        sheet.width - 24
    );
    return { png: sheet.toDataURL("image/png"), facts };
}

/** Plain studio light: a sky, a key from the front right, a fill behind. */
function addLights(scene) {
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8d939e, 1.7));
    const key = new THREE.DirectionalLight(0xffffff, 2.3);
    key.position.set(4, 8, 6);
    const fill = new THREE.DirectionalLight(0xffffff, 0.8);
    fill.position.set(-6, 3, -5);
    scene.add(key, fill);
}

/** A part as a message names it: its own name, and what it is made with. */
const label = (part) => {
    const kind = kindOf(part);
    if (!part.name) return kind;
    // A model's parts are all "Mesh": the name says more alone.
    return kind === "Mesh" ? `"${part.name}"` : `"${part.name}" (${kind})`;
};

function materialFacts(shown) {
    const materials = new Set();
    const geometries = new Set();
    const textures = new Map();
    const metal = new Set();
    for (const part of shown) {
        if (part.geometry) geometries.add(part.geometry.uuid);
        for (const material of materialsOf(part)) {
            materials.add(material.uuid);
            for (const value of Object.values(material))
                if (value?.isTexture) textures.set(value.uuid, value);
            // Metal shows what is around it, and here nothing is.
            if (material.metalness >= METAL && !material.envMap)
                metal.add(material.uuid);
        }
    }
    let bytes = 0;
    let largest = null;
    // A texture with no picture: its file did not come, or none was given.
    let empty = 0;
    for (const texture of textures.values()) {
        const image = texture.image;
        const width = image?.videoWidth ?? image?.width ?? 0;
        const height = image?.videoHeight ?? image?.height ?? 0;
        if (!width || !height) {
            empty++;
            continue;
        }
        // A compressed texture is as large as its levels are.
        const levels = texture.isCompressedTexture
            ? (texture.mipmaps ?? []).reduce(
                  (sum, level) => sum + (level.data?.byteLength ?? 0),
                  0
              )
            : 0;
        bytes +=
            levels ||
            width * height * 4 * (texture.generateMipmaps ? 4 / 3 : 1);
        if (!largest || width * height > largest.width * largest.height)
            largest = { width, height };
    }
    return {
        materials: materials.size,
        metal: metal.size,
        geometries: geometries.size,
        textures: {
            count: textures.size,
            empty,
            bytes: Math.round(bytes),
            largest: largest ?? { width: 0, height: 0 },
        },
    };
}

/** The three kinds of part that cost the most triangles. */
function heaviest(parts) {
    const kinds = new Map();
    for (const { part, triangles } of parts) {
        if (!triangles) continue;
        const detail = detailOf(part.geometry);
        // A merged or loaded geometry has no kind: its part's name says
        // more than "Mesh".
        const name = kindOf(part) === "Mesh" ? label(part) : kindOf(part);
        const key = `${name}|${detail}`;
        const kind = kinds.get(key) ?? { name, detail, count: 0, triangles: 0 };
        kind.count += part.isInstancedMesh ? part.count : 1;
        kind.triangles += triangles;
        kinds.set(key, kind);
    }
    return [...kinds.values()]
        .sort((a, b) => b.triangles - a.triangles)
        .slice(0, 3);
}

/** The same geometry and material drawn as many separate meshes. */
function repeats(shown) {
    const groups = new Map();
    for (const part of shown) {
        if (!part.isMesh || part.isInstancedMesh || part.isSkinnedMesh)
            continue;
        const key = `${part.geometry?.uuid}|${materialsOf(part)
            .map((material) => material.uuid)
            .join(",")}`;
        const group = groups.get(key) ?? { name: kindOf(part), count: 0 };
        group.count++;
        groups.set(key, group);
    }
    return [...groups.values()]
        .filter((group) => group.count >= REPEATS)
        .sort((a, b) => b.count - a.count)
        .slice(0, 3);
}

/**
 * Groups of parts that touch no other part, by a near miss: a hat a hand
 * above its post. Parts whose boxes meet are one group; a group is told
 * when the nearest part outside it is near and not touching. A gap wider
 * than a tenth of the thing is plain in the picture, and often meant (a
 * moon over a yard).
 *
 * Boxes can only miss a gap, never make one: two parts whose boxes are
 * apart are apart, by at least that much.
 */
function apart(parts, largest) {
    const solid = parts.filter((one) => !one.effect && one.part.isMesh);
    const none = { groups: 0, gaps: null, found: [] };
    const count = solid.length;
    if (count < 2 || count > 1200) return none;
    const least = Math.max(0.01, largest * 0.01);
    const most = largest * 0.1;
    const group = solid.map((_, index) => index);
    const of = (index) => {
        while (group[index] !== index)
            index = group[index] = group[group[index]];
        return index;
    };
    const gaps = new Float32Array(count * count);
    for (let a = 0; a < count; a++)
        for (let b = a + 1; b < count; b++) {
            const gap = gapBetween(solid[a].box, solid[b].box);
            gaps[a * count + b] = gap;
            if (gap <= least) group[of(a)] = of(b);
        }
    // Each group: its parts, the box around them, the nearest part outside.
    const groups = new Map();
    solid.forEach((one, index) => {
        const key = of(index);
        const entry = groups.get(key) ?? {
            key,
            parts: [],
            box: new THREE.Box3(),
            gap: Infinity,
            nearest: -1,
        };
        entry.parts.push(index);
        entry.box.union(one.box);
        groups.set(key, entry);
    });
    if (groups.size < 2) return none;
    for (let a = 0; a < count; a++)
        for (let b = a + 1; b < count; b++) {
            const first = groups.get(of(a));
            const second = groups.get(of(b));
            if (first === second) continue;
            const gap = gaps[a * count + b];
            if (gap < first.gap) Object.assign(first, { gap, nearest: b });
            if (gap < second.gap) Object.assign(second, { gap, nearest: a });
        }
    const reach = (box) => box.getSize(new THREE.Vector3()).length();
    const where = (box) => {
        const at = box.getCenter(new THREE.Vector3());
        return [at.x, at.y, at.z]
            .map((value) => Number(value.toFixed(2)))
            .join(", ");
    };
    // The body is the group that reaches furthest: the rest stand apart
    // from it, or from each other.
    const body = [...groups.values()].sort(
        (a, b) => reach(b.box) - reach(a.box)
    )[0];
    const chief = (entry) =>
        solid[
            [...entry.parts].sort(
                (a, b) => reach(solid[b].box) - reach(solid[a].box)
            )[0]
        ];
    const named = (entry) =>
        `${label(chief(entry).part)}${
            entry.parts.length > 1 ? ` and ${entry.parts.length - 1} more` : ""
        } at ${where(entry.box)}`;
    const told = [];
    for (const one of groups.values()) {
        if (one === body || !(one.gap > least && one.gap <= most)) continue;
        const other = groups.get(of(one.nearest));
        // Two groups that are each other's nearest are one gap, told of
        // the smaller.
        if (other !== body && groups.get(of(other.nearest)) === one) {
            const [mine, theirs] = [reach(one.box), reach(other.box)];
            if (theirs < mine || (theirs === mine && other.key < one.key))
                continue;
        }
        told.push({
            name: named(one),
            parts: one.parts.length,
            nearest: named(other),
            gap: one.gap,
        });
    }
    if (!told.length) return none;
    told.sort((a, b) => a.gap - b.gap);
    return {
        groups: told.length,
        gaps: [told[0].gap, told[told.length - 1].gap],
        found: told.slice(0, 3),
    };
}

/** True for a card: a geometry with no thickness, like a plane or a disc. */
function isFlat(geometry) {
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const size = geometry.boundingBox.getSize(new THREE.Vector3());
    const [thin, , wide] = size.toArray().sort((a, b) => a - b);
    return thin <= wide * 1e-4;
}

/**
 * Per view, how much of what shows is the back of a one-sided face, and
 * whose. A card (a plane, a disc) is told apart from a solid: a card not
 * seen from behind is right for a backdrop, a solid seen from behind is a
 * shape turned inside out or left open.
 *
 * Each view is drawn twice into one target: the fronts in green, then over
 * the same depths every judged part's backs in a colour that names the
 * part. Where a back is nearest, a one-sided material draws nothing.
 *
 * The target has one sample a pixel. On the canvas the browser smooths
 * edges with several, and may keep one depth for all of them between two
 * draws, which lets a back through along every edge: a fence of thin
 * pickets then reads as one tenth holes.
 */
async function measureBehind({ stage, scene, cameras, parts }) {
    const { renderer } = stage;
    const flat = { fog: false, toneMapped: false };
    const front = new THREE.MeshBasicMaterial({
        ...flat,
        color: 0x00ff00,
        side: THREE.FrontSide,
    });
    const both = new THREE.MeshBasicMaterial({
        ...flat,
        color: 0x00ff00,
        side: THREE.DoubleSide,
    });
    // One-sided surfaces are judged; two-sided ones only stand in the way.
    const judged = [];
    const others = [];
    const kept = new Map();
    const visible = new Map();
    for (const { part, effect } of parts) {
        visible.set(part, part.visible);
        if (!part.isMesh || effect) {
            part.visible = false;
            continue;
        }
        kept.set(part, part.material);
        const oneSided =
            judged.length < 65_000 &&
            materialsOf(part).some(
                (material) => material.side === THREE.FrontSide
            );
        if (!oneSided) {
            others.push(part);
            continue;
        }
        // Red says "a back"; green and blue carry which part's.
        const id = judged.length;
        const back = new THREE.MeshBasicMaterial({
            ...flat,
            side: THREE.BackSide,
            // Level with a front face is not in front of it.
            depthFunc: THREE.LessDepth,
        });
        back.color.setRGB(1, (id >> 8) / 255, (id & 255) / 255);
        judged.push({ part, back, card: isFlat(part.geometry), seen: 0 });
    }
    // A colour as the scene's background clears at every draw and would
    // wipe the fronts before the backs are drawn over them.
    const background = scene.background;
    scene.background = null;
    const clearColor = renderer.getClearColor(new THREE.Color());
    const clearAlpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 1);
    const autoClear = renderer.autoClear;
    const target = new THREE.WebGLRenderTarget(PROBE, PROBE, {
        depthBuffer: true,
        samples: 0,
    });
    const views = [];
    const cardViews = [];
    try {
        for (const [index, one] of VIEWS.entries()) {
            renderer.setRenderTarget(target);
            renderer.autoClear = true;
            for (const { part } of judged) part.material = front;
            for (const part of others) {
                part.material = both;
                part.visible = true;
            }
            renderer.render(scene, cameras[index]);
            // Again over the same depths: the backs, where they are nearest.
            renderer.autoClear = false;
            for (const { part, back } of judged) part.material = back;
            for (const part of others) part.visible = false;
            renderer.render(scene, cameras[index]);
            const pixels = await stage.read(target);
            let fronts = 0;
            let backs = 0;
            let cards = 0;
            for (let i = 0; i < pixels.length; i += 4) {
                if (pixels[i] > 128) {
                    const whose = judged[(pixels[i + 1] << 8) | pixels[i + 2]];
                    if (!whose) continue;
                    whose.seen++;
                    whose.card ? cards++ : backs++;
                } else if (pixels[i + 1] > 128) fronts++;
            }
            const all = fronts + backs + cards;
            views.push({
                view: one.name,
                share: backs >= 16 ? backs / all : 0,
            });
            if (cards >= 16)
                cardViews.push({ view: one.name, share: cards / all });
        }
    } finally {
        renderer.setRenderTarget(null);
        renderer.autoClear = autoClear;
        renderer.setClearColor(clearColor, clearAlpha);
        scene.background = background;
        for (const [part, material] of kept) part.material = material;
        for (const [part, was] of visible) part.visible = was;
        target.dispose();
        front.dispose();
        both.dispose();
        for (const { back } of judged) back.dispose();
    }
    // Whose backs showed most, by kind.
    const named = (card) => {
        const kinds = new Map();
        for (const one of judged)
            if (one.card === card && one.seen)
                kinds.set(
                    label(one.part),
                    (kinds.get(label(one.part)) ?? 0) + one.seen
                );
        return [...kinds.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 3)
            .map(([name]) => name);
    };
    return {
        views,
        parts: named(false),
        cards: cardViews.length
            ? { views: cardViews, parts: named(true) }
            : null,
    };
}

main().then(
    (result) => {
        window.__lookResult = result;
    },
    (error) => {
        window.__lookResult = {
            error: {
                message: String(error?.message ?? error),
                // A mistake in what was asked has no place in the source.
                stack:
                    error instanceof LookError
                        ? ""
                        : String(error?.stack ?? ""),
            },
        };
    }
);
