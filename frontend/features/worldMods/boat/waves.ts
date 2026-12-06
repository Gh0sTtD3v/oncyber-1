/**
 * The swell a world's water moves with: a few long sine waves. The same
 * numbers drive the water's vertices (waveNodes.ts) and the boat's buoyancy
 * (boatPhysics.ts), so the hull rides the surface that is drawn.
 */
export type Wave = {
    /** Travel direction on the ground plane, as an angle from +x (radians). */
    angle: number;
    /** Crest to crest, in world units. */
    length: number;
    /** Half the height from trough to crest. */
    amplitude: number;
    /** How fast the crests travel, in units per second. */
    speed: number;
};

/** A calm harbour swell: long waves a 30 unit hull can ride. */
export const HARBOUR_SWELL: Wave[] = [
    { angle: 0.35, length: 74, amplitude: 0.26, speed: 5.2 },
    { angle: 1.9, length: 41, amplitude: 0.15, speed: 3.9 },
    { angle: -1.1, length: 23, amplitude: 0.07, speed: 2.9 },
];

/** Height of the surface above still water at a point and time. */
export function waveHeight(
    waves: readonly Wave[],
    x: number,
    z: number,
    time: number
): number {
    let height = 0;
    for (const wave of waves) {
        const k = (2 * Math.PI) / wave.length;
        const along = Math.cos(wave.angle) * x + Math.sin(wave.angle) * z;
        height += wave.amplitude * Math.sin(k * (along - wave.speed * time));
    }
    return height;
}

/** The most the surface can rise above (or fall below) still water. */
export function maxWaveHeight(waves: readonly Wave[]): number {
    return waves.reduce((sum, wave) => sum + Math.abs(wave.amplitude), 0);
}
