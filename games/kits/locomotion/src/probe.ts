// What `pnpm games:check` reads to measure a walk. A game that declares
// `"locomotion": "lobby"` in game.json exposes its walker here; the check
// holds forward for two seconds and compares the ground covered with the
// lobby's. Only present when the page is opened with ?check.
import type { Walker } from "./motion.ts";
import { watchAim } from "./camera.ts";

export interface LocomotionProbe {
    /** Put the game where the visitor can walk, with clear ground ahead. */
    begin?(): void;
    /** The walker being driven right now, or null. */
    read(): {
        x: number;
        z: number;
        time: number;
        scale: number;
        floor: boolean;
        rest: { x: number; z: number; time: number };
        /** Frames the camera was aimed (`cameraPose`) while the drawn pose
         * and the whole-step state differed: at the drawn pose, at the
         * state (the avatar shakes against such a camera), or elsewhere. */
        aim: { shown: number; state: number; other: number };
    } | null;
    /** Stand the walker part-way through a step, so the frames that follow
     * tell a camera on the drawn pose from one on the whole-step state. */
    offbeat?(): void;
}

export function exposeLocomotionProbe(
    walker: () => Walker | null | undefined,
    begin?: () => void
) {
    const scope = globalThis as any;
    if (!/[?&]check\b/.test(String(scope.location?.search ?? ""))) return;
    const aim = { shown: 0, state: 0, other: 0 };
    const near = (a: { x: number; z: number }, b: { x: number; z: number }) =>
        Math.hypot(a.x - b.x, a.z - b.z) < 1e-6;
    watchAim((feet) => {
        const w = walker();
        // Standing still, or exactly on a step, the two are one place.
        if (!w || near(w.shown, w.state)) return;
        if (near(feet, w.shown)) aim.shown++;
        else if (near(feet, w.state)) aim.state++;
        else aim.other++;
    });
    const probe: LocomotionProbe = {
        begin,
        offbeat: () => walker()?.offbeat(),
        read() {
            const w = walker();
            return w
                ? {
                      x: w.state.x,
                      z: w.state.z,
                      time: w.state.time,
                      scale: w.scale,
                      floor: w.state.floor,
                      rest: { ...w.rest },
                      aim: { ...aim },
                  }
                : null;
        },
    };
    scope.__oncyberLocomotion = probe;
}
