// Local child of checkGameplay. Load the test and its rules in a fresh
// JavaScript realm with no browser, Node globals or host service shims.
// This checks portability of a sample, not the safety of downloaded code.
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createContext, SourceTextModule, runInContext } from "node:vm";
import { sourceFiles } from "./portability.mjs";

const { entry, actions, reachable } = JSON.parse(readFileSync(0, "utf8"));
const root = process.cwd();
const test = join(root, "test/gameplay.mjs");
const sources = new Set(sourceFiles(join(root, "src")));
// The parent already checked and resolved these shared files. Never
// enumerate other projects or let a test pull in arbitrary outside files.
for (const name of reachable)
    if (name.startsWith("../src/") && /\.(js|mjs|ts)$/.test(name))
        sources.add(resolve(root, name));
const code = new Map();

function load(path, context) {
    if (!code.has(path)) {
        const source = readFileSync(path, "utf8");
        code.set(
            path,
            path.endsWith(".ts") ? stripTypeScriptTypes(source) : source
        );
    }
    return new SourceTextModule(code.get(path), {
        context,
        identifier: relative(root, path),
    });
}

function dependency(specifier, parent) {
    if (!specifier.startsWith(".")) return;
    const base = resolve(root, dirname(parent.identifier), specifier);
    return [
        base,
        base + ".js",
        base + ".mjs",
        base + ".ts",
        base.replace(/\.js$/, ".ts"),
        ...["js", "mjs", "ts"].map((ext) => join(base, "index." + ext)),
    ].find((path) => sources.has(path));
}

async function create() {
    const context = createContext(Object.create(null));
    const modules = new Map();
    const fixture = load(test, context);
    await fixture.link((specifier, parent) => {
        const path = dependency(specifier, parent);
        if (!path)
            throw Error(
                `${parent.identifier} imports ${specifier}. Import a browser-free rule from src/ using a relative ES module path.`
            );
        if (!modules.has(path)) modules.set(path, load(path, context));
        return modules.get(path);
    });
    await fixture.evaluate();
    const { action, default: step } = fixture.namespace;
    if (typeof step !== "function" || !actions.includes(action))
        throw Error(
            "Export a declared action name and a default step(state, input, seconds) function."
        );
    const copy = runInContext("JSON.parse", context);
    return {
        modules,
        resume: copy,
        advance(state, held) {
            const input = Object.fromEntries(
                actions.map((name) => [name, Number(held && name === action)])
            );
            return step(state, copy(JSON.stringify(input)), 1 / 60);
        },
    };
}

// Compare before and after JSON so undefined, NaN and other lossy values
// cannot silently disappear. Also retain the original state for step two.
function snapshot(state) {
    if (!state || typeof state !== "object" || typeof state.then === "function")
        throw Error("Return the next state synchronously as plain JSON data.");
    const saved = JSON.parse(JSON.stringify(state));
    if (!isDeepStrictEqual(structuredClone(state), saved))
        throw Error(
            "Gameplay state loses data in JSON. Use plain objects, arrays and finite numbers."
        );
    return saved;
}

try {
    const live = await create();
    if (!reachable.some((file) => live.modules.has(resolve(root, file))))
        throw Error(
            `Import a real rule also imported by ${entry}. The test and game share no local module.`
        );
    const state = live.advance(undefined, true);
    const saved = snapshot(state);
    const replay = await create();
    if (!isDeepStrictEqual(saved, snapshot(replay.advance(undefined, true))))
        throw Error(
            "The first step is not repeatable. Start with a fixed clock and random seed."
        );
    const idle = await create();
    if (isDeepStrictEqual(saved, snapshot(idle.advance(undefined, false))))
        throw Error(
            "The declared action had no effect. Start where one action changes the state."
        );
    const expected = snapshot(live.advance(state, true));
    const fresh = await create();
    const restored = fresh.resume(JSON.stringify(saved));
    if (!isDeepStrictEqual(expected, snapshot(fresh.advance(restored, true))))
        throw Error(
            "The next step after JSON restore differs. Save all rule state and seed randomness."
        );
    process.stdout.write("passed");
} catch (error) {
    console.error(error?.message ?? String(error));
    process.exitCode = 1;
}
