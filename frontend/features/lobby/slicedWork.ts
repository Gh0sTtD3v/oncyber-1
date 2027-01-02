/** Long synchronous builds written as generators: `yield` marks a safe pause. */
export type SlicedWork<T> = Generator<void, T, void>;

export function finishNow<T>(work: SlicedWork<T>): T {
    for (;;) {
        const step = work.next();
        if (step.done) return step.value;
    }
}

/** Keep background construction below the visible animation's frame budget.
 * A slow frame is never permission to spend more time on loading next frame. */
const SLICE_MS = 3;

/** A sliced build that ran past its deadline and was abandoned. */
export class SlicedWorkTimeout extends Error {
    constructor() {
        super("The build ran past its deadline.");
        this.name = "SlicedWorkTimeout";
    }
}

/**
 * Runs `work` a slice per frame. With a `deadline` (a time on the `now`
 * clock), work still unfinished at a checkpoint past it is abandoned: the
 * generator is closed and the promise rejects with `SlicedWorkTimeout`, so
 * the caller can undo what it started and take a cheaper path.
 */
export async function finishInSlices<T>(
    work: SlicedWork<T>,
    pause: () => Promise<void>,
    now: () => number = () => performance.now(),
    deadline?: number
): Promise<T> {
    let sliceStart = now();
    for (;;) {
        const step = work.next();
        if (step.done) return step.value;
        if (deadline !== undefined && now() >= deadline) {
            work.return(undefined as T);
            throw new SlicedWorkTimeout();
        }
        if (now() - sliceStart < SLICE_MS) continue;
        await pause();
        sliceStart = now();
    }
}

/**
 * Passes `work` through slice by slice for a caller that slices it itself
 * (`yield*`). At a checkpoint past `deadline` the work is abandoned: the
 * generator is closed and `SlicedWorkTimeout` is thrown to the caller.
 */
export function* withDeadline<T>(
    work: SlicedWork<T>,
    deadline: number,
    now: () => number = () => performance.now()
): SlicedWork<T> {
    for (;;) {
        const step = work.next();
        if (step.done) return step.value;
        if (now() >= deadline) {
            work.return(undefined as T);
            throw new SlicedWorkTimeout();
        }
        yield;
    }
}
