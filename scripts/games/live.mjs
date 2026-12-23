#!/usr/bin/env node
// Work on a game live, in the real game page (docs/games/live.md).
//
//   pnpm games:live <id> [--no-site] [--no-follow] [--port <n>]
//   pnpm games:live <id> --push [--site <url>] [--once]
//
// With --push it starts nothing here: it sends each saved version of the
// game's code to a site (a preview, or oncyber.io) as a draft, which the
// open `/games/<id>?live` page swaps in (scripts/games/live-push.mjs).
//
// Starts, on this machine:
//   1. the game's own Vite dev server, on 127.0.0.1, accepting the page's
//      sandboxed frame (whose requests say `Origin: null`);
//   2. the site's development server (`pnpm dev`, port 13000), unless
//      --no-site: a preview deployment can frame the dev server instead;
//   3. a follower that fast-forwards this checkout to its branch on origin
//      every few seconds, unless --no-follow, so commits pushed from
//      anywhere else (a cloud agent, a teammate) show in the open page as
//      the dev server reloads them.
//
// Then prints the one link to open: /games/<id>?dev=<port>.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** The port a game's `dev` script names (`--port 14742`), or null. */
export function devPortOf(script) {
    const match = /--port[ =](\d{2,5})\b/.exec(script ?? "");
    return match ? Number(match[1]) : null;
}

/**
 * What the follower does with what `git` reports: `merge` to fast-forward,
 * `wait` when there is nothing new, or a reason it may not move the
 * checkout (local commits not on origin, uncommitted changes).
 */
export function followStep({ head, remote, ancestor, dirty }) {
    if (!remote || remote === head) return { act: "wait" };
    if (!ancestor)
        return {
            act: "hold",
            why: "this checkout has commits origin does not: push or reset them",
        };
    if (dirty)
        return {
            act: "hold",
            why: "uncommitted changes here: commit or stash them to keep following",
        };
    return { act: "merge" };
}

/** The files a fast-forward from `from` to `to` changes. */
const changedFiles = (from, to) =>
    git(["diff", "--name-only", from, to]).split("\n").filter(Boolean);

function git(args) {
    const run = spawnSync("git", args, { cwd: repo, encoding: "utf8" });
    return run.status === 0 ? run.stdout.trim() : "";
}

function follow(id, everyMs, onChange) {
    const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]);
    if (!branch || branch === "HEAD") {
        console.log("live: not on a branch, so nothing to follow");
        return;
    }
    let held = "";
    let busy = false;
    console.log(`live: following origin/${branch}`);
    const tick = () => {
        if (busy) return;
        busy = true;
        const fetch = spawn("git", ["fetch", "--quiet", "origin", branch], {
            cwd: repo,
            stdio: "ignore",
        });
        fetch.on("exit", () => {
            busy = false;
            const head = git(["rev-parse", "HEAD"]);
            const remote = git(["rev-parse", `origin/${branch}`]);
            const step = followStep({
                head,
                remote,
                ancestor:
                    spawnSync(
                        "git",
                        ["merge-base", "--is-ancestor", head, remote],
                        { cwd: repo }
                    ).status === 0,
                dirty: !!git(["status", "--porcelain", "--untracked-files=no"]),
            });
            if (step.act === "hold") {
                if (held !== remote)
                    console.log(`live: not following: ${step.why}`);
                held = remote;
                return;
            }
            held = "";
            if (step.act !== "merge") return;
            const files = changedFiles(head, remote);
            const merged = spawnSync(
                "git",
                ["merge", "--ff-only", "--quiet", remote],
                { cwd: repo, stdio: "inherit" }
            );
            if (merged.status !== 0) return;
            const subject = git(["log", "-1", "--format=%h %s", remote]);
            console.log(`live: pulled ${subject} (${files.length} files)`);
            onChange(files);
        });
    };
    tick();
    return setInterval(tick, everyMs);
}

/** Install a game's packages if they are missing or its lockfile moved. */
function install(game) {
    console.log(`live: installing games/${game}'s packages`);
    spawnSync("npm", ["install", "--no-audit", "--no-fund"], {
        cwd: join(repo, "games", game),
        stdio: "inherit",
    });
}

async function startGame(game, port) {
    const dir = join(repo, "games", game);
    // A game's vite.config.js resolves its aliases from the working folder.
    process.chdir(dir);
    const vite = await import(
        pathToFileURL(join(dir, "node_modules/vite/dist/node/index.js")).href
    );
    const server = await vite.createServer({
        root: dir,
        configFile: join(dir, "vite.config.js"),
        server: {
            host: "127.0.0.1",
            port,
            strictPort: true,
            // The page frames the game sandboxed, with an opaque origin:
            // its module requests say `Origin: null`. Only that may read
            // the dev server across origins; other sites still may not.
            cors: { origin: "null" },
        },
    });
    await server.listen();
    return server;
}

async function main(argv) {
    const id = argv.find((arg) => !arg.startsWith("--"));
    const flag = (name) => argv.includes(`--${name}`);
    const value = (name) => {
        const at = argv.indexOf(`--${name}`);
        return at >= 0 ? argv[at + 1] : undefined;
    };
    if (!id || !existsSync(join(repo, "games", id, "package.json"))) {
        console.error("usage: pnpm games:live <id> [--no-site] [--no-follow]");
        process.exit(1);
    }
    if (flag("push")) {
        if (!existsSync(join(repo, "games", id, "node_modules/vite")))
            install(id);
        const { runPush } = await import("./live-push.mjs");
        return runPush(id, argv);
    }
    const pkg = JSON.parse(
        readFileSync(join(repo, "games", id, "package.json"), "utf8")
    );
    const port = Number(value("port")) || devPortOf(pkg.scripts?.dev) || 14800;
    if (!existsSync(join(repo, "games", id, "node_modules/vite"))) install(id);
    let game = await startGame(id, port);

    if (!flag("no-site")) {
        const site = spawn("pnpm", ["-C", "frontend", "dev"], {
            cwd: repo,
            stdio: "inherit",
        });
        process.on("exit", () => site.kill());
    }
    if (!flag("no-follow"))
        follow(id, 3000, async (files) => {
            // New packages: install, and start the dev server again so it
            // optimises them; source changes reload by themselves.
            if (
                files.some((file) =>
                    new RegExp(`^games/${id}/package(-lock)?\\.json$`).test(
                        file
                    )
                )
            ) {
                install(id);
                await game.close();
                game = await startGame(id, port);
            }
        });

    const page = `/games/${id}?dev=${port}`;
    console.log(
        [
            "",
            `live: open http://localhost:13000${page}`,
            `      or a preview deployment of this branch + ${page}`,
            `      (the game alone: http://127.0.0.1:${port}/)`,
            "",
        ].join("\n")
    );
}

if (import.meta.url === pathToFileURL(process.argv[1]).href)
    main(process.argv.slice(2)).catch((error) => {
        console.error(error);
        process.exit(1);
    });
