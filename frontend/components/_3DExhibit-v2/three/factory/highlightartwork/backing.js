// @ts-check
// tokens-ok-file: paint for the 3D scene (a frame's own colour, a black shadow)

import {
    BoxGeometry,
    CanvasTexture,
    CylinderGeometry,
    Color,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    PlaneGeometry,
    Quaternion,
    SRGBColorSpace,
    Vector3,
} from "three";

import BorderMaterial from "../border/bordermaterial";
import { SCENE_RENDER_ORDER } from "../../utils/sceneRenderOrder";

/** Drawn over the dimmed room and under the work itself. */
export const BACKING_RENDER_ORDER =
    (SCENE_RENDER_ORDER.fade + SCENE_RENDER_ORDER.artworkParticles) / 2;

/** A frameless work's shadow: how far past its edges, and how dark. */
const SHADOW_SPREAD = 0.14;
const SHADOW_DROP = 0.03;
const SHADOW_OPACITY = 0.5;

let shadowTexture = null;

function getShadowTexture() {
    if (shadowTexture) return shadowTexture;
    if (typeof document === "undefined") return null;
    const size = 128;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (ctx) {
        const pad = size * 0.16;
        ctx.shadowColor = "rgba(0, 0, 0, 1)";
        ctx.shadowBlur = pad * 0.9;
        ctx.fillStyle = "rgba(0, 0, 0, 1)";
        ctx.fillRect(pad, pad, size - pad * 2, size - pad * 2);
    }
    shadowTexture = new CanvasTexture(canvas);
    shadowTexture.colorSpace = SRGBColorSpace;
    return shadowTexture;
}

const _matrix = new Matrix4();
const _position = new Vector3();
const _quaternion = new Quaternion();
const _scale = new Vector3();

/**
 * What goes behind a 2D work while its details are open: its frame, lifted
 * above the dimmed room with it, or for a work hung without one a soft
 * shadow, so it doesn't read as a flat sticker. The caller adds `object` to
 * the scene and calls `dispose()` when the details close.
 *
 * @param {any} artwork the artwork (position, quaternion, parent, border options)
 * @param {import("three").Object3D} target the work's mesh, now in world space
 * @returns {{ object: Mesh, dispose: () => void } | null}
 */
export function createHighlightBacking(artwork, target) {
    const opts = artwork?.instancedBorderOpts;
    if (!opts?.scale) return null;

    const parentMatrix = artwork.parent?.matrixWorld;
    _matrix.compose(
        _position.copy(artwork.position),
        _quaternion.copy(artwork.quaternion),
        _scale.set(opts.scale.x, opts.scale.y, opts.scale.z)
    );
    if (parentMatrix) _matrix.premultiply(parentMatrix);

    let mesh;
    if (opts._visible) {
        // The same box and material as the frame on the wall.
        const material = new BorderMaterial({
            color: new Color(opts._hexColor),
            hasBorder: opts.border === 1,
        });
        material.transparent = true;
        material.depthTest = false;
        material.depthWrite = false;
        // The same shapes as the frames on the walls (artworkcontainer).
        const geometry =
            (artwork.shape || "square") === "square"
                ? new BoxGeometry(1, 1, 1)
                : new CylinderGeometry(0.5, 0.5, 1, 32).rotateX(Math.PI / 2);
        mesh = new Mesh(geometry, material);
    } else {
        const material = new MeshBasicMaterial({
            map: getShadowTexture(),
            color: 0x000000,
            transparent: true,
            opacity: SHADOW_OPACITY,
            depthTest: false,
            depthWrite: false,
        });
        mesh = new Mesh(new PlaneGeometry(1, 1), material);
    }

    _matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);

    if (!opts._visible) {
        // The shadow sits a little lower than the work and spreads past it.
        const height = mesh.scale.y;
        mesh.scale.x *= 1 + SHADOW_SPREAD * 2;
        mesh.scale.y *= 1 + SHADOW_SPREAD * 2;
        mesh.scale.z = 1;
        _position
            .set(0, -height * SHADOW_DROP, 0)
            .applyQuaternion(mesh.quaternion);
        mesh.position.add(_position);
    }

    mesh.renderOrder = BACKING_RENDER_ORDER;
    mesh.frustumCulled = false;
    mesh.name = "highlight-backing";

    return {
        object: mesh,
        dispose() {
            mesh.geometry.dispose();
            mesh.material.dispose();
        },
    };
}
