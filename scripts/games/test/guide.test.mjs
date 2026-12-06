// The agent's guide to building a game (games/llms.txt) must stay true:
// every path it names exists, every import it shows resolves, every doc
// page of an SDK area is linked, and the copy the site serves is the file.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
    GUIDE_SOURCE,
    GUIDE_TARGET,
    guidePage,
    sameText,
} from "../docs-sync.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (path) => readFileSync(join(repo, path), "utf8");
const guide = read(GUIDE_SOURCE);

test("every path the guide names exists", () => {
    const paths = [
        ...guide.matchAll(/`((?:docs|games|frontend|scripts)\/[^`\s]+)`/g),
    ]
        .map((match) => match[1].replace(/<id>/g, "lantern-tag"))
        .filter((path) => !path.includes("<"));
    assert.ok(paths.length > 20);
    // What a run of the check leaves in a game's folder is not in a
    // checkout: there the guide is held to the game ignoring that folder,
    // which is what makes the path the one the check writes to.
    const ignored = read("games/lantern-tag/.gitignore").split(/\r?\n/);
    const written = (path) => {
        const [, folder] =
            path.match(/^games\/lantern-tag\/(\.[a-z]+)\/?$/) ?? [];
        return folder && ignored.includes(`${folder}/`);
    };
    let checked = 0;
    for (const path of new Set(paths)) {
        if (written(path)) continue;
        checked++;
        assert.ok(existsSync(join(repo, path)), `${path} does not exist`);
    }
    assert.ok(checked > 20);
    // The one such path the guide names today, so the rule above is used.
    assert.ok(paths.some(written), "the guide no longer names .check/");
});

test("every import the guide shows resolves in the SDK", () => {
    // The names a game's Vite config maps differently from their file.
    const renamed = {
        "keys-browser": "keysBrowser",
        "device-controls": "deviceControls",
        "device-check": "deviceCheck",
    };
    const imports = new Set(
        [...guide.matchAll(/@oncyber\/[a-z-]+(?:\/[a-zA-Z0-9.-]+)*/g)].map(
            (match) => match[0].replace(/\.$/, "")
        )
    );
    assert.ok(imports.size >= 8);
    // A kit's own names (`exports` in its package.json), then its files.
    const kit = (folder, sub) => {
        const { exports = {} } = JSON.parse(read(`${folder}/package.json`));
        const named = exports[sub ? `./${sub}` : "."];
        return typeof named === "string"
            ? join(folder, named)
            : `${folder}/${sub ?? ""}`;
    };
    for (const name of imports) {
        const [, pkg, sub] = /^@oncyber\/([a-z-]+)(?:\/(.+))?$/.exec(name);
        const file =
            pkg === "game-runtime"
                ? !sub
                    ? "games/runtime/src/index.ts"
                    : `games/runtime/src/${renamed[sub] ?? sub}.ts`
                : pkg === "avatar-kit"
                ? "games/kits/avatar"
                : pkg === "kit-locomotion"
                ? "games/kits/locomotion/src/index.ts"
                : pkg === "kit-physics"
                ? `games/kits/physics/src/${sub ?? "index"}.ts`
                : pkg === "kit-look"
                ? `games/kits/look/src/${sub ?? "index"}.ts`
                : pkg === "game-ui"
                ? kit("games/kits/ui", sub)
                : null;
        assert.ok(file && existsSync(join(repo, file)), `${name}: ${file}`);
    }
});

test("the guide links every page about an SDK area", () => {
    // Pages about running and shipping games, not about writing one.
    const operations = [
        "field-health.md",
        "releases.md",
        "trust.md",
        "listing.md",
    ];
    for (const page of readdirSync(join(repo, "docs/games")))
        if (page.endsWith(".md") && !operations.includes(page))
            assert.ok(
                guide.includes(`docs/games/${page}`),
                `games/llms.txt does not mention docs/games/${page}`
            );
});

test("the guide names every command it relies on", () => {
    const scripts = JSON.parse(read("package.json")).scripts;
    for (const [, name] of guide.matchAll(/pnpm (games:[a-z:]+)/g))
        assert.ok(scripts[name], `pnpm ${name} is not a script`);
});

test("every oncyber command the guide shows is one the command has", async () => {
    const { COMMANDS } = await import("../../../games/cli/lib/args.mjs");
    const shown = new Set(
        [...guide.matchAll(/(?:^|[`\s;])oncyber ([a-z]+)\b/gm)].map(
            (match) => match[1]
        )
    );
    assert.ok(shown.size >= 6);
    for (const command of shown)
        assert.ok(
            Object.hasOwn(COMMANDS, command),
            `oncyber ${command} is not a command (games/cli/lib/args.mjs)`
        );
    // The import a game's vite.config.js is told to use.
    const exported = JSON.parse(read("games/cli/package.json")).exports;
    for (const [, name] of guide.matchAll(/`oncyber\/([a-z-]+)`/g))
        assert.ok(exported[`./${name}`], `oncyber/${name} is not exported`);
});

test("the site serves the guide as written", () => {
    assert.ok(
        sameText(read(GUIDE_TARGET), guidePage(guide)),
        "run node scripts/games/docs-sync.mjs"
    );
});
