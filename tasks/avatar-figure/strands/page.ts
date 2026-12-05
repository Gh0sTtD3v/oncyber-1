/**
 * The page the strands tool opens: a figure avatar wearing strand hair
 * (grown on its head, or a strand file set on it), or the hair file it
 * wears today, drawn from a few views close up and at the distances the
 * lobby shows it at, laid out on one sheet. See ../strands.ts.
 */
import * as THREE from "three/webgpu";
import {
    BODYSUIT,
    DEFAULT_HAIR,
    STAGEHAND_STYLE,
    STANCES,
    loadFigure,
    standFigure,
    styleWearing,
    wearHair,
} from "../../../frontend/features/procedural-avatar/figure/index.ts";
import {
    readStrandFile,
    toGroom,
    wearStrands,
    writeUscData,
    type WornStrands,
} from "../../../frontend/features/procedural-avatar/figure/strands/index.ts";

const params = new URLSearchParams(location.search);
const state = window as unknown as { __strands?: unknown };

/** What a picture is drawn from: a way round the head and a distance. */
interface View {
    name: string;
    /** Degrees round from in front (90: the figure's left) and up. */
    round: number;
    up: number;
    distance: number;
    fov: number;
    /** Its size in pixels, and the height of the whole picture it is cut from. */
    size: [number, number];
    frame?: number;
}

const CLOSE: View[] = [
    {
        name: "front",
        round: 0,
        up: 4,
        distance: 0.95,
        fov: 30,
        size: [440, 440],
    },
    {
        name: "three-quarter",
        round: 40,
        up: 8,
        distance: 0.95,
        fov: 30,
        size: [440, 440],
    },
    {
        name: "side",
        round: 90,
        up: 4,
        distance: 0.95,
        fov: 30,
        size: [440, 440],
    },
    {
        name: "back",
        round: 180,
        up: 10,
        distance: 0.95,
        fov: 30,
        size: [440, 440],
    },
    {
        name: "above",
        round: 150,
        up: 48,
        distance: 0.95,
        fov: 30,
        size: [440, 440],
    },
];

/**
 * The lobby's camera (58 degrees, a picture 1080 pixels high), a piece of
 * the picture round the head, at the distances avatars are seen at.
 */
const FAR = [1.5, 3.3, 6, 10, 20].map(
    (distance): View => ({
        name: `${distance} m`,
        round: 30,
        up: 6,
        distance,
        fov: 58,
        size: [150, 150],
        frame: 1080,
    })
);

async function main() {
    const renderer = new THREE.WebGPURenderer({
        antialias: false,
        forceWebGL: params.get("renderer") !== "webgpu",
    });
    renderer.setPixelRatio(1);
    renderer.setSize(8, 8);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    await renderer.init();
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#f5edf0");

    const style = {
        ...styleWearing(STAGEHAND_STYLE, null),
        suit: STAGEHAND_STYLE.suit ?? BODYSUIT,
    };
    const { vrm, figure } = await loadFigure("/figure.vrm", style);
    const colour = style.hair?.colour ?? style.brows.colour;
    const kind = params.get("hair") || "strands";
    let strands: WornStrands | null = null;
    const started = performance.now();
    if (kind === "file") {
        await wearHair(figure, DEFAULT_HAIR, colour);
    } else {
        const file = params.get("groom");
        const groom = file
            ? toGroom(
                  readStrandFile(
                      file,
                      await (await fetch(`/groom/${file}`)).arrayBuffer()
                  ),
                  Number(params.get("points")) || 16
              )
            : undefined;
        strands = wearStrands(figure, {
            groom,
            grow: params.get("count")
                ? { strands: Number(params.get("count")) }
                : undefined,
            look: params.get("colour")
                ? {
                      root: params.get("colour"),
                      tip: params.get("tip") || params.get("colour"),
                  }
                : undefined,
        });
    }
    const madeIn = performance.now() - started;
    standFigure(vrm, STANCES.stand, figure.frames.forwardZ);
    scene.add(vrm.scene);
    const key = new THREE.DirectionalLight(0xffffff, 0.9 * Math.PI);
    key.position.set(200, 200, 200);
    const rim = new THREE.DirectionalLight(0xe7edff, 0.22 * Math.PI);
    rim.position.set(-8, 6, -10);
    scene.add(new THREE.AmbientLight(0xffffff, 0.42 * Math.PI), key, rim);
    vrm.update(0);
    scene.updateMatrixWorld(true);

    const head = vrm.humanoid.getRawBoneNode("head");
    const middle = head.getWorldPosition(new THREE.Vector3());
    middle.y += 0.1;
    const forwardZ = figure.frames.forwardZ;

    const pictures: {
        view: View;
        canvas: HTMLCanvasElement;
        drawn: unknown;
    }[] = [];
    for (const view of [...CLOSE, ...FAR]) {
        const [w, h] = view.size;
        const full = view.frame ?? h;
        const fullW = view.frame ? Math.round((full * 16) / 9) : w;
        const camera = new THREE.PerspectiveCamera(
            view.fov,
            fullW / full,
            0.05,
            100
        );
        const r = (view.round * Math.PI) / 180;
        const u = (view.up * Math.PI) / 180;
        camera.position.set(
            middle.x + Math.sin(r) * Math.cos(u) * view.distance,
            middle.y + Math.sin(u) * view.distance,
            middle.z - Math.cos(r) * Math.cos(u) * view.distance * forwardZ
        );
        camera.lookAt(middle);
        if (view.frame)
            camera.setViewOffset(
                fullW,
                full,
                (fullW - w) / 2,
                (full - h) / 2,
                w,
                h
            );
        camera.updateMatrixWorld(true);
        const drawn = strands
            ? params.get("whole")
                ? strands.setWhole()
                : strands.setView(camera, full)
            : null;
        const target = new THREE.RenderTarget(w, h, { samples: 4 });
        target.texture.colorSpace = THREE.SRGBColorSpace;
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
        const pixels = (await renderer.readRenderTargetPixelsAsync(
            target,
            0,
            0,
            w,
            h
        )) as Uint8Array;
        renderer.setRenderTarget(null);
        target.dispose();
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const image = new ImageData(w, h);
        // WebGL reads rows from the bottom up.
        const flip = params.get("renderer") !== "webgpu";
        for (let y = 0; y < h; y++)
            image.data.set(
                pixels.subarray(
                    (flip ? h - 1 - y : y) * w * 4,
                    ((flip ? h - 1 - y : y) + 1) * w * 4
                ),
                y * w * 4
            );
        canvas.getContext("2d").putImageData(image, 0, 0);
        pictures.push({ view, canvas, drawn });
    }

    // One sheet: the close views in a row, then the far ones at twice
    // their size with what each took.
    const sheet = document.createElement("canvas");
    const gap = 8;
    sheet.width = CLOSE.length * (440 + gap) + gap;
    sheet.height = 440 + 300 + 3 * gap + 40;
    const ctx = sheet.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, sheet.width, sheet.height);
    ctx.font = "14px sans-serif";
    ctx.fillStyle = "#222";
    pictures.forEach(({ view, canvas, drawn }, i) => {
        const close = i < CLOSE.length;
        const x = close
            ? gap + i * (440 + gap)
            : gap + (i - CLOSE.length) * (300 + gap);
        const y = close ? gap : 440 + 2 * gap;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(canvas, x, y, close ? 440 : 300, close ? 440 : 300);
        const d = drawn as { strands: number; triangles: number } | null;
        ctx.fillStyle = "#222";
        ctx.fillText(
            `${view.name}${
                d ? `  ${d.strands} strands, ${d.triangles} tris` : ""
            }`,
            x + 4,
            y + (close ? 440 : 300) + 16
        );
    });
    let exported: string | null = null;
    if (strands && params.get("export")) {
        const bytes = new Uint8Array(writeUscData(strands.canonical()));
        let text = "";
        for (let i = 0; i < bytes.length; i += 0x8000)
            text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        exported = btoa(text);
    }
    state.__strands = {
        status: "ready",
        exported,
        sheet: sheet.toDataURL("image/png"),
        kind,
        strands: strands?.groom.count ?? null,
        points: strands?.groom.points ?? null,
        madeInMs: Math.round(madeIn),
        figureTriangles: figure.triangles,
        drawn: pictures.map((p) => ({
            view: p.view.name,
            ...(p.drawn as object),
        })),
        backend: (renderer.backend as { isWebGPUBackend?: boolean })
            .isWebGPUBackend
            ? "webgpu"
            : "webgl2",
    };
}

main().catch((error) => {
    console.error(error);
    state.__strands = {
        status: "failed",
        message: String(error?.stack || error),
    };
});
