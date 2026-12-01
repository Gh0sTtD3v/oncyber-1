/**
 * Compiling ahead, one call at a time.
 *
 * The engine's `compileAsync` builds shaders in slices and has the card
 * compile them in the background, but it keeps its place in one slot: a
 * second call begun while a first is under way takes the slot over, and
 * one of the two fails. So whoever compiles ahead on a renderer takes a
 * turn here.
 *
 * `begin` is called when the turn comes, at once if no one is compiling,
 * and what it returns is the turn: the next begins when that has
 * settled. It is called then and not before because what the engine
 * compiles is what it finds showing at the moment it is asked: a caller
 * sets that up inside `begin`.
 */
const turns = new WeakMap<object, Promise<void>>();

export async function compileInTurn<T>(
    renderer: object,
    begin: () => PromiseLike<T> | T
): Promise<T> {
    // Others may have been waiting on the same turn and gone first.
    for (let under = turns.get(renderer); under; under = turns.get(renderer))
        await under;
    let work: Promise<T>;
    try {
        work = Promise.resolve(begin());
    } catch (error) {
        work = Promise.reject(error);
    }
    const settled: Promise<void> = work
        .then(
            () => undefined,
            () => undefined
        )
        .then(() => {
            if (turns.get(renderer) === settled) turns.delete(renderer);
        });
    turns.set(renderer, settled);
    return work;
}
