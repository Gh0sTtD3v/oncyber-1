// The check's stages by name (games.mjs runs them): which run in the first
// visit and which have a visit of their own, the page of docs/games/ that
// holds each one's rules, what `--only` may name, the queue that runs
// several at once, and what a failed run says to do next. Pure: no browser
// and no files, so the words and the order are tested here.

/** Stages of the first visit to the game: one page load, in this order. */
export const FIRST_VISIT = [
    "boot",
    "scenario",
    "lifecycle",
    "frames",
    "renderer",
    "sound",
    "loading",
    "health",
    "departure",
];

/** Stages with a visit of their own (`static` reads the files only). */
export const OWN_VISIT = [
    "static",
    "gameplay",
    "locomotion",
    "process",
    "devices",
    "results",
    "party",
    "keys",
    "safe-area",
    "avatars",
    "social",
    "hosted",
    "saved",
];

/** The page of docs/games/ with each stage's rules, without `.md`. */
export const STAGE_PAGE = {
    static: "contract",
    gameplay: "contract",
    boot: "contract",
    scenario: "contract",
    lifecycle: "contract",
    frames: "scene-profile",
    renderer: "contract",
    sound: "sound",
    loading: "loading-and-pausing",
    health: "field-health",
    departure: "departure",
    locomotion: "locomotion",
    process: "good-game",
    devices: "devices",
    results: "results",
    party: "party",
    keys: "keys-focus",
    "safe-area": "safe-area",
    avatars: "avatar-kit",
    social: "voice-chat",
    hosted: "releases",
    saved: "saved-data",
};

/** Every name `--only` takes, as a message lists them. */
export const STAGE_NAMES = `first (${FIRST_VISIT.join(", ")}), ${OWN_VISIT.join(
    ", "
)}`;

/**
 * What `--only <names>` asks for. The first visit's stages run together,
 * as "first" or by any of their names; `static` is not kept because it
 * runs every time (it only reads the files).
 *
 * @param {string | undefined} value the names, separated by commas
 * @returns {{ stages: Set<string> } | { error: string }}
 */
export function onlyStages(value) {
    const names = String(value ?? "")
        .split(",")
        .map((name) => name.trim())
        .filter(Boolean);
    // `--only` with no name, or with the next flag as its value.
    if (!names.length || names.some((name) => name.startsWith("--")))
        return {
            error: `--only takes stage names, separated by commas. Stages: ${STAGE_NAMES}`,
        };
    const unknown = names.filter(
        (name) =>
            name !== "first" &&
            !FIRST_VISIT.includes(name) &&
            !OWN_VISIT.includes(name)
    );
    if (unknown.length)
        return {
            error: `--only takes stage names, separated by commas (not: ${unknown.join(
                ", "
            )}). Stages: ${STAGE_NAMES}`,
        };
    const stages = new Set(
        names.map((name) => (FIRST_VISIT.includes(name) ? "first" : name))
    );
    stages.delete("static");
    return { stages };
}

/**
 * A queue with `limit` places: `side(run, seconds)` runs `run` when one is
 * free and resolves with what it returns. `seconds` is about how long the
 * job takes: of those waiting, the longest goes first, so the last one to
 * end ends sooner.
 */
export function slots(limit) {
    let free = Math.max(1, limit);
    const waiting = [];
    return async (run, seconds = 0) => {
        if (free > 0) free--;
        else await new Promise((go) => waiting.push({ go, seconds }));
        try {
            return await run();
        } finally {
            const next = waiting.reduce(
                (a, b) => (a && a.seconds >= b.seconds ? a : b),
                null
            );
            if (next) {
                waiting.splice(waiting.indexOf(next), 1);
                next.go();
            } else free++;
        }
    };
}

/** The most stages that run at once unless GAMES_CHECK_JOBS says. */
export const MAX_JOBS = 3;

/**
 * How many stages run at once after the first visit. Each has a browser of
 * its own, so one core is left for this script and its servers. A window
 * to watch (`--headed`) is one at a time. GAMES_CHECK_JOBS sets it.
 */
export function checkJobs({ headed = false, env = {}, cores = 1 } = {}) {
    if (headed) return 1;
    const asked = Math.floor(Number(env.GAMES_CHECK_JOBS));
    return Math.max(1, asked > 0 ? asked : Math.min(MAX_JOBS, cores - 1));
}

/** The first of a stage's findings, in a few words. */
export const firstOf = (findings) =>
    findings?.length
        ? `${findings[0].code}: ${String(findings[0].message).slice(0, 140)}${
              findings.length > 1 ? ` (+${findings.length - 1} more)` : ""
          }`
        : "";

/** One stage's line as it ends: when, its name, how it went. */
export const stageLine = (seconds, name, status = "done", detail = "") =>
    `  [${String(Math.round(seconds)).padStart(3)} s] ${name.padEnd(
        11
    )} ${status}${detail ? ` · ${detail}` : ""}`;

/**
 * After a failed run: the stages that failed, where their rules are, and
 * how to run them alone.
 *
 * @param {Iterable<[string, string]>} ended each stage and how it ended
 * @param {{ pageOf(stage: string): string, again: string }} how the page
 *   of a stage as its author reads it, and the command that runs the check
 */
export function failedLines(ended, { pageOf, again }) {
    const failed = [...ended]
        .filter(([, status]) => status === "failed")
        .map(([name]) => name);
    if (!failed.length) return [];
    const pages = [...new Set(failed.map(pageOf))];
    return [
        `  failed: ${failed.join(", ")}. The rules: ${pages
            .map((page) => `\`${page}\``)
            .join(", ")}.`,
        `  After a fix, \`${again} --only ${failed.join(",")}\` runs ${
            failed.length === 1 ? "that stage" : "those stages"
        } alone, in seconds. A publish still needs the whole check.`,
    ];
}

/**
 * Starts the check's browser. With no PW_CHANNEL and no downloaded Chromium,
 * it tries an installed Chrome before giving up, so a machine that has Chrome
 * needs no `playwright install`. The first error is the one kept.
 */
export async function launchBrowser(chromium, options = {}) {
    const channel = process.env.PW_CHANNEL || "";
    // Chrome's own updater reaches out at start; a check talks to nobody.
    options = {
        ...options,
        args: [
            ...(options.args ?? []),
            // The macOS headless shell can expose WebGPU but lose the
            // device on its first canvas frame without GPU compositing.
            ...(process.platform === "darwin" && options.headless !== false
                ? ["--enable-gpu"]
                : []),
            "--disable-component-update",
        ],
    };
    try {
        return await chromium.launch({
            ...options,
            channel: channel || undefined,
        });
    } catch (error) {
        if (
            channel ||
            !/Executable doesn't exist|playwright install/i.test(
                String(error?.message ?? error)
            )
        )
            throw error;
        try {
            return await chromium.launch({ ...options, channel: "chrome" });
        } catch {
            throw error;
        }
    }
}

/**
 * Why the check's browser did not start, in words that say what to run, or
 * null when the failure is not one of the two known ones (it is then thrown
 * as it is). Playwright's own message is a banner inside a stack trace.
 */
export function launchProblem(error, { channel = "" } = {}) {
    const text = String(error?.message ?? error);
    if (/Executable doesn't exist|playwright install/i.test(text))
        return channel
            ? `the check's browser is not installed: PW_CHANNEL=${channel} asks for an installed ${channel}, and there is none here. Install it, or unset PW_CHANNEL and run \`npx playwright install chromium\``
            : "the check's browser is not downloaded yet. In the game's folder: `npx playwright install chromium` (once), then run this again (an installed Chrome is used when there is one)";
    if (
        /error while loading shared libraries|Host system is missing dependencies/i.test(
            text
        )
    )
        return "the check's browser is downloaded but this machine lacks the system libraries it needs. Run `npx playwright install-deps chromium` (Linux, needs root), then run this again";
    return null;
}
