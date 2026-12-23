// The command as it is run: which site each command talks to, and that
// what it prints on a mistake is a command that works as written.
import assert from "node:assert/strict";
import {
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { BETA_SITE, saveCredentials, savedSites } from "../lib/auth.mjs";
import { COMMANDS } from "../lib/args.mjs";
import { main } from "../lib/cli.mjs";
import { readTopic } from "../lib/docs.mjs";
import { explain } from "../lib/site.mjs";
import { createStandin } from "./standin.mjs";

// The saved logins of this test are its own.
const home = mkdtempSync(join(tmpdir(), "oncyber-cli-home-"));
const realHome = process.env.HOME;
process.env.HOME = home;
process.env.USERPROFILE = home;
after(() => {
    process.env.HOME = realHome;
    rmSync(home, { recursive: true, force: true });
});

/** Run the command; what it printed, and how it ended. */
async function run(argv, { cwd = home, env = {}, open, tty } = {}) {
    const lines = [];
    const log = console.log;
    const error = console.error;
    console.log = (...words) => lines.push(words.join(" "));
    console.error = (...words) => lines.push(words.join(" "));
    try {
        const code = await main(argv, { cwd, env, open, tty });
        return { code, text: lines.join("\n") };
    } catch (thrown) {
        return { code: 1, text: lines.join("\n"), error: thrown.message };
    } finally {
        console.log = log;
        console.error = error;
    }
}

/** A game's folder whose package.json names `site`. */
function gameFolder(site) {
    const dir = mkdtempSync(join(home, "game-"));
    writeFileSync(join(dir, "game.json"), "{}");
    writeFileSync(
        join(dir, "package.json"),
        JSON.stringify({
            oncyber: { id: "sky-run", ...(site ? { site } : {}) },
        })
    );
    return dir;
}

test("portability checks both starters without installing, building or publishing", async () => {
    for (const [id, ...options] of [
        ["test-game"],
        ["test-world", "--experience"],
    ]) {
        assert.equal((await run(["new", id, ...options])).code, 0);
        const cwd = join(home, id);
        const scan = () => run(["check", "--portability"], { cwd });
        const clean = await scan();
        assert.equal(clean.code, 0, clean.text);
        assert.match(clean.text, /src\/game.js/);
        assert.match(
            readFileSync(join(cwd, "src/renderer.js"), "utf8"),
            /graphics.canvas/
        );
        mkdirSync(join(cwd, "src/logic"));
        writeFileSync(join(cwd, "src/logic/ride.ts"), "globalThis.fetch(url)");
        const dirty = await scan();
        assert.equal(dirty.code, 1);
        assert.match(
            dirty.text,
            /GAME_PORTABILITY src\/logic\/ride.ts:1 uses fetch/
        );
    }
    const cwd = gameFolder();
    assert.equal((await run(["check", "--portability"], { cwd })).code, 1);
    assert.notEqual(
        (await run(["check", "--portability", "--only", "party"], { cwd }))
            .code,
        0
    );
});

test("publish and push stop before the build or upload for a custom WebGL shader", async () => {
    const cwd = gameFolder("http://localhost:4010");
    const env = { ONCYBER_SESSION_TOKEN: "local-test" };
    mkdirSync(join(cwd, "src"));
    const path = join(cwd, "src/game.js");
    const code = `import * as THREE from "three";
        async function prepare() {
            const renderer = new THREE.WebGLRenderer();
            const material = new THREE.ShaderMaterial();
        }`;
    writeFileSync(path, code);
    for (const argv of [
        ["webgpu", "--dry-run"],
        ["publish"],
        ["push", "-m", "test"],
    ]) {
        const result = await run(argv, { cwd, env });
        assert.equal(result.code, 1);
        assert.match(result.error, /src\/game.js:4 .*GLSL/);
        assert.equal(readFileSync(path, "utf8"), code);
    }
});

test("publish converts a supported renderer before building and keeps the original", async () => {
    const cwd = gameFolder("http://localhost:4010");
    const env = { ONCYBER_SESSION_TOKEN: "local-test" };
    mkdirSync(join(cwd, "src"));
    const path = join(cwd, "src/game.js");
    const code = `import * as THREE from "three";
        async function prepare() {
            const renderer = new THREE.WebGLRenderer();
        }`;
    writeFileSync(path, code);
    const preview = await run(["webgpu", "--dry-run"], { cwd });
    assert.equal(preview.code, 0);
    assert.match(preview.text, /would convert src\/game.js/);
    assert.equal(readFileSync(path, "utf8"), code);
    // No build script in this fixture: stop before launching a browser or connecting.
    const result = await run(["publish"], { cwd, env });
    assert.equal(result.code, 1);
    assert.match(result.error, /no "build" script/);
    const backup = result.text.match(/Original files saved in (.+)/)[1];
    assert.equal(readFileSync(join(cwd, backup, "src/game.js"), "utf8"), code);
    assert.match(readFileSync(path, "utf8"), /await renderer\.init\(\)/);
});

test("oncyber new: the game names oncyber.io, and the next steps need no flag", async () => {
    const made = await run(["new", "sky-run", "--name", "Sky Run"]);
    assert.equal(made.code, 0);
    const pkg = JSON.parse(
        readFileSync(join(home, "sky-run", "package.json"), "utf8")
    );
    assert.deepEqual(pkg.oncyber, { id: "sky-run", site: "oncyber" });
    // Every step is a command that runs as written, in order.
    for (const step of [
        "cd sky-run && npm install",
        "npx oncyber docs ",
        "npx oncyber dev ",
        "npx oncyber check ",
        "npx oncyber login ",
        "npx oncyber publish ",
        "npx oncyber live ",
    ])
        assert.ok(made.text.includes(step), step);
    assert.doesNotMatch(made.text, /--site oncyber/);
    assert.match(made.text, /"oncyber": \{ "site":\s+"oncyber" \}/);
    // Nothing is suggested bare: `oncyber` is not on the path after npx.
    assert.doesNotMatch(made.text, /(?<!npx )oncyber (check|login|publish)/);
});

test("a command talks to the site the game names, and says how to sign in there", async () => {
    const standin = await createStandin();
    try {
        const game = gameFolder(standin.url);
        const refused = await run(["games"], { cwd: game });
        assert.equal(refused.code, 1);
        assert.match(
            refused.error,
            new RegExp(
                `^not signed in to ${standin.url}\\. Run \`npx oncyber login\` \\(add \`--code\``
            )
        );
        // Signed in to another site: said, with the flag that reaches it.
        saveCredentials({ token: "t", userId: "u", baseUrl: BETA_SITE });
        const elsewhere = await run(["games"], { cwd: game });
        assert.match(
            elsewhere.error,
            new RegExp(
                `This machine is signed in to ${BETA_SITE}: \`--site beta\` on a command talks to it instead\\.`
            )
        );
        // A flag chose the site: the hint carries the flag, as typed.
        const flagged = await run(["games", "--site", standin.url], {
            cwd: gameFolder("beta"),
        });
        assert.match(
            flagged.error,
            new RegExp(`Run \`npx oncyber login --site ${standin.url}\``)
        );

        // Signed in there: the command reaches that site with no flag.
        saveCredentials({
            token: "test-token",
            userId: "account-1",
            baseUrl: standin.url,
        });
        const listed = await run(["games"], { cwd: game });
        assert.equal(listed.code, 0);
        assert.match(
            listed.text,
            new RegExp(`No games published on ${standin.url} by this account`)
        );
        // Outside a game's folder: the site of the last sign-in.
        const outside = await run(["games"]);
        assert.match(outside.text, new RegExp(`on ${standin.url} by`));
    } finally {
        await standin.close();
    }
});

test("login --code prints the command that finishes it, flag included", async () => {
    const game = gameFolder("https://example.test");
    const started = await run(["login", "--code"], { cwd: game });
    assert.equal(started.code, 0);
    assert.match(
        started.text,
        /https:\/\/example\.test\/cli-auth\?challenge=[\w-]+&paste=1/
    );
    // The code pasted back comes first; the approval alone still works.
    assert.match(
        started.text,
        /The page then shows a code[^]*npx oncyber login --code <code>/
    );
    assert.match(
        started.text,
        /`npx oncyber login --code` picks the approval up by itself/
    );
    const flagged = await run(["login", "--code", "--site", "local"], {
        cwd: game,
    });
    assert.match(flagged.text, /http:\/\/localhost:13000\/cli-auth/);
    assert.match(flagged.text, /`npx oncyber login --site local --code`/);
    // A code for the sign-in started on another site: said, both ways out.
    const wrong = await run(["login", "--code", "abc"], { cwd: game });
    assert.equal(wrong.code, 1);
    assert.match(
        wrong.error,
        /the sign-in started here was for http:\/\/localhost:13000, and this command talks to https:\/\/example\.test\. Finish it there \(`npx oncyber login --site local --code <code>`\), or start one for this site: `npx oncyber login --code`/
    );
});

test("logout forgets this site's login and keeps the others; --all forgets each", async () => {
    rmSync(join(home, ".oncyber"), { recursive: true, force: true });
    saveCredentials({ token: "a", userId: "u", baseUrl: BETA_SITE });
    saveCredentials({
        token: "b",
        userId: "u",
        baseUrl: "http://localhost:13000",
    });
    const game = gameFolder("local");
    const out = await run(["logout"], { cwd: game });
    assert.match(
        out.text,
        new RegExp(
            `^Signed out of http://localhost:13000\\. Still signed in to ${BETA_SITE} \\(\`npx oncyber logout --all\``
        )
    );
    assert.deepEqual(savedSites(), [BETA_SITE]);
    assert.match(
        (await run(["logout"], { cwd: game })).text,
        /^No saved login for http:\/\/localhost:13000\./
    );
    assert.match((await run(["logout", "--all"])).text, /^Removed /);
    assert.deepEqual(savedSites(), []);
    assert.equal((await run(["logout", "--all"])).text, "No saved login.");
});

test("a site named wrongly is said where it was written", async () => {
    const game = gameFolder("nowhere");
    const bad = await run(["games"], { cwd: game });
    assert.equal(bad.code, 1);
    assert.match(
        bad.error,
        /"oncyber": \{ "site" \} in package\.json is not a URL: nowhere \(a URL, or beta, oncyber, local\)/
    );
    const flag = await run(["games", "--site", "nope"], { cwd: game });
    assert.match(flag.error, /--site is not a URL: nope/);
});

test("oncyber new --site: the game names that site instead", async () => {
    const made = await run(["new", "moon-yard", "--site", "local"]);
    assert.equal(made.code, 0);
    assert.deepEqual(
        JSON.parse(
            readFileSync(join(home, "moon-yard", "package.json"), "utf8")
        ).oncyber,
        { id: "moon-yard", site: "local" }
    );
    assert.match(made.text, /"oncyber": \{ "site":\s+"local" \}\), so none/);
    // A URL is kept as its origin; anything else is refused before a file is written.
    const own = await run(["new", "own-site", "--site", "https://play.test/x"]);
    assert.equal(own.code, 0);
    assert.equal(
        JSON.parse(readFileSync(join(home, "own-site", "package.json"), "utf8"))
            .oncyber.site,
        "https://play.test"
    );
    const bad = await run(["new", "bad-site", "--site", "nope"]);
    assert.equal(bad.code, 1);
    assert.match(bad.error, /--site is not a URL: nope/);
    // The folder is there already: said with what to do.
    const twice = await run(["new", "moon-yard"]);
    assert.match(
        twice.error,
        /^\.\/moon-yard already exists and is not empty: choose another id/
    );
});

test("a mistake in the command line: one line, that command's usage, exit 2", async () => {
    const slip = await run(["publsh"]);
    assert.equal(slip.code, 2);
    assert.deepEqual(slip.text.split("\n").length, 2);
    assert.match(
        slip.text,
        /^oncyber: unknown command: publsh\. Did you mean `publish`\?\nCommands: new, /
    );
    const flag = await run(["check", "--fast"]);
    assert.equal(flag.code, 2);
    assert.equal(
        flag.text,
        [
            "oncyber: oncyber check has no --fast",
            "usage: npx oncyber check [--only <stages>] [--no-build] [--video] [--headed] | check --portability",
            "`npx oncyber check --help` says what each part does.",
        ].join("\n")
    );
    // A mistake a command finds itself is answered the same way.
    const link = await run(["link", "sky-run"], { cwd: gameFolder("beta") });
    assert.equal(link.code, 2);
    assert.match(
        link.text,
        /^oncyber: oncyber link needs the address to give sky-run \(`npx oncyber link sky-run <slug>`\), or --clear to give its address up\nusage: npx oncyber link /
    );
    // One command's help is its own.
    const help = await run(["publish", "--help"]);
    assert.equal(help.code ?? 0, 0);
    assert.match(help.text, /^npx oncyber publish \[--fresh\]/);
    assert.doesNotMatch(help.text, /oncyber unpublish/);
});

test("login <code> finishes a sign-in like login --code <code>", async () => {
    const standin = await createStandin();
    try {
        const game = gameFolder(standin.url);
        await run(["login", "--code"], { cwd: game });
        // The code is taken as a code, not answered with usage.
        const bare = await run(["login", "good-code"], { cwd: game });
        assert.equal(bare.code ?? 0, 0, bare.error);
        assert.match(
            bare.text,
            new RegExp(`^Signed in to ${standin.url} as account-1\\.`)
        );
        assert.deepEqual(savedSites(), [standin.url]);
        // Signed in now, so another sign-in starts after a logout.
        const already = await run(["login", "--code"], { cwd: game });
        assert.match(already.text, /^Already signed in to .* as account-1/);
        await run(["logout"], { cwd: game });
        // A code the site does not know: what to do, not the site's raw words.
        await run(["login", "--code"], { cwd: game });
        const wrong = await run(["login", "--code", "nope"], { cwd: game });
        assert.equal(wrong.code, 1);
        assert.equal(
            wrong.error,
            "the site did not take that code: it is mistyped, already used, or more than a day old. Open the same link again for a fresh code (the link is good for a day), or start over: `npx oncyber login --code` prints a new link"
        );
    } finally {
        await standin.close();
    }
});

test("run one folder above the game: the folder to go to is named", async () => {
    const above = mkdtempSync(join(home, "above-"));
    const none = await run(["check"], { cwd: above });
    assert.equal(none.code, 1);
    assert.match(
        none.error,
        /^no game\.json here\. Run this in a game's folder, or make one with `npx oncyber new <id>`$/
    );
    mkdirSync(join(above, "sky-run"));
    writeFileSync(join(above, "sky-run", "game.json"), "{}");
    mkdirSync(join(above, "node_modules", "other"), { recursive: true });
    writeFileSync(join(above, "node_modules", "other", "game.json"), "{}");
    const below = await run(["check"], { cwd: above });
    assert.equal(
        below.error,
        "no game.json here. The game is one folder down: run this in ./sky-run (`cd sky-run` first)"
    );
    // And from inside the game, in its source: the way back is named.
    writeFileSync(join(above, "sky-run", "package.json"), "{}");
    mkdirSync(join(above, "sky-run", "src", "props"), { recursive: true });
    const inside = await run(["look", "bench.js"], {
        cwd: join(above, "sky-run", "src", "props"),
    });
    assert.equal(inside.code, 1);
    assert.equal(
        inside.error,
        "no game.json here. This is inside a game, whose folder is ../..: run this there, with paths from there (`cd ../..` first)"
    );
});

test("docs: pages are listed by what they are about, and a slip is answered", async () => {
    const list = await run(["docs", "--list"]);
    assert.match(
        list.text,
        /^guide +Building a game for Oncyber: start here$/m
    );
    assert.match(list.text, /^party +Parties: /m);
    assert.match(list.text, /^live +Live editing$/m);
    assert.match(list.text, /Read one with `npx oncyber docs <name>`/);
    // Every page has a subject, not a file name.
    for (const line of list.text
        .split("\n")
        .filter((l) => /^[a-z-]+ {2,}/.test(l)))
        assert.doesNotMatch(line, /\.md$/, line);
    const slip = await run(["docs", "partys"]);
    assert.equal(slip.code, 1);
    assert.match(
        slip.error,
        /^no page named partys\. Did you mean `npx oncyber docs party`\? Pages: guide, /
    );
    // Every page a command's help points to is there.
    for (const [name, spec] of Object.entries(COMMANDS))
        if (spec.more) assert.ok(readTopic(spec.more).text.length > 200, name);
});

test("look: what is wrong with the file is one line, before anything starts", async () => {
    const game = gameFolder("beta");
    const none = await run(["look", "src/world.js"], { cwd: game });
    assert.equal(none.code, 1);
    assert.equal(
        none.text,
        "oncyber: src/world.js is not a file in this folder. Give the module that builds the thing, from the game's folder: npx oncyber look src/world.js"
    );
    mkdirSync(join(game, "src"));
    writeFileSync(join(game, "src/notes.md"), "");
    writeFileSync(join(game, "src/world.js"), "export const crate = 1;\n");
    const neither = await run(["look", "src/notes.md"], { cwd: game });
    assert.equal(neither.code, 1);
    assert.match(neither.text, /^oncyber: src\/notes\.md is neither a module/);
    const flag = await run(["look", "src/world.js", "--span", "wide"], {
        cwd: game,
    });
    assert.equal(flag.code, 1);
    assert.match(flag.text, /^oncyber: --span is a width in metres/);
    // A game with nothing installed: what to run.
    const bare = await run(["look", "src/world.js"], { cwd: game });
    assert.equal(bare.code, 1);
    assert.match(
        bare.text,
        /^oncyber: the game's packages are not installed: run `npm install` in its folder first$/
    );
    // Outside a game's folder it is the same answer as every command's.
    const outside = await run(["look", "src/world.js"], {
        cwd: mkdtempSync(join(home, "nowhere-")),
    });
    assert.match(outside.error, /^no game\.json here\./);
});

test("check --only: a stage named wrongly is said before anything is built", async () => {
    const game = gameFolder("beta");
    const wrong = await run(["check", "--only", "partys"], { cwd: game });
    assert.equal(wrong.code, 2);
    assert.match(
        wrong.text,
        /^oncyber: --only takes stage names, separated by commas \(not: partys\)\. Stages: first \(boot, /
    );
    assert.match(wrong.text, /\nusage: npx oncyber check /);
});

test("a saved login the site no longer takes: the command that signs in there again", async () => {
    const standin = await createStandin();
    try {
        rmSync(join(home, ".oncyber"), { recursive: true, force: true });
        saveCredentials({
            token: "expired-token",
            userId: "account-1",
            baseUrl: standin.url,
        });
        const game = gameFolder(standin.url);
        const refused = await run(["games"], { cwd: game });
        assert.equal(refused.code, 1);
        assert.equal(
            refused.error,
            `${standin.url} did not accept the saved login (it may have expired). Run \`npx oncyber login\` again`
        );
        // Reached by a flag: the command carries it.
        const flagged = await run(["games", `--site=${standin.url}`], {
            cwd: gameFolder("beta"),
        });
        assert.equal(
            flagged.error,
            `${standin.url} did not accept the saved login (it may have expired). Run \`npx oncyber login --site ${standin.url}\` again`
        );
    } finally {
        await standin.close();
    }
});

test("a game this account has not published: what lists its games, and what publishes this one", () => {
    assert.deepEqual(
        explain("moon-yard is not a game this account has published.", {
            status: 500,
            method: "gamePublish.health",
            site: "https://play.test",
        }),
        {
            code: "NOT_PUBLISHED",
            message:
                "moon-yard is not a game this account has published on https://play.test. `npx oncyber games` lists what it has; `npx oncyber publish` in the game's folder publishes this one",
        }
    );
});

test("a site with no accounts set up says so, not Google's words", () => {
    const answer = explain(
        "Unable to detect a Project Id in the current environment.",
        { status: 500, method: "cli.claim", site: "http://localhost:13000" }
    );
    assert.equal(answer.code, "SITE_NOT_SET_UP");
    assert.match(answer.message, /pnpm dev:local/);
    assert.doesNotMatch(answer.message, /Project Id/);
});

test("world: a space is found by its link, pulled to a file, and a slip is answered", async () => {
    const { createServer } = await import("node:http");
    const asked = [];
    const server = createServer((req, res) => {
        let body = "";
        req.on("data", (chunk) => (body += chunk));
        req.on("end", () => {
            const { method, params, token } = JSON.parse(body);
            asked.push([req.url, method, token]);
            const value =
                method === "listMine"
                    ? {
                          spaces: [
                              {
                                  id: "AbCdEfGhIjKlMnOpQrSt",
                                  info: {
                                      headline: "Hall",
                                      customLink: "hall",
                                  },
                                  visits: 3,
                              },
                          ],
                      }
                    : method === "get"
                    ? {
                          id: params[0].id,
                          info: { headline: "Hall" },
                          artworks: {},
                          kitbash: {},
                      }
                    : null;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ type: "Success", value }));
        });
    });
    await new Promise((done) => server.listen(0, "127.0.0.1", done));
    const site = `http://127.0.0.1:${server.address().port}`;
    const cwd = mkdtempSync(join(home, "space-"));
    const env = { ONCYBER_SESSION_TOKEN: "token-1" };
    try {
        const listed = await run(["world", "spaces", "--site", site], {
            cwd,
            env,
        });
        assert.equal(listed.code, 0);
        assert.match(listed.text, /Hall\s+\/hall\s+AbCdEfGhIjKlMnOpQrSt/);
        assert.match(listed.text, /world --site \S+ pull <link or id>/);

        const pulled = await run(
            ["world", "pull", `${site}/hall`, "--site", site],
            { cwd, env }
        );
        assert.equal(pulled.code, 0, pulled.error);
        assert.equal(
            JSON.parse(
                readFileSync(
                    join(cwd, "AbCdEfGhIjKlMnOpQrSt.world.json"),
                    "utf8"
                )
            ).info.headline,
            "Hall"
        );
        assert.deepEqual(asked.at(-1), ["/api/_v2/exhibit", "get", "token-1"]);

        const slip = await run(["world", "pul", "hall", "--site", site], {
            cwd,
            env,
        });
        assert.equal(slip.code, 2);
        assert.match(slip.text, /Did you mean `world pull`\?/);

        const nobody = await run(["world", "pull", "nowhere", "--site", site], {
            cwd,
            env,
        });
        assert.match(
            nobody.error,
            /none of this account's spaces is at \/nowhere/
        );
    } finally {
        server.close();
    }
});

test("login --code, run again: finishes once the person approved, with no code carried back", async () => {
    const { createServer } = await import("node:http");
    let approved = false;
    const server = createServer((req, res) => {
        let body = "";
        req.on("data", (chunk) => (body += chunk));
        req.on("end", () => {
            const { method } = JSON.parse(body);
            res.setHeader("Content-Type", "application/json");
            res.end(
                JSON.stringify({
                    type: "Success",
                    value:
                        method === "claim" && approved
                            ? { pending: false, token: "t-1", userId: "acc-9" }
                            : { pending: true },
                })
            );
        });
    });
    await new Promise((done) => server.listen(0, "127.0.0.1", done));
    const site = `http://127.0.0.1:${server.address().port}`;
    try {
        rmSync(join(home, ".oncyber"), { recursive: true, force: true });
        const first = await run(["login", "--code", "--site", site]);
        assert.equal(first.code, 0);
        assert.match(first.text, /cli-auth\?challenge=/);
        approved = true;
        const second = await run(["login", "--code", "--site", site]);
        assert.equal(second.code, 0, second.error);
        assert.match(second.text, /Signed in to .* as acc-9/);
        assert.ok(savedSites().includes(site));
    } finally {
        server.close();
    }
});

/** A site that signs in by link: `claim` answers once `state.approved`. */
async function linkSite(state) {
    const { createServer } = await import("node:http");
    const server = createServer((req, res) => {
        let body = "";
        req.on("data", (chunk) => (body += chunk));
        req.on("end", () => {
            const { method } = JSON.parse(body);
            state.calls.push(method);
            res.setHeader("Content-Type", "application/json");
            if (state.older && method === "claim")
                return res.end(
                    JSON.stringify({ type: "Error", error: "invalid method" })
                );
            res.end(
                JSON.stringify({
                    type: "Success",
                    value:
                        method === "exchange"
                            ? { token: "t-old", userId: "acc-old" }
                            : method === "claim" && state.approved
                            ? { pending: false, token: "t-2", userId: "acc-7" }
                            : { pending: true },
                })
            );
        });
    });
    await new Promise((done) => server.listen(0, "127.0.0.1", done));
    return { server, site: `http://127.0.0.1:${server.address().port}` };
}

// A browser can be opened: a display on Linux, any Mac.
const withBrowser = { DISPLAY: ":0" };

test("plain login opens the one link, good on any device, and finishes when it is approved", async () => {
    const state = { approved: false, calls: [] };
    const { server, site } = await linkSite(state);
    const opened = [];
    try {
        rmSync(join(home, ".oncyber"), { recursive: true, force: true });
        // The person clicks Authorize in the browser that opened.
        const done = await run(["login", "--site", site], {
            env: withBrowser,
            open: (url) => {
                opened.push(url);
                state.approved = true;
            },
        });
        assert.equal(done.code, 0, done.error);
        assert.equal(opened.length, 1);
        // The link names a challenge, not a port on this machine.
        assert.match(opened[0], /\/cli-auth\?challenge=[\w-]+$/);
        assert.match(done.text, /works on any device \(a phone too\)/);
        assert.match(done.text, /Waiting for the approval, 100 s at most/);
        assert.match(done.text, /Signed in to .* as acc-7/);
        assert.ok(savedSites().includes(site));
        // Run again on a machine that is signed in: no link, no browser,
        // nothing for the person to approve.
        const again = await run(["login", "--site", site], {
            env: withBrowser,
            open: (url) => opened.push(url),
        });
        assert.equal(again.code, 0, again.error);
        assert.match(again.text, /Already signed in to .* as acc-7/);
        assert.match(again.text, /npx oncyber logout --site /);
        assert.equal(opened.length, 1);
        assert.equal(state.calls.at(-1), "mine");
    } finally {
        server.close();
    }
});

test("plain login: a wait that runs out loses nothing, and the next run picks the same link up", async () => {
    const state = { approved: false, calls: [] };
    const { server, site } = await linkSite(state);
    const opened = [];
    const open = (url) => opened.push(url);
    try {
        rmSync(join(home, ".oncyber"), { recursive: true, force: true });
        const first = await run(["login", "--wait", "0", "--site", site], {
            env: withBrowser,
            open,
        });
        assert.equal(first.code, 3);
        assert.match(first.text, /Not approved yet/);
        assert.ok(first.text.includes(opened[0]));
        assert.match(
            first.text,
            new RegExp(`run \`npx oncyber login --site ${site}\` again`)
        );
        // Approved an hour later, on a phone.
        state.approved = true;
        const second = await run(["login", "--site", site], {
            env: withBrowser,
            open,
        });
        assert.equal(second.code, 0, second.error);
        assert.match(second.text, /Signed in to .* as acc-7/);
        // The browser opened once: the second run only waited.
        assert.equal(opened.length, 1);
    } finally {
        server.close();
    }
});

test("plain login on a site from before sign-in by link: the browser comes back to this terminal", async () => {
    const state = { older: true, calls: [] };
    const { server, site } = await linkSite(state);
    try {
        rmSync(join(home, ".oncyber"), { recursive: true, force: true });
        const done = await run(["login", "--site", site], {
            env: withBrowser,
            // The older page sends the browser back with a code.
            open: (url) => {
                const page = new URL(url);
                const back = new URL(page.searchParams.get("callback"));
                back.searchParams.set("code", "c-1");
                back.searchParams.set("state", page.searchParams.get("state"));
                fetch(back, { redirect: "manual" }).catch(() => {});
            },
        });
        assert.equal(done.code, 0, done.error);
        assert.match(done.text, /Signed in to .* as acc-old/);
        assert.deepEqual(state.calls, ["claim", "exchange"]);
    } finally {
        server.close();
    }
});

test("login --wait is how long one run waits, within an hour", async () => {
    const { approvalWaitMs } = await import("../lib/auth.mjs");
    assert.equal(approvalWaitMs(undefined), 100_000);
    assert.equal(
        approvalWaitMs(undefined, { browser: true, tty: true }),
        300_000
    );
    assert.equal(approvalWaitMs(undefined, { browser: true }), 100_000);
    assert.equal(approvalWaitMs("600"), 600_000);
    assert.equal(approvalWaitMs("0"), 0);
    assert.equal(approvalWaitMs("99999"), 3_600_000);
    assert.equal(approvalWaitMs("soon"), 100_000);
});

test("plain login signs in by link where no browser can be opened", async () => {
    const game = gameFolder("https://example.test");
    const started = await run(["login"], { cwd: game, env: { CI: "1" } });
    assert.equal(started.code, 0);
    assert.match(started.text, /https:\/\/example\.test\/cli-auth\?challenge=/);
});
