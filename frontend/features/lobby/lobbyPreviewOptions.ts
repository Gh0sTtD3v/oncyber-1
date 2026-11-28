import { CLASSIC_GAIT_FEEL, type LobbyGaitFeel } from "./locomotion";

/**
 * How travelling to a space looks, while Rayan compares the options. One URL
 * switch, read from the page or from the parent lobby when a space runs in
 * the lobby's same-origin frame, without changing subsequent visits:
 *
 *   ?travel=cubes   (default) cube reveals for both departure and arrival
 *   ?reveal=sweep   preview the alternate sweep arrival
 *   ?travel=sweep   legacy alias for reveal=sweep; the space appears with a shader front
 *                   spreading from your feet (cheaper, faster)
 *   ?travel=portal  choosing a space opens the round portal in front of you
 *                   (the profile portal from codex/new-portals-for-profile);
 *                   walk into it to go
 */
export type TravelStyle = "cubes" | "sweep" | "portal";

/** Preview options are URL-only. A previous portal experiment must never
 * silently replace the default experience on a later visit. */
export function readPreviewOption(name: string): string | null {
    try {
        const local = new URLSearchParams(window.location.search).get(name);
        if (local) return local;
        if (window.parent !== window)
            return new URLSearchParams(window.parent.location.search).get(name);
    } catch {
        /* No preferences from a cross-origin parent. */
    }
    return null;
}

export function readTravelStyle(): TravelStyle {
    const value = readPreviewOption("travel");
    return value === "sweep" || value === "portal" ? value : "cubes";
}

/** Transport and destination reveal are independent choices. */
export function readTransportStyle(): "standard" | "portal" {
    return readTravelStyle() === "portal" ? "portal" : "standard";
}

export function readRevealStyle(): "tiles" | "sweep" {
    const reveal = readPreviewOption("reveal");
    if (reveal === "sweep") return "sweep";
    if (reveal === "tiles" || reveal === "cubes") return "tiles";
    return readTravelStyle() === "sweep" ? "sweep" : "tiles";
}

/**
 * How the gait feels, while it is being tuned (see `LobbyGaitFeel`):
 *
 *   ?motion=classic    as it was before the paces were retuned
 *   ?runStride=0.74    the least a run's stride shrinks to (0.5 to 1)
 *   ?sprintPose=0.7    how much of the sprint clip a sprint is (0 to 1)
 *   ?sprintStride=1.125  how far a sprint's stride is stretched (1 to 1.4)
 *   ?turnSteps=1       gait cycles per full turn of the body (0 to 3)
 *   ?holdGait=0.35     seconds a run's pose is held through a reversal
 *
 * Null when the link asks for nothing.
 */
export function readGaitFeel(): Partial<LobbyGaitFeel> | null {
    const feel: Partial<LobbyGaitFeel> =
        readPreviewOption("motion") === "classic"
            ? { ...CLASSIC_GAIT_FEEL }
            : {};
    for (const key of Object.keys(
        CLASSIC_GAIT_FEEL
    ) as (keyof LobbyGaitFeel)[]) {
        const text = readPreviewOption(key);
        const value = text === null || text === "" ? NaN : Number(text);
        if (Number.isFinite(value)) feel[key] = value;
    }
    return Object.keys(feel).length ? feel : null;
}
