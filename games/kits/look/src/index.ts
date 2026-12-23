// The look as numbers, with no three.js: the pixel ratio rule, the light
// levels and the ink and bloom settings every toon game starts from. The
// drawing half is `./three.ts`.

/** Pixels a frame may draw at most: a 4K screen (3840 x 2160). */
export const PIXEL_BUDGET = 3840 * 2160;
/** The highest pixel ratio, on a computer and on a phone. */
export const MAX_PIXEL_RATIO = 2;
export const MAX_PIXEL_RATIO_PHONE = 1.75;

/**
 * Use the screen's density up to 2 (1.75 on a phone) and a 4K pixel budget.
 * A host with heavy full-screen effects can request a smaller budget.
 * Retain the 0.5 ratio floor on exceptionally large displays.
 */
export function pixelRatioFor({
    devicePixelRatio = 1,
    width,
    height,
    phone = false,
    pixelBudget = PIXEL_BUDGET,
}: {
    devicePixelRatio?: number;
    width: number;
    height: number;
    phone?: boolean;
    pixelBudget?: number;
}): number {
    const cap = phone ? MAX_PIXEL_RATIO_PHONE : MAX_PIXEL_RATIO;
    const screen = Math.min(devicePixelRatio > 0 ? devicePixelRatio : 1, cap);
    const area = Math.max(1, width) * Math.max(1, height);
    const pixels =
        pixelBudget > 0 ? Math.min(pixelBudget, PIXEL_BUDGET) : PIXEL_BUDGET;
    const budget = Math.sqrt(pixels / area);
    return Math.max(0.5, Math.min(screen, budget));
}

/** Orthographic bounds for one player's sun map, in metres. Centre the
 * camera halfway up the rig and render only that player's meshes.
 * The far plane reaches the ground even at a low sun angle. */
export function avatarShadowFrame({
    height = 1.75,
    compact = false,
    maxTextureSize = 1024,
} = {}) {
    const body = Number.isFinite(height) && height > 0 ? height : 1.75;
    const extent = 0.79 * body;
    return {
        resolution: Math.min(compact ? 512 : 1024, maxTextureSize),
        extent,
        centerY: body * 0.5,
        lightDistance: 2.3 * body,
        near: 0.05 * body,
        far: 12 * body,
    };
}

/** sRGB hex to linear RGB, the space three.js lights in. */
export function linearRGB(hex: number): [number, number, number] {
    const c = (v: number) => {
        const x = v / 255;
        return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    };
    return [c((hex >> 16) & 255), c((hex >> 8) & 255), c(hex & 255)];
}

/** Brightness of a linear colour (Rec. 709 weights). */
export function luminance([r, g, b]: [number, number, number]) {
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

type RGB = [number, number, number];

/** A colour's hue at full strength: its largest channel scaled to 1. */
function tint(hex: number): RGB {
    const c = linearRGB(hex);
    const top = Math.max(...c, 1e-3);
    return [c[0] / top, c[1] / top, c[2] / top];
}

/**
 * Light levels, as linear RGB at intensity pi (three.js divides a matte
 * surface's light by pi). Per colour channel, the sun and the sky sum to
 * exactly 1 where the sun hits: a lit surface shows exactly the colour it
 * was given. The shadow side gets the sky alone, `shadow` of the light in
 * the `shadowTint` hue, so shadows are a darker, blue-violet version of the
 * surface (a painter's hue shift, not grey), and never brighter than the
 * lit side in any channel, whatever the surface's colour.
 */
export function lightLevels({
    shadowTint = 0x8c8cff,
    groundTint = 0xffd9b0,
    shadow = 0.5,
} = {}) {
    const sky = tint(shadowTint).map((v) => v * shadow) as RGB;
    const ground = tint(groundTint).map((v) => v * shadow) as RGB;
    const sun = sky.map((v) => 1 - v) as RGB;
    return { sun, sky, ground, intensity: Math.PI };
}

export const LIGHT = lightLevels();

/**
 * Haze: far things fade into the horizon's colour, which is most of what
 * makes a toon world read as deep and bright instead of flat. Use it as
 * `new THREE.Fog(HAZE.color, HAZE.near, HAZE.far)`, or with the game's own
 * horizon colour.
 */
export const HAZE = { color: 0xbfe3ff, near: 25, far: 260 };

/** The ink: hand-drawn lines on silhouettes and creases. */
export const INK = {
    color: 0x1d1a2e,
    /** Line half-width in CSS pixels (times the pixel ratio on screen). */
    width: 0.75,
    /** How dark the line is at full strength, 0 to 1. */
    strength: 0.9,
    /** Lines fade out between these distances, in metres. */
    fadeNear: 35,
    fadeFar: 120,
    /** Uneven width, 0 (ruled) to 1 (shaky). */
    wobble: 0.12,
    /** A depth step this large, against the distance, draws a line. */
    depthEdge: 0.015,
    /** A bend this sharp (1 - cosine between normals) draws a line. */
    normalEdge: 0.35,
};

/** A soft glow over bright parts, mixed in lightly. */
export const BLOOM = {
    strength: 0.16,
    radius: 0.3,
    threshold: 0.9,
};

export interface LookOptions {
    ink?: Partial<typeof INK> | false;
    bloom?: Partial<typeof BLOOM> | false;
    /** SMAA on the final image. Off only for a pixel-art look. */
    smaa?: boolean;
    /** MSAA samples on the scene pass (0 turns it off; 4 by default). */
    msaa?: number;
}

/** The settings in force: the defaults with the game's changes. */
export function lookSettings(options: LookOptions = {}) {
    return {
        ink: options.ink === false ? null : { ...INK, ...(options.ink || {}) },
        bloom:
            options.bloom === false
                ? null
                : { ...BLOOM, ...(options.bloom || {}) },
        smaa: options.smaa !== false,
        msaa: options.msaa ?? 4,
    };
}
