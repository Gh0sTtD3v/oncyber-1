// The look as numbers, with no three.js: the pixel ratio rule, the light
// levels and the ink and bloom settings every toon game starts from. The
// drawing half is `./three.ts`.

/** Pixels a frame may draw at most: a 4K screen (3840 x 2160). */
export const PIXEL_BUDGET = 3840 * 2160;
/** The highest pixel ratio, on a computer and on a phone. */
export const MAX_PIXEL_RATIO = 2;
export const MAX_PIXEL_RATIO_PHONE = 1.75;

/**
 * The pixel ratio to draw at: the screen's own, up to 2 (1.75 on a phone),
 * and lower only when the canvas would draw more than a 4K screen. Sharp
 * edges come from drawing at the screen's density, so the look never trades
 * resolution for frame rate below that line.
 */
export function pixelRatioFor({
    devicePixelRatio = 1,
    width,
    height,
    phone = false,
}: {
    devicePixelRatio?: number;
    width: number;
    height: number;
    phone?: boolean;
}): number {
    const cap = phone ? MAX_PIXEL_RATIO_PHONE : MAX_PIXEL_RATIO;
    const screen = Math.min(devicePixelRatio > 0 ? devicePixelRatio : 1, cap);
    const area = Math.max(1, width) * Math.max(1, height);
    const budget = Math.sqrt(PIXEL_BUDGET / area);
    return Math.max(0.5, Math.min(screen, budget));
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

/**
 * The intensity that makes a light, of this colour, give a matte surface
 * `share` of its own colour. three.js divides by pi on a matte surface, and
 * lights in linear colour, so a pale tint would otherwise dim the scene.
 */
export function intensityFor(hex: number, share: number) {
    return (share * Math.PI) / Math.max(luminance(linearRGB(hex)), 1e-3);
}

/**
 * Light levels. The sun and the sky sum to 1 where the sun hits: a lit
 * surface shows exactly the colour it was given, and the shadow side keeps
 * `shadow` of it, tinted cool by the sky. With no tone mapping, that is
 * what makes the colours read as the colours that were picked.
 */
export function lightLevels({
    sunColor = 0xfff4e6,
    skyColor = 0xc8d2ff,
    groundColor = 0xe6dccb,
    shadow = 0.55,
} = {}) {
    return {
        sunColor,
        sunIntensity: intensityFor(sunColor, 1 - shadow),
        skyColor,
        groundColor,
        skyIntensity: intensityFor(skyColor, shadow),
    };
}

export const LIGHT = lightLevels();

/** The ink: hand-drawn lines on silhouettes and creases. */
export const INK = {
    color: 0x1d1a2e,
    /** Line half-width in CSS pixels (times the pixel ratio on screen). */
    width: 0.9,
    /** How dark the line is at full strength, 0 to 1. */
    strength: 0.9,
    /** Lines fade out between these distances, in metres. */
    fadeNear: 35,
    fadeFar: 120,
    /** Uneven width, 0 (ruled) to 1 (shaky). */
    wobble: 0.35,
    /** A depth step this large, against the distance, draws a line. */
    depthEdge: 0.015,
    /** A bend this sharp (1 - cosine between normals) draws a line. */
    normalEdge: 0.25,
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
    };
}
