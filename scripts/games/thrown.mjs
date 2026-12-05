// A game that threw while the check played it. Every stage after that
// fails for the same reason, each after its own long wait, and the one
// line that matters is lost among their findings. So the check stops at
// the throw and says it: what was thrown, where in the author's own files,
// and that nothing after it was checked. Pure: no browser and no files
// (the caller reads the source maps), so the words are tested here.
import { dirname, posix, relative, resolve } from "node:path";
import { originalPlace } from "./source-map.mjs";

/** How many frames of a stack are read. */
export const THROWN_FRAMES = 8;

/**
 * What the game threw in the first visit, or null: the stage of the run
 * whose report says the game's own code threw (games/runtime/src/check.ts),
 * else a game that never got as far as a report and said why (its host's
 * `page.fail`). `errors` are the page's console errors: a host that logs
 * what it caught leaves the stack there.
 *
 * @returns {{ stage: string, message: string, stack: string } | null}
 */
export function thrownIn({
    report = null,
    gameError = null,
    errors = [],
} = {}) {
    const threw = report?.stages?.find((one) => one.threw);
    if (threw)
        return {
            stage: threw.stage,
            message: String(threw.error ?? "the game threw"),
            stack: String(threw.stack ?? ""),
        };
    if (report || !gameError) return null;
    const message = String(gameError);
    // The same error as the console has it, with its name and its stack.
    const logged = errors.find(
        (text) => text.includes(message) && /\n\s+at /.test(text)
    );
    // "TypeError: ..." says more than the message alone; "Error: ..." does not.
    const first = logged?.split("\n")[0].trim();
    return {
        stage: "boot",
        message:
            first?.endsWith(message) && !first.startsWith("Error: ")
                ? first
                : message,
        stack: logged ?? "",
    };
}

/**
 * A game that gave the check nothing: no report and no error by the time
 * the check stopped waiting. Like a throw, everything after it would fail
 * for that one reason, so it is said the same way.
 *
 * @param {{ seconds: number, lifecycle: boolean, errors?: string[] }} how
 *   how long the check waited, whether the game is on the lifecycle (it
 *   owes a report) or only boots (it owes `ready`), and the page's console
 */
export const silentGame = ({ seconds, lifecycle, errors = [] }) => ({
    stage: "silent",
    message: lifecycle
        ? `no report in ${seconds} s: the scenario never finished`
        : `no \`ready\` in ${seconds} s`,
    stack: "",
    lifecycle,
    console: errors[0] ?? null,
});

/**
 * The frames of a browser's stack that are in files the check served:
 * `{ path, line, column }`, innermost first, `path` within the build
 * (`/assets/index-abc.js`): `served` is the address the build was under
 * (`/game-builds/<id>`), left off.
 */
export function stackFrames(
    stack,
    { served = "", limit = THROWN_FRAMES } = {}
) {
    const frames = [];
    for (const line of String(stack ?? "").split("\n")) {
        const at = /(https?:\/\/[^\s)]+?):(\d+):(\d+)\)?\s*$/.exec(line);
        if (!at) continue;
        let path;
        try {
            path = new URL(at[1]).pathname;
        } catch {
            continue;
        }
        if (served && path.startsWith(`${served}/`))
            path = path.slice(served.length);
        frames.push({ path, line: Number(at[2]), column: Number(at[3]) });
        if (frames.length >= limit) break;
    }
    return frames;
}

/**
 * Where it threw, as the game's author reads it: `src/game.js:521:9` for
 * each frame that came from a file of the game, innermost first; with
 * none of the game's own, the innermost one whatever it is.
 *
 * @param {string} stack the error's stack
 * @param {{ dir: string, out: string, served?: string,
 *   readMap(path: string): object | null }} how `dir` is the game's
 *   folder, `out` its build, `served` the address the build was under,
 *   and `readMap` returns the source map of the built file at `path` (as
 *   `stackFrames` gives it), or null
 */
export function thrownPlaces(stack, { dir, out, served = "", readMap }) {
    const maps = new Map();
    const places = [];
    for (const frame of stackFrames(stack, { served })) {
        if (!maps.has(frame.path)) maps.set(frame.path, readMap(frame.path));
        const map = maps.get(frame.path);
        const place = map && originalPlace(map, frame.line, frame.column);
        if (!place) continue;
        // A map's sources are written from where the built file is.
        const built = resolve(out, `.${posix.normalize(frame.path)}`);
        const file = resolve(dirname(built), place.source.split("?")[0]);
        const path = relative(dir, file).split("\\").join("/");
        places.push({
            own: !path.startsWith("..") && !path.includes("node_modules/"),
            text: `${path}:${place.line}:${place.column}`,
        });
    }
    const own = places.filter((place) => place.own);
    return (own.length ? own : places.slice(0, 1)).map((place) => place.text);
}

/** What a stage of the first visit is to a person. */
const DURING = {
    boot: "while it started (prepare or enter)",
    scenario: "while the scenario played it",
    lifecycle: "while it was suspended and restored",
    frames: "while its frames were measured",
};

/** Errors the runtime raises itself, in plain words. */
const RUNTIME = {
    RUNTIME_TIMEOUT:
        "a lifecycle call (prepare, enter, suspend or restore) did not finish in 30 s: something it awaits never arrives",
};

/**
 * What the check prints, last, for a game that threw or gave it nothing.
 *
 * @param {{ id: string, thrown: { stage: string, message: string,
 *   lifecycle?: boolean, console?: string | null },
 *   places: string[], again: string, hint?: boolean }} said `again` is
 *   the command that runs the check; `hint` says how to get the place
 *   when the build left no source map to read it from
 */
export function thrownLines({ id, thrown, places, again, hint = false }) {
    const rest = `  Nothing after it was checked: every stage after it fails for this one reason. Fix it, then run \`${again}\` again.`;
    if (thrown.stage === "silent")
        return [
            `${id}: failed. The game gave the check ${thrown.message}.`,
            thrown.lifecycle
                ? "  A game opened with `?check` plays scenario.json with `runCheck()` and posts its report (the starter's src/host.js does both). Either the host no longer does, or a step of the scenario waits on something that never happens."
                : "  Its host calls `page.ready()` once the first frame is drawn.",
            ...(thrown.console
                ? [
                      `  The page's console, first error: ${String(
                          thrown.console
                      ).slice(0, 300)}`,
                  ]
                : []),
            rest,
        ];
    return [
        `${id}: failed. The game threw ${
            DURING[thrown.stage] ?? `in ${thrown.stage}`
        }:`,
        `  ${thrown.message}`,
        ...(RUNTIME[thrown.message] ? [`  (${RUNTIME[thrown.message]})`] : []),
        // The runtime's own error has no place in the game worth naming.
        ...(RUNTIME[thrown.message]
            ? []
            : places.map((place) => `      at ${place}`)),
        ...(hint && !places.length && !RUNTIME[thrown.message]
            ? [
                  "  (The build left no source map, so the place is not known. `export default oncyberGame()` in vite.config.js keeps one for the check.)",
              ]
            : []),
        rest,
    ];
}

/** The finding the report keeps for it. */
export const thrownFinding = (thrown, places) => ({
    code: thrown.stage === "silent" ? "GAME_SILENT" : "GAME_THREW",
    message: `${thrown.message}${places.length ? ` (at ${places[0]})` : ""}`,
});
