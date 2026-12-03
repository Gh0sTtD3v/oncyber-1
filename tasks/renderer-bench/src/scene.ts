// What both engines draw: the same crowd layout, camera path, lights and
// colours as the lobby (features/lobby/createLobbyScene.tsx, lobbyEnvironment.ts).

export interface BenchOptions {
    count: number;
    avatarUrl: string;
    /** skinned: one animated model per visitor, each engine's standard path.
     *  baked: the lobby's GPU crowd, bone matrices baked into a texture and
     *  one instanced draw per avatar part. */
    mode: "skinned" | "baked";
    shadows: boolean;
    pixelRatio: number;
    width: number;
    height: number;
    webgl: boolean;
}

export interface EngineScene {
    backend: string;
    /** Advance the simulation by dt seconds and submit one frame. */
    frame(time: number, dt: number): void;
    /** The engine's own count, where it has one, for cross-checking. */
    engineStats?(): Record<string, number>;
    triangles: number;
    dispose(): void;
}

export type CreateScene = (
    canvas: HTMLCanvasElement,
    options: BenchOptions,
    mark: (name: string) => void,
) => Promise<EngineScene>;

export const ENV = {
    background: 0x050607,
    clear: [0.001518, 0.001821, 0.002125] as const,
    floor: [0.0025, 0.003, 0.0036] as const,
    grid: [0.009, 0.01, 0.012] as const,
    gridSpacing: 2,
    gridFadeStart: 8,
    gridFadeEnd: 44,
    floorFadeStart: 22,
    floorFadeEnd: 72,
};

/** The lobby benchmark's fan: rows widen with depth (crowdBenchmark.ts). */
export function crowdLayout(count: number) {
    const spots: {
        x: number;
        z: number;
        clip: "Walk" | "Idle";
        phase: number;
    }[] = [];
    let row = 0;
    while (spots.length < count) {
        const width = 10 + Math.floor(row * 1.2);
        const remaining = Math.min(width, count - spots.length);
        for (let column = 0; column < remaining; column++) {
            const index = spots.length;
            spots.push({
                x: (column - (remaining - 1) / 2) * 0.7,
                z: -1 - row * 0.7,
                clip: index % 2 === 0 ? "Walk" : "Idle",
                // Spread so the crowd doesn't move in step.
                phase: (index * 0.6180339) % 1,
            });
        }
        row++;
    }
    return spots;
}

/** Third-person camera sweeping slowly across the crowd. */
export function cameraAt(time: number) {
    const yaw = Math.sin(time * 0.25) * 0.5;
    return {
        position: [Math.sin(yaw) * 4, 2.3, Math.cos(yaw) * 4] as const,
        target: [0, 1, -6] as const,
    };
}

export const FOV = 58;
export const NEAR = 0.08;
export const FAR = 100;
// The lobby's lights (three's lightScale = π on the modern renderer).
export const LIGHTS = {
    ambient: 0.42 * Math.PI,
    sun: { intensity: 0.9 * Math.PI, position: [200, 200, 200] as const },
    edge: {
        intensity: 0.22 * Math.PI,
        color: 0xe7edff,
        position: [-8, 6, -10] as const,
    },
};

/** A soft dark disc, the lobby's contact shadow, drawn the same in both. */
export function shadowCanvas() {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const context = canvas.getContext("2d")!;
    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, "rgba(0,0,0,0.55)");
    gradient.addColorStop(1, "rgba(0,0,0,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 64, 64);
    return canvas;
}
