// The static contract scan never executes the game. Only the local
// gameplay check loads the author's test and its rule dependencies.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { scanModules } from "./ui-separation.mjs";

export function sourceFiles(dir, pattern = /\.(js|ts|mjs)$/) {
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        if (entry.isDirectory())
            return entry.name === "node_modules"
                ? []
                : sourceFiles(path, pattern);
        return entry.isFile() &&
            pattern.test(entry.name) &&
            !/\.test\./.test(entry.name)
            ? [path]
            : [];
    });
}

export function portability(source, manifest, files) {
    const list = (dir) => sourceFiles(dir, /\.[cm]?[jt]sx?$/);
    return scanModules(
        source,
        manifest,
        files ?? list(join(source, "src")),
        list
    );
}

/** Run locally with a fresh module graph on restore. Bound hangs in game
 * code, including an infinite loop during an import or a step. */
export function checkGameplay(
    source,
    manifest,
    scan = portability(source, manifest)
) {
    const fail = (message) => ({
        status: "failed",
        findings: [{ code: "GAMEPLAY_FAILED", message }],
    });
    if (scan.findings.length)
        return { status: "failed", findings: scan.findings };
    if (!scan.entry)
        return fail(
            "Set runtime.entries.game in game.json to a .js, .mjs or .ts file in src/."
        );
    if (!existsSync(join(source, "test/gameplay.mjs")))
        return fail(
            "Add test/gameplay.mjs to exercise a rule used by the game. See `npx oncyber docs contract`."
        );
    const result = spawnSync(
        process.execPath,
        [
            "--experimental-vm-modules",
            "--no-warnings",
            fileURLToPath(new URL("./gameplay-run.mjs", import.meta.url)),
        ],
        {
            cwd: source,
            encoding: "utf8",
            timeout: 10000,
            killSignal: "SIGKILL",
            input: JSON.stringify({
                entry: scan.entry,
                reachable: scan.reachable,
                actions: Object.keys(manifest?.runtime?.input ?? {}),
            }),
        }
    );
    if (result.error?.code === "ETIMEDOUT")
        return fail(
            "test/gameplay.mjs took more than 10 seconds. Step one rule synchronously."
        );
    if (result.status !== 0 || result.stdout !== "passed")
        return fail(
            `test/gameplay.mjs — ${
                result.error?.message ||
                result.stderr?.trim().slice(0, 700) ||
                "the rules test did not finish"
            }`
        );
    return { status: "passed", findings: [] };
}
