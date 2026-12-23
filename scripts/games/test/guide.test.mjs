// The agent's guide to building a game (games/llms.txt) must stay true:
// every path it names exists, every import it shows resolves, every doc
// page of an SDK area is linked, and the copy the site serves is the file.
// The guide is an index: the detail is in the pages it points to
// (docs/games/*.md), so their imports and commands are held to the same.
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
/** The pages the guide sends an agent to, each with its text. */
const pages = readdirSync(join(repo, "docs/games"))
    .filter((page) => page.endsWith(".md"))
    .map((page) => [`docs/games/${page}`, read(`docs/games/${page}`)]);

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

test("every path a page the guide points to names exists", () => {
    // Made on a machine, never committed: a check's output, a build, a
    // person's settings.
    const made = (path) =>
        /^games\/lantern-tag\/\.[a-z]+\//.test(path) ||
        path.startsWith("frontend/public/game-builds/") ||
        path === "frontend/.env.local";
    let checked = 0;
    for (const [page, text] of pages)
        for (const [, named] of text.matchAll(
            /`((?:docs|games|frontend|scripts)\/[^`\s]+)`/g
        )) {
            const path = named
                .replace(/<id>/g, "lantern-tag")
                .replace(/[:#].*$/, "");
            if (/[<*]/.test(path) || made(path)) continue;
            checked++;
            assert.ok(
                existsSync(join(repo, path)),
                `${page} names ${named}, which does not exist`
            );
        }
    assert.ok(checked > 150);
});

/** Every `@oncyber/...` import a text shows, checked against the SDK. */
function importsResolve(text, where, least = 0) {
    const imports = new Set(
        [...text.matchAll(/@oncyber\/[a-z-]+(?:\/[a-zA-Z0-9.-]+)*/g)].map(
            (match) => match[0].replace(/\.$/, "")
        )
    );
    assert.ok(imports.size >= least);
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
                ? kit("games/runtime", sub)
                : pkg === "avatar-kit"
                ? "games/kits/avatar"
                : pkg === "kit-locomotion"
                ? "games/kits/locomotion/src/index.ts"
                : pkg === "kit-physics"
                ? `games/kits/physics/src/${sub ?? "index"}.ts`
                : pkg === "kit-look"
                ? `games/kits/look/src/${sub ?? "index"}.ts`
                : pkg === "kit-models"
                ? `games/kits/models/src/${sub ?? "index"}.js`
                : pkg === "game-ui"
                ? kit("games/kits/ui", sub)
                : null;
        assert.ok(
            file && existsSync(join(repo, file)),
            `${where} shows ${name}: ${file}`
        );
    }
}

test("every import the guide shows resolves in the SDK", () => {
    importsResolve(guide, GUIDE_SOURCE, 8);
});

test("every import a page the guide points to shows resolves in the SDK", () => {
    for (const [page, text] of pages) importsResolve(text, page);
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

test("every oncyber command the guide and its pages show is one the command has", async () => {
    const { COMMANDS } = await import("../../../games/cli/lib/args.mjs");
    const commands = (text) =>
        new Set(
            [...text.matchAll(/npx oncyber(?:@latest)? ([a-z]+)\b/g)].map(
                (match) => match[1]
            )
        );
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
    for (const [page, text] of pages)
        for (const command of commands(text))
            assert.ok(
                Object.hasOwn(COMMANDS, command),
                `${page}: oncyber ${command} is not a command`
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

test("the web performance guide is discoverable and matches the SDK", () => {
    const path = "docs/games/world-design.md";
    assert.ok(guide.includes(path));
    const page = read("frontend/content/docs/world-design.md");
    assert.ok(sameText(page.split("---\n\n")[1], read(path)));
});
