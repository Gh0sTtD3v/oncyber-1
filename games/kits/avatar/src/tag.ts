import { bindTag, tagMode } from "./labels/scene.ts";
import * as THREE from "three";

/** A 2D canvas: the browser's by default, or the host's in a page without a DOM. */
export type CanvasFactory = (width: number, height: number) => any;
export const domCanvas: CanvasFactory = (width, height) =>
    Object.assign(document.createElement("canvas"), { width, height });

const PLATE_HEIGHT = 0.2; // metres
const EM = 52;
const FONT = `600 ${EM}px system-ui, -apple-system, "Segoe UI", sans-serif`;
export const tagStyle = {
    em: EM,
    font: FONT,
    fill: "rgba(12, 14, 24, 0.72)",
    ink: "#ffffff",
};
const RADIUS = 40;
const SLOT = 1.2;
const OPEN = 0.18,
    HOLD = 0.18,
    CLOSE = 0.22;
const smooth = (x: number) => x * x * (3 - 2 * x);

/** Dimensions in ems. Each bar is a vertical stroke from -half to +half
 * with round caps, inset from the current right edge of the pill. */
export interface NameTagWave {
    readonly width: number;
    readonly opacity: number;
    readonly radius: number;
    readonly bars: readonly { readonly inset: number; readonly half: number }[];
}

function voiceWave() {
    let progress = 0,
        hold = 0,
        phase = 0;
    const bars = [1.13, 0.87, 0.61].map((inset) => ({ inset, half: 0 }));
    const wave = { width: 0, opacity: 0, radius: 0.064, bars };
    function advance(talking: boolean, dt: number) {
        if (!(dt > 0) || !Number.isFinite(dt) || (!talking && !progress))
            return false;
        // Continue through short pauses. Split a slow frame at the end
        // of the hold and reverse from the current width on a new word.
        const opening = talking ? dt : Math.min(dt, hold);
        hold = talking ? HOLD : hold - opening;
        progress = Math.max(
            0,
            Math.min(1, progress + opening / OPEN) - (dt - opening) / CLOSE
        );
        const open = smooth(progress);
        wave.width = SLOT * open;
        wave.opacity = smooth(Math.max(0, 2 * open - 1));
        phase = progress ? phase + dt : 0;
        if (wave.opacity) {
            // Only a speaking flag crosses the bridge. No audio is needed.
            bars[0].half = 0.17 + 0.09 * Math.sin(phase * 12);
            bars[1].half = 0.32 + 0.11 * Math.sin(phase * 16 + 1);
            bars[2].half = 0.18 + 0.1 * Math.sin(phase * 14 + 2);
        }
        return true;
    }
    return { wave, advance };
}

// One depth-tested sprite. Leave transparent space for the extension and
// redraw only the end cap. The name is rasterised once per name change.
function plate(
    name: string,
    make: CanvasFactory,
    label: THREE.Sprite,
    portrait?: CanvasImageSource
) {
    const probe = make(8, 8).getContext("2d");
    probe.font = FONT;
    const pad = RADIUS + 2;
    const start = portrait ? 90 : pad;
    const width = Math.ceil(
        Math.min(640, Math.max(96, probe.measureText(name).width + pad + start))
    );
    const canvas = make(width + Math.ceil(EM * SLOT), 96);
    const c = canvas.getContext("2d");
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    label.material.map?.dispose();
    label.material.map = map;
    label.material.needsUpdate = true;
    const fill = (w: number) => {
        c.fillStyle = tagStyle.fill;
        c.beginPath();
        if (c.roundRect) c.roundRect(0, 8, w, 80, RADIUS);
        else c.rect(0, 8, w, 80);
        c.fill();
    };
    const size = (w: number) => {
        // Crop the reserved pixels without stretching the text.
        map.repeat.x = w / canvas.width;
        label.scale.set(PLATE_HEIGHT * (w / 96), PLATE_HEIGHT, 1);
    };
    fill(width);
    size(width);
    c.font = FONT;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = tagStyle.ink;
    c.fillText(name, (width + start - pad) / 2, 50, width - start - pad);
    if (portrait) {
        c.save();
        c.beginPath();
        c.arc(40, 48, 34, 0, 2 * Math.PI);
        c.clip();
        c.drawImage(portrait, 6, 14, 68, 68);
        c.restore();
    }
    c.beginPath();
    c.rect(width - RADIUS, 0, canvas.width - width + RADIUS, 96);
    c.clip();
    return (wave: NameTagWave) => {
        const w = width + EM * wave.width;
        size(w);
        c.clearRect(0, 0, canvas.width, 96);
        fill(w);
        if (wave.opacity) {
            c.globalAlpha = wave.opacity;
            c.strokeStyle = tagStyle.ink;
            c.lineWidth = 2 * EM * wave.radius;
            c.lineCap = "round";
            c.beginPath();
            for (const { inset, half } of wave.bars) {
                const x = w - EM * inset;
                c.moveTo(x, 48 - EM * half);
                c.lineTo(x, 48 + EM * half);
            }
            c.stroke();
            c.globalAlpha = 1;
        }
        map.needsUpdate = true;
    };
}

export interface NameTag {
    /** Add this above the avatar's head. The label faces the camera. */
    readonly object: THREE.Group;
    readonly name: string;
    readonly talking: boolean;
    /** For a custom renderer, read after update. The kit owns the clock. */
    readonly wave: NameTagWave;
    setName(name: string): void;
    setTalking(talking: boolean): void;
    update(seconds: number): void;
    dispose(): void;
}

/** With custom rendering, keep the anchor and wave but skip all sprite work. */
export interface NameTagOptions {
    canvas?: CanvasFactory;
    /** Batches automatically in a browser. Pass sprite for individual billboards. */
    nameTagMode?: "batch" | "sprite" | "custom";
}

/** A camera-facing name pill with an inline indicator, hidden by scenery. */
export function createNameTag(
    name: string,
    options: NameTagOptions & { portrait?: CanvasImageSource } = {}
): NameTag {
    const mode = tagMode(options);
    let disconnect: (() => void) | undefined;
    const object = new THREE.Group();
    object.name = "name-tag";
    const { wave, advance } = voiceWave();
    let label: THREE.Sprite | undefined;
    let paint: ((state: NameTagWave) => void) | undefined;
    if (mode === "sprite") {
        label = new THREE.Sprite(
            new THREE.SpriteMaterial({ transparent: true, depthWrite: false })
        );
        label.renderOrder = 10;
        object.add(label);
    }
    let current = "",
        talking = false;
    const tag: NameTag = {
        object,
        wave,
        get name() {
            return current;
        },
        get talking() {
            return talking;
        },
        setName(next) {
            const text = String(next || "Visitor").slice(0, 24);
            if (text === current) return;
            current = text;
            if (!label) return;
            paint = plate(
                text,
                options.canvas ?? domCanvas,
                label,
                options.portrait
            );
            if (wave.width) paint(wave);
        },
        setTalking(next) {
            talking = Boolean(next);
        },
        update(seconds) {
            if (advance(talking, seconds)) paint?.(wave);
        },
        dispose() {
            disconnect?.();
            label?.material.map?.dispose();
            label?.material.dispose();
            object.parent?.remove(object);
        },
    };
    tag.setName(name);
    if (mode === "batch") disconnect = bindTag(tag, false, options.portrait);
    return tag;
}
