import { bindTag, tagMode } from "./labels/scene.ts";
import * as THREE from "three";
import { domCanvas, tagStyle, type NameTagOptions } from "./tag.ts";

export interface CharacterTagOptions extends NameTagOptions {
    /** Leave the page's tap targets full size in a crowded view. */
    compact?: boolean;
    /** Pass a decoded, square portrait. A custom renderer owns its atlas. */
    portrait?: CanvasImageSource;
    touch?: boolean;
}

// The shortcut lives outside the pill. Insets refer to the whole group.
const edge = 0.16,
    gap = 0.42,
    pad = 0.72;
const diameter = 1.87 * 0.8;
const gapPx = 4;
const keyboard = {
    width: 0,
    icons: [{ kind: "key", inset: diameter / 2, diameter, gapPx }],
} as const;
const touchOnly = { width: 0, icons: [] } as const;

function marks(touch: boolean) {
    return touch ? touchOnly : keyboard;
}

function paint(name: string, options: CharacterTagOptions) {
    const { em, font, ink, fill } = tagStyle;
    const make = options.canvas ?? domCanvas;
    const probe = make(8, 8).getContext("2d");
    probe.font = font;
    let label = name;
    const max = 6;
    if (probe.measureText(label).width > max * em) {
        const chars = Array.from(label).slice(0, 32);
        do {
            label = chars.join("") + "…";
            chars.pop();
        } while (chars.length && probe.measureText(label).width > max * em);
    }
    const text = probe.measureText(label).width / em;
    const start = options.portrait ? edge + 1.55 + gap : pad;
    const width = start + text + pad;
    const canvas = make(Math.ceil(width * em), Math.ceil(1.87 * em));
    const c = canvas.getContext("2d");
    c.scale(em, em);
    c.fillStyle = fill;
    c.beginPath();
    if (c.roundRect) c.roundRect(0, 0, width, 1.87, 0.935);
    else c.rect(0, 0, width, 1.87);
    c.fill();
    if (options.portrait) {
        c.save();
        c.beginPath();
        c.arc(0.935, 0.935, 0.775, 0, Math.PI * 2);
        c.clip();
        c.drawImage(options.portrait, edge, edge, 1.55, 1.55);
        c.restore();
    }
    c.fillStyle = ink;
    c.save();
    c.scale(1 / em, 1 / em);
    c.font = font;
    c.textBaseline = "middle";
    c.fillText(label, em * start, em * 0.96);
    c.restore();
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    return { map, width };
}

function shortcutTexture(options: CharacterTagOptions) {
    const canvas = (options.canvas ?? domCanvas)(96, 96);
    const c = canvas.getContext("2d");
    c.translate(48, 48);
    c.fillStyle = "rgba(252, 252, 249, .88)";
    c.beginPath();
    c.arc(0, 0, 48, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = "#232323";
    c.lineWidth = 7.5;
    c.beginPath();
    c.moveTo(-16, -15);
    c.lineTo(16, -15);
    c.moveTo(0, -15);
    c.lineTo(0, 19);
    c.stroke();
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    return map;
}

/**
 * A character's portrait, name and optional desktop T share one 3D anchor.
 * Attach it above the head. Call place for one chat target and update to fade.
 */
export function createCharacterTag(
    name: string,
    options: CharacterTagOptions = {}
) {
    const mode = tagMode(options);
    let disconnect: (() => void) | undefined;
    const object = new THREE.Group();
    object.name = "character-tag";
    object.visible = false;
    const compact = options.compact ?? false;
    let touch = options.touch ?? false;
    let controls = marks(touch);
    const sprite =
        mode !== "sprite"
            ? null
            : new THREE.Sprite(
                  new THREE.SpriteMaterial({
                      transparent: true,
                      depthWrite: false,
                  })
              );
    let width = 0,
        alpha = 0;
    let shortcut: THREE.Sprite | undefined;
    let keySize = 0,
        keyOffset = 0;
    function revealKey() {
        if (!shortcut || !shortcut.visible) return;
        const reveal = THREE.MathUtils.smoothstep(alpha, 0, 1);
        const size = keySize * (0.76 + 0.24 * reveal);
        shortcut.scale.set(size, size, 1);
        // Sprite centres stay in camera space even if the rig turns.
        shortcut.center.x = 0.5 - keyOffset / size;
        shortcut.material.opacity = alpha * reveal;
    }
    let disposed = false;
    if (sprite) {
        sprite.renderOrder = 10;
        object.add(sprite);
    }
    function size(ppm: number) {
        if (compact)
            return THREE.MathUtils.clamp(
                ppm * 0.11,
                touch ? 13 : 12,
                touch ? 14 : 13
            );
        return THREE.MathUtils.clamp(ppm * 0.145, touch ? 16 : 13, 17);
    }
    // Reuse the point. Read it synchronously when offering the character.
    const hit = { x: 0, y: 0, em: 0, talkWidth: 0, pixelsPerMetre: 0 };
    const tag = {
        name,
        object,
        compact,
        get controls() {
            return controls;
        },
        get alpha() {
            return alpha;
        },
        size,
        /** Custom renderers report the finished chip width when the layout changes. */
        setPillWidth(ems: number) {
            if (!sprite && Number.isFinite(ems) && ems > 0) width = ems;
        },
        place(
            x: number,
            y: number,
            _viewportWidth: number,
            ppm: number,
            coarse = touch
        ) {
            const changed = touch !== coarse;
            if (changed) {
                touch = coarse;
                controls = marks(touch);
            }
            const em = size(ppm);
            const extra = touch ? 0 : diameter + gapPx / em;
            if (sprite && !disposed) {
                if (!sprite.material.map) {
                    const next = paint(name, options);
                    width = next.width;
                    sprite.material.map = next.map;
                    sprite.material.needsUpdate = true;
                }
                const unit = em / Math.max(1, ppm);
                sprite.scale.set(width * unit, 1.87 * unit, 1);
                sprite.center.x = 0.5 + extra / (2 * width);
                if (!touch && !shortcut) {
                    shortcut = new THREE.Sprite(
                        new THREE.SpriteMaterial({
                            map: shortcutTexture(options),
                            transparent: true,
                            depthWrite: false,
                            toneMapped: false,
                        })
                    );
                    shortcut.renderOrder = sprite.renderOrder;
                    object.add(shortcut);
                }
                if (shortcut) {
                    shortcut.visible = !touch;
                    keySize = diameter * unit;
                    keyOffset = ((width + extra - diameter) * unit) / 2;
                    revealKey();
                }
            }
            // One centred button spans the pill, the gap and the key.
            hit.x = x;
            hit.y = y;
            hit.talkWidth = (width || 5.5) + extra;
            hit.em = em;
            hit.pixelsPerMetre = em / 0.081;
            return hit;
        },
        update(focused: boolean, seconds: number, immediate = false) {
            if (disposed) return false;
            alpha = immediate
                ? Number(focused)
                : THREE.MathUtils.damp(
                      alpha,
                      Number(focused),
                      focused ? 23 : 30,
                      seconds
                  );
            if (sprite) sprite.material.opacity = alpha;
            revealKey();
            object.visible = alpha >= 0.01;
            return object.visible;
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            disconnect?.();
            object.visible = false;
            object.removeFromParent();
            sprite?.material.map?.dispose();
            sprite?.material.dispose();
            shortcut?.material.map?.dispose();
            shortcut?.material.dispose();
        },
    };
    if (mode === "batch") disconnect = bindTag(tag, true, options.portrait);
    return tag;
}

export type CharacterTag = ReturnType<typeof createCharacterTag>;
