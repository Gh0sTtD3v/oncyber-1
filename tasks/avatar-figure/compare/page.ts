/**
 * The page the compare tool opens: it draws a figure in a style from a
 * fixed set of views, or lays pictures out side by side. See ../compare.ts.
 */
import * as THREE from "three/webgpu";
import {
    dot,
    float as f32,
    mix,
    normalView,
    normalize,
    positionView,
    pow,
    saturate,
    select,
    smoothstep,
    texture,
    vec3,
} from "three/tsl";
import { VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
    FIGURE_STYLES,
    STAGEHAND_STYLE,
    STANCES,
    createFigureCrowd,
    createFigurePoses,
    loadFigure,
    standFigure,
    styleWearing,
    variedLook,
    wearHair,
    BODYSUIT,
    DEFAULT_HAIR,
} from "../../../frontend/features/procedural-avatar/figure/index.ts";
import {
    BODY_SPAN,
    EAR_VIEW,
    EYE_VIEW,
    FACE_SPAN,
    FACE_SPAN_WITH_HAIR,
    NOSE_VIEW,
    PROFILE_VIEW,
} from "./views.ts";

const params = new URLSearchParams(location.search);
const state = window as unknown as { __compare?: unknown };

/** Lines to measure a picture by. */
interface Grid {
    /** Where in the tile the count starts, and what it starts at. */
    origin: [number, number];
    from: [number, number];
    /** Pixels of the tile to one of what is counted. */
    unit: number;
    /** Which way the count goes up: 1 to the right, -1 to the left. */
    across: number;
    /** 1 if it goes up towards the top of the tile, -1 if down. */
    up: number;
    /** How far apart the lines are, and how many to each numbered one. */
    step: number;
    numbered: number;
    /** Decimal places in the numbers. */
    places: number;
}

function drawGrid(
    ctx: CanvasRenderingContext2D,
    grid: Grid,
    [x, y, w, h]: number[]
) {
    ctx.font = "13px sans-serif";
    ctx.lineWidth = 1;
    const lines = (
        start: number,
        size: number,
        origin: number,
        from: number,
        direction: number,
        draw: (at: number, value: number, style: string, name: boolean) => void
    ) => {
        // Every multiple of the step that falls inside the tile.
        const ends = [0, size].map(
            (edge) => from + ((edge - origin) * direction) / grid.unit
        );
        const first = Math.ceil(Math.min(...ends) / grid.step);
        const last = Math.floor(Math.max(...ends) / grid.step);
        for (let k = first; k <= last; k++) {
            const value = k * grid.step;
            const numbered = k % grid.numbered === 0;
            draw(
                start + origin + (value - from) * grid.unit * direction,
                value,
                !k
                    ? "rgba(255,0,255,0.9)"
                    : numbered
                    ? "rgba(0,255,255,0.75)"
                    : "rgba(0,255,255,0.3)",
                numbered
            );
        }
    };
    const stroke = (x0: number, y0: number, x1: number, y1: number) => {
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
    };
    lines(
        x,
        w,
        grid.origin[0],
        grid.from[0],
        grid.across,
        (at, value, style, name) => {
            ctx.strokeStyle = style;
            stroke(at, y, at, y + h);
            ctx.fillStyle = "#ffff00";
            if (name)
                ctx.fillText(value.toFixed(grid.places), at + 3, y + h - 6);
        }
    );
    lines(
        y,
        h,
        grid.origin[1],
        grid.from[1],
        -grid.up,
        (at, value, style, name) => {
            ctx.strokeStyle = style;
            stroke(x, at, x + w, at);
            ctx.fillStyle = "#ffff00";
            if (name) ctx.fillText(value.toFixed(grid.places), x + 4, at - 3);
        }
    );
}

/**
 * Draw the outline of what a picture shows over a tile: for each of its
 * rows, where what is not its background (the colour of its top left
 * corner) begins and ends.
 */
async function drawOutline(
    ctx: CanvasRenderingContext2D,
    src: string,
    flip: boolean | undefined,
    [x, y, w, h]: number[]
) {
    const image = new Image();
    image.src = src;
    await image.decode();
    const [across, down] = [image.naturalWidth, image.naturalHeight];
    const canvas = document.createElement("canvas");
    canvas.width = across;
    canvas.height = down;
    const own = canvas.getContext("2d", { willReadFrequently: true });
    own.drawImage(image, 0, 0);
    const { data } = own.getImageData(0, 0, across, down);
    const differs = (i: number, j: number) => {
        const at = (j * across + i) * 4;
        return (
            Math.abs(data[at] - data[0]) +
                Math.abs(data[at + 1] - data[1]) +
                Math.abs(data[at + 2] - data[2]) >
            36
        );
    };
    const edges: [number, number][][] = [[], []];
    for (let j = 0; j < down; j++) {
        let first = 0;
        while (first < across && !differs(first, j)) first++;
        if (first === across) continue;
        let last = across - 1;
        while (!differs(last, j)) last--;
        edges[0].push([first, j]);
        edges[1].push([last + 1, j]);
    }
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(0,200,255,0.95)";
    for (const edge of edges) {
        ctx.beginPath();
        edge.forEach(([i, j], n) => {
            const px = x + ((flip ? across - i : i) / across) * w;
            const py = y + ((j + 0.5) / down) * h;
            // A new stroke after a gap, or where the edge jumps.
            const apart = n
                ? Math.hypot(i - edge[n - 1][0], j - edge[n - 1][1])
                : Infinity;
            if (apart > 12) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        });
        ctx.stroke();
    }
}

/** Pictures side by side on one canvas, with labels and measuring grids. */
async function sheet(spec: {
    width: number;
    height: number;
    tiles: {
        src: string;
        /** The part of the picture to show; all of it if left out. */
        crop?: [number, number, number, number];
        at: [number, number, number, number];
        label?: string;
        /** Shown as in a mirror, left for right. */
        flip?: boolean;
        /** Lines over the tile to measure by. */
        grid?: Grid;
        /**
         * Another picture, framed as this one is, whose outline is drawn
         * over this one: the edge of whatever in it is not background.
         */
        outline?: { src: string; flip?: boolean };
    }[];
}) {
    const canvas = document.createElement("canvas");
    canvas.width = spec.width;
    canvas.height = spec.height;
    document.body.append(canvas);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, spec.width, spec.height);
    ctx.imageSmoothingQuality = "high";
    const sizes: Record<string, [number, number]> = {};
    for (const tile of spec.tiles) {
        const image = new Image();
        image.src = tile.src;
        await image.decode();
        sizes[tile.src] = [image.naturalWidth, image.naturalHeight];
        const [x, y, w, h] = tile.at;
        const crop = tile.crop || [
            0,
            0,
            image.naturalWidth,
            image.naturalHeight,
        ];
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, w, h);
        ctx.clip();
        if (tile.flip) {
            ctx.save();
            ctx.translate(2 * x + w, 0);
            ctx.scale(-1, 1);
        }
        ctx.drawImage(image, crop[0], crop[1], crop[2], crop[3], x, y, w, h);
        if (tile.flip) ctx.restore();
        if (tile.outline)
            await drawOutline(ctx, tile.outline.src, tile.outline.flip, [
                x,
                y,
                w,
                h,
            ]);
        if (tile.grid) drawGrid(ctx, tile.grid, [x, y, w, h]);
        ctx.restore();
        if (tile.label) {
            ctx.fillStyle = "rgba(245,237,240,0.92)";
            ctx.fillRect(x, y, Math.min(w, 14 + tile.label.length * 11), 30);
            ctx.fillStyle = "#3c2832";
            ctx.font = "18px sans-serif";
            ctx.fillText(tile.label, x + 8, y + 21);
        }
    }
    return { sizes };
}

/**
 * Try another model's hair on: everything of the model's that is hair,
 * made the size of this head and set on it. It is shaded plainly, in one
 * colour, to judge its shape by.
 */
async function tryHair(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    vrm: any,
    scene: THREE.Scene,
    colour: string
) {
    const loader = new GLTFLoader();
    loader.register((parser) => {
        const plugin = new VRMLoaderPlugin(parser);
        // As the lobby loads avatars: plain materials, which are
        // replaced below anyway.
        const toon = plugin.mtoonMaterialPlugin;
        toon.getMaterialType = () => null;
        toon.extendMaterialParams = async () => {};
        return plugin;
    });
    const donor = (await loader.loadAsync("/hair.vrm")).userData.vrm;
    VRMUtils.rotateVRM0(donor);
    const tint = new THREE.Color(colour);
    const key = normalize(vec3(-0.42, 0.56, 0.72));
    const made = new Map<THREE.Material, THREE.Material>();
    let triangles = 0;
    donor.scene.traverse((object: THREE.Object3D) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        const materials = Array.isArray(mesh.material)
            ? mesh.material
            : [mesh.material];
        if (!materials.some((m) => /hair/i.test(m.name))) {
            mesh.visible = false;
            return;
        }
        triangles +=
            (mesh.geometry.index || mesh.geometry.attributes.position).count /
            3;
        const plain = (from: THREE.Material) => {
            if (made.has(from)) return made.get(from);
            const material = new THREE.MeshBasicNodeMaterial();
            material.side = THREE.DoubleSide;
            const eye = normalize(positionView.negate());
            const n = normalize(normalView);
            const facing = n.mul(
                select(dot(n, eye).lessThan(0), f32(-1), f32(1))
            );
            const map = (from as THREE.MeshBasicMaterial).map;
            // The model's own painted strands, as light and dark only.
            const strands = map
                ? saturate(dot(texture(map).rgb, vec3(0.3, 0.6, 0.1)).div(0.25))
                : f32(0.5);
            const scalp = /hairback/i.test(from.name);
            material.colorNode = vec3(tint.r, tint.g, tint.b)
                .mul(smoothstep(-0.4, 1, dot(facing, key)).mul(0.75).add(0.35))
                .mul(scalp ? f32(0.8) : mix(f32(0.75), f32(1.35), strands))
                .add(
                    vec3(0.5, 0.42, 0.4)
                        .mul(
                            pow(
                                saturate(dot(facing, normalize(key.add(eye)))),
                                6
                            )
                        )
                        .mul(scalp ? 0 : 0.18)
                );
            made.set(from, material);
            return material;
        };
        mesh.material = Array.isArray(mesh.material)
            ? mesh.material.map(plain)
            : plain(mesh.material);
    });
    scene.add(donor.scene);
    // The size of a head: how far its eye is from its joint.
    const at = (of: typeof vrm, bone: string) =>
        of.humanoid.getRawBoneNode(bone).getWorldPosition(new THREE.Vector3());
    donor.scene.updateMatrixWorld(true);
    const fit =
        at(vrm, "head").distanceTo(at(vrm, "leftEye")) /
        at(donor, "head").distanceTo(at(donor, "leftEye"));
    donor.scene.scale.setScalar(fit);
    donor.scene.updateMatrixWorld(true);
    donor.scene.position.add(at(vrm, "head").sub(at(donor, "head")));
    donor.scene.updateMatrixWorld(true);
    return { triangles, fit };
}

/** The style asked for, with any changes to try. */
function askedStyle() {
    const style = JSON.parse(
        JSON.stringify(
            FIGURE_STYLES[params.get("style") || ""] || STAGEHAND_STYLE
        )
    );
    // Changes to try without editing the style: `eyes.radius=0.25`.
    for (const change of params.getAll("set")) {
        const [path, value] = [
            change.slice(0, change.indexOf("=")),
            change.slice(change.indexOf("=") + 1),
        ];
        const keys = path.split(".");
        let at = style;
        for (const key of keys.slice(0, -1)) at = at[key];
        at[keys[keys.length - 1]] = JSON.parse(value);
    }
    // As a figure avatar is worn: in the bodysuit, with no hair of its
    // own grown on it (it wears the hair file: see `figure`).
    return params.get("avatar")
        ? { ...styleWearing(style, null), suit: style.suit ?? BODYSUIT }
        : style;
}

async function stage() {
    const renderer = new THREE.WebGPURenderer({
        antialias: true,
        forceWebGL: params.get("renderer") !== "webgpu",
    });
    renderer.setPixelRatio(1);
    renderer.setSize(innerWidth, innerHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    document.body.append(renderer.domElement);
    await renderer.init();
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#f5edf0");
    return { renderer, scene };
}

/**
 * Draw twice (the first draw compiles the materials), and count what the
 * second took: the draws the browser was asked for, and the triangles in
 * them.
 */
async function draw(
    renderer: THREE.WebGPURenderer,
    scene: THREE.Scene,
    camera: THREE.Camera
) {
    let drawCalls = 0;
    // The renderer draws once more to put the picture on the page.
    const own = 1;
    const gl = (renderer.backend as { gl?: WebGL2RenderingContext }).gl;
    if (gl)
        for (const name of [
            "drawElements",
            "drawElementsInstanced",
            "drawArrays",
            "drawArraysInstanced",
        ] as const) {
            const real = gl[name].bind(gl) as (...args: unknown[]) => void;
            (gl as unknown as Record<string, unknown>)[name] = (
                ...args: unknown[]
            ) => {
                drawCalls++;
                real(...args);
            };
        }
    for (let frame = 0; frame < 2; frame++) {
        drawCalls = 0;
        renderer.render(scene, camera);
        await new Promise((done) => setTimeout(done, 300));
    }
    let drawnTriangles = 0;
    scene.traverseVisible((object) => {
        const mesh = object as THREE.InstancedMesh;
        if (!mesh.isMesh) return;
        const { index, attributes } = mesh.geometry;
        drawnTriangles +=
            ((index || attributes.position).count / 3) *
            (mesh.isInstancedMesh ? mesh.count : 1);
    });
    return { drawCalls: Math.max(0, drawCalls - own), drawnTriangles };
}

/**
 * A crowd of one character: every figure in a stance and a look of its
 * own, all of them drawn as three meshes.
 */
async function crowd() {
    const style = askedStyle();
    const count = Math.max(1, Number(params.get("crowd")) || 1);
    const { renderer, scene } = await stage();
    const { vrm, figure: styled } = await loadFigure("/figure.vrm", style, {
        form: "basic",
    });
    const stances = Object.values(STANCES);
    // The first few stances are ways of standing still.
    const CALM = 3;
    const poses = createFigurePoses(styled, stances.length);
    stances.forEach((stance, row) => {
        standFigure(vrm, stance, styled.frames.forwardZ);
        poses.capture(row);
    });
    const made = createFigureCrowd(styled, { capacity: count, poses });
    // Rows of them, each row set between the heads of the one in front.
    const across = Math.ceil(Math.sqrt(count * 1.5));
    const deep = Math.ceil(count / across);
    const place = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
        const [column, row] = [i % across, Math.floor(i / across)];
        place.position.set(
            (column - (across - 1) / 2 + (row % 2) * 0.5) * 0.72,
            0,
            -row * 0.95
        );
        place.rotation.y = Math.sin(i * 2.4) * 0.5;
        place.updateMatrix();
        // One figure as the style has it; the others a little different.
        made.looks.set(i, i ? variedLook(style, i) : style);
        // Standing ones are caught between two ways of standing; the
        // rest are in one stance.
        const stance = (i * 5) % stances.length;
        made.set(i, {
            matrix: place.matrix,
            look: i,
            pose:
                stance < CALM && i
                    ? [stance, (stance + 1) % CALM, (i * 0.37) % 1]
                    : stance,
            seed: (i * 0.618) % 1,
            talk: i % 5 === 3 ? 0.7 : 0,
        });
    }
    made.count = count;
    scene.add(made.object);
    // Seen from in front and above, so that every row shows.
    const width = across * 0.72 + 0.4;
    const fov = 18;
    const aspect = innerWidth / innerHeight;
    const distance = width / 2 / Math.tan((fov * Math.PI) / 360) / aspect;
    const camera = new THREE.PerspectiveCamera(fov, aspect, 0.1, 200);
    const middle = new THREE.Vector3(0, 0.8, (-(deep - 1) * 0.95) / 2);
    camera.position.set(0, middle.y + distance * 0.42, distance * 0.9);
    camera.lookAt(middle);
    camera.updateMatrixWorld(true);
    // At a time when some of them are mid-blink, each as fine as its
    // size in this picture can show: off by no more than `pixels` of a
    // pixel (none, and every figure is drawn whole).
    const pixels = params.get("pixels");
    made.update(Number(params.get("time")) || 0, {
        camera,
        height: innerHeight,
        pixels: pixels === null ? undefined : Number(pixels),
    });
    const counted = await draw(renderer, scene, camera);
    return {
        style: style.id,
        figures: count,
        trianglesEach: made.trianglesEach,
        levels: made.levels,
        ...counted,
    };
}

/** A figure in a style, seen from one of the fixed views. */
async function figure() {
    const style = askedStyle();
    const { renderer, scene } = await stage();
    const form = params.get("form") === "basic" ? "basic" : "full";
    const { vrm, figure: styled } = await loadFigure("/figure.vrm", style, {
        form,
    });
    const expression = params.get("expression");
    const held: Record<string, number> = {};
    for (const part of expression ? expression.split(",") : []) {
        const [name, weight] = part.split(":");
        held[name] = Number(weight ?? 1);
    }
    // A figure avatar's hair, from its file, lit as the lobby lights it.
    if (params.get("avatar")) {
        await wearHair(
            styled,
            DEFAULT_HAIR,
            style.hair?.colour ?? style.brows.colour
        );
        const key = new THREE.DirectionalLight(0xffffff, 0.9 * Math.PI);
        key.position.set(200, 200, 200);
        const rim = new THREE.DirectionalLight(0xe7edff, 0.22 * Math.PI);
        rim.position.set(-8, 6, -10);
        scene.add(new THREE.AmbientLight(0xffffff, 0.42 * Math.PI), key, rim);
    }
    const stance = STANCES[params.get("stance") || ""];
    if (stance) standFigure(vrm, stance, styled.frames.forwardZ);
    if (styled.face) {
        // The basic form moves its face two ways.
        for (const name of Object.keys(held))
            if (name !== "blink" && name !== "aa")
                throw new Error(`The basic form has no expression ${name}`);
        styled.face.blink.value = held.blink ?? 0;
        styled.face.talk.value = held.aa ?? 0;
    } else if (expression) {
        for (const [name, weight] of Object.entries(held))
            vrm.expressionManager.setValue(name, weight);
        vrm.expressionManager.update();
    }
    if (params.get("as") === "crowd") {
        // The same figure as a crowd of one, standing where it stands:
        // the picture should not change.
        const poses = createFigurePoses(styled, 1);
        poses.capture(0);
        const one = createFigureCrowd(styled, { capacity: 1, poses });
        // Its eyes are open at the start of its time.
        if (held.blink) throw new Error("A crowd blinks when it likes");
        one.set(0, { pose: 0, look: 0, seed: 0, talk: held.aa ?? 0 });
        one.count = 1;
        one.update(0);
        scene.add(one.object);
    } else scene.add(vrm.scene);
    vrm.scene.updateMatrixWorld(true);
    const hair = params.get("hair")
        ? await tryHair(vrm, scene, params.get("hair"))
        : null;

    // Where its eyes are as the viewer sees them: the model was turned
    // to face the camera, so its own left is on the viewer's right.
    const { corners } = styled.frames;
    const eyes = {
        right: {
            x: -corners.left.x,
            y: corners.left.y,
            width: corners.left.width,
        },
        left: {
            x: -corners.right.x,
            y: corners.right.y,
            width: corners.right.width,
        },
    };
    const eyeLine = (eyes.left.y + eyes.right.y) / 2;
    const box = new THREE.Box3().setFromObject(vrm.scene);
    const view = params.get("view") || "face";
    // Focused on the plane the eyes lie in, so that lengths in the face
    // are to scale.
    const eyeDepth =
        -(
            styled.frames.eyes.left.centre[2] +
            styled.frames.eyes.right.centre[2]
        ) / 2;
    let target = new THREE.Vector3(0, eyeLine + 0.003, eyeDepth);
    // With hair on, a view of the face takes in more above the head.
    const faceSpan =
        Number(params.get("span")) ||
        (styled.hair ? FACE_SPAN_WITH_HAIR : FACE_SPAN);
    let span = faceSpan;
    let yaw = 0;
    if (view === "three-quarter") {
        yaw = 35;
        target.z = 0.03;
    } else if (view === "side") {
        yaw = 90;
        target.z = 0;
    } else if (view === "back") {
        yaw = 180;
        target.z = 0;
    } else if (view.startsWith("ear") || view === "nape") {
        // Close on the ear on the figure's left and the hair round it:
        // from the side, from in front of it and from behind it. And
        // close on the nape of the neck.
        span = EAR_VIEW.span;
        yaw = { ear: 90, "ear-front": 50, "ear-back": 140, nape: 180 }[view];
        target =
            view === "nape"
                ? new THREE.Vector3(
                      0,
                      eyeLine - EAR_VIEW.nape,
                      eyeDepth - EAR_VIEW.behind
                  )
                : new THREE.Vector3(
                      EAR_VIEW.aside,
                      eyeLine - EAR_VIEW.below,
                      eyeDepth - EAR_VIEW.behind
                  );
    } else if (view.startsWith("body")) {
        target = new THREE.Vector3(0, (box.min.y + box.max.y) / 2, 0);
        span = (box.max.y - box.min.y) * BODY_SPAN;
        yaw =
            { "body-back": 180, "body-turned": 35, "body-side": 90 }[view] ?? 0;
    } else if (view === "trunk" || view === "trunk-back") {
        // Hips to chin.
        const height = box.max.y - box.min.y;
        target = new THREE.Vector3(0, box.min.y + height * 0.68, 0);
        span = height * 0.42;
        yaw = view === "trunk" ? 20 : 200;
    } else if (view === "legs") {
        const height = box.max.y - box.min.y;
        target = new THREE.Vector3(0, box.min.y + height * 0.29, 0);
        span = height * 0.62;
        yaw = 20;
    } else if (view === "eye-left" || view === "eye-right") {
        const eye = view === "eye-left" ? eyes.left : eyes.right;
        const out = Math.sign(eye.x);
        span = (EYE_VIEW.up + EYE_VIEW.down) * eye.width;
        target = new THREE.Vector3(
            eye.x +
                (out * (EYE_VIEW.outwards - EYE_VIEW.inwards) * eye.width) / 2,
            eye.y + ((EYE_VIEW.up - EYE_VIEW.down) * eye.width) / 2,
            eyeDepth
        );
    } else if (view.startsWith("nose")) {
        // The nose and what is round it, from the brows to the chin's
        // top: the same part of the face from each side.
        const unit = (eyes.left.width + eyes.right.width) / 2;
        span = (NOSE_VIEW.up + NOSE_VIEW.down) * unit;
        const tip = -styled.marks.nose[2];
        target = new THREE.Vector3(
            0,
            eyeLine - ((NOSE_VIEW.down - NOSE_VIEW.up) / 2) * unit,
            eyeDepth
        );
        if (view === "nose-three-quarter") {
            yaw = 35;
            target.z = tip - 0.6 * unit;
        } else if (view === "nose-side") {
            // The tip a little short of the picture's edge.
            yaw = 90;
            target.z = tip - 0.55 * unit;
        }
    } else if (view === "profile") {
        // The face from the side, set by the place where the nose meets
        // the lip: that place is always at the same spot in the picture.
        const side = styled.head?.side;
        if (!side) throw new Error("This face has no middle line to see");
        const unit = (eyes.left.width + eyes.right.width) / 2;
        const { front, back, above, below } = PROFILE_VIEW;
        span = (above + below) * unit;
        yaw = 90;
        target = new THREE.Vector3(
            0,
            side.at[0] + ((above - below) / 2) * unit,
            side.at[1] - ((back - front) / 2) * unit
        );
    }
    // A figure given a build of its own may have its head elsewhere,
    // and another size, than where its face was measured: views of the
    // head follow it there, and take in as much of it as before.
    const { head } = styled.frames;
    if (head && !view.startsWith("body")) {
        // (Turned to face the camera, as the figure is.)
        const turned = (p: number[]) => new THREE.Vector3(-p[0], p[1], -p[2]);
        target = turned(head.to).add(
            target.sub(turned(head.from)).multiplyScalar(head.scale)
        );
        span *= head.scale;
    }
    // A long lens, as a character sheet is drawn.
    const fov = 8;
    const distance = span / 2 / Math.tan((fov * Math.PI) / 360);
    const camera = new THREE.PerspectiveCamera(
        fov,
        innerWidth / innerHeight,
        0.05,
        100
    );
    const turn = (yaw * Math.PI) / 180;
    camera.position.set(
        target.x + Math.sin(turn) * distance,
        target.y,
        target.z + Math.cos(turn) * distance
    );
    camera.lookAt(target);
    // Thinned for a view that can show nothing under `detail`
    // millimetres, if asked.
    const triangles = styled.setDetail(
        (Number(params.get("detail")) || 0) / 1000
    );
    const counted = await draw(renderer, scene, camera);
    return {
        style: style.id,
        form,
        ...counted,
        triangles,
        hair,
        faceSpan,
        // Its own hair, if its style gives it a cut.
        cut: styled.hair && {
            name: styled.hair.name,
            triangles: styled.hair.geometry.index.count / 3,
        },
        // The head in eye widths: its levels, and half its width at
        // each half an eye width below the eyes.
        head: styled.head && {
            side: styled.head.side,
            mouth: styled.head.mouth,
            build: styled.build,
            levels: styled.head.levels,
            widths: [0, 0.5, 1, 1.5, 2, 2.5].map((down) => [
                down,
                styled.head.halfWidth(down),
            ]),
        },
        eyes,
        eyeLine,
        height: box.max.y - box.min.y,
    };
}

(params.get("sheet")
    ? sheet(JSON.parse(params.get("sheet")))
    : params.get("crowd")
    ? crowd()
    : figure()
)
    .then((result) => {
        state.__compare = { status: "ready", ...result };
    })
    .catch((error) => {
        state.__compare = {
            status: "error",
            message: String(error?.stack || error),
        };
    });
