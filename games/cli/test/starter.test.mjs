// The starter `oncyber new` writes is a complete contract game: nothing in
// it still names the template, and it passes every check that needs no
// browser as it is created.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
    existsSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    rmSync,
    statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createStarter, packageSpec, starterProblem } from "../lib/starter.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const dir = mkdtempSync(join(tmpdir(), "oncyber-starter-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const target = join(dir, "sky-run");
const made = createStarter({ target, id: "sky-run", name: "Sky Run" });
const read = (file) => readFileSync(join(target, file), "utf8");
const all = (at = target) =>
    readdirSync(at).flatMap((name) =>
        statSync(join(at, name)).isDirectory()
            ? all(join(at, name))
            : [join(at, name)]
    );

async function replayGameplay(folder) {
    const { action, default: step } = await import(
        pathToFileURL(join(folder, "test/gameplay.mjs")).href
    );
    const manifest = JSON.parse(
        readFileSync(join(folder, "game.json"), "utf8")
    );
    assert.ok(Object.hasOwn(manifest.runtime.input, action));
    const held = { [action]: 1 };
    const idle = step(undefined, { [action]: 0 }, 1 / 60);
    const first = step(undefined, held, 1 / 60);
    assert.notDeepEqual(first, idle);
    const saved = JSON.stringify(first);
    const next = step(first, held, 1 / 60);
    assert.deepEqual(step(JSON.parse(saved), held, 1 / 60), next);
    assert.notDeepEqual(next, JSON.parse(saved));
    return { idle, next };
}

function checkInterface(folder) {
    const read = (file) => readFileSync(join(folder, "src", file), "utf8");
    const game = read("game.js");
    const ui = read("ui.js");
    assert.match(game, /import \{ createUi \} from "\.\/ui\.js"/);
    assert.doesNotMatch(game, /\bdocument\.|\bquerySelector\(/);
    assert.match(ui, /from "\.\/ui\.html\?raw"/);
    assert.match(ui, /from "\.\/ui\.css\?inline"/);
    assert.doesNotMatch(ui, /from "\.\/(?:game|rules|round|match)\.js"/);
    assert.match(read("ui.html"), /data-hud="title-card"/);
}

test("the starter has every file a game is held to, and none of the template's leftovers", () => {
    for (const file of [
        "BRIEF.md",
        "README.md",
        ".gitignore",
        "game.json",
        "bot.json",
        "scenario.json",
        "index.html",
        "package.json",
        "vite.config.js",
        "src/game.js",
        "src/host.js",
        "src/world.js",
        "src/round.js",
        "src/match.js",
        "test/gameplay.mjs",
        "test/round.test.js",
        "public/licenses/three-MIT.txt",
    ])
        assert.ok(existsSync(join(target, file)), file);
    assert.deepEqual(
        made.files,
        all()
            .map((path) => path.slice(target.length + 1))
            .sort()
    );
    for (const file of ["package-lock.json", "node_modules", ".check", "dist"])
        assert.ok(!existsSync(join(target, file)), file);
    for (const path of all())
        if (/\.(m?js|json|html|css|md)$/.test(path))
            assert.doesNotMatch(
                readFileSync(path, "utf8"),
                /lantern-tag|Lantern Tag|%[A-Z]+%/,
                path
            );
});

test("the starter is named as asked, and speaks as itself", () => {
    assert.match(read("src/game.js"), /createPoseSender\(/);
    assert.match(read("README.md"), /oncyber docs multiplayer/);
    const manifest = JSON.parse(read("game.json"));
    assert.equal(manifest.name, "Sky Run");
    // The site sets a published game's rooms itself.
    assert.deepEqual(manifest.page, { crowdLabel: "in the courtyard" });
    const pkg = JSON.parse(read("package.json"));
    assert.equal(pkg.name, "sky-run");
    // Its id, and the site its commands talk to: oncyber.io.
    assert.deepEqual(pkg.oncyber, { id: "sky-run", site: "oncyber" });
    assert.equal(pkg.scripts.build, "vite build");
    assert.match(pkg.devDependencies.oncyber, /^file:/);
    assert.ok(pkg.dependencies.three);
    assert.match(read("src/host.js"), /game: "sky-run"/);
    assert.match(read("index.html"), /<title>Sky Run — Oncyber<\/title>/);
    assert.match(
        read("BRIEF.md"),
        /^# Brief: Sky Run\n\n> \*\*Starter brief\.\*\*/
    );
    assert.match(read("README.md"), /^# Sky Run\n/);
    // The title's logo is drawn from the manifest's name, a word at a
    // time: nothing in the interface spells the starter's.
    assert.match(read("src/game.js"), /name: manifest\.name,/);
    checkInterface(target);
    assert.match(read("src/ui.html"), /<h1 class="logo"><\/h1>/);
    assert.match(read("src/ui.html"), /<template id="option-template">/);
    assert.match(read("src/ui.html"), /<template id="row-template">/);
});

test("the config is a few lines, and the source says where to start", () => {
    const config = read("vite.config.js");
    assert.match(config, /from "oncyber\/vite"/);
    assert.ok(config.split("\n").length < 10);
    for (const [file, word] of [
        ["src/world.js", "the world"],
        ["src/round.js", "the rules"],
        ["src/match.js", "the party's match"],
        ["src/game.js", "the game the page runs"],
        ["src/ui.js", "the interface's parts"],
    ])
        assert.ok(read(file).startsWith(`// STARTER: ${word}`), file);
    // A stylesheet's note is a comment in its own language, closed before
    // the first rule, and it says what the check will.
    const look = read("src/ui.css");
    assert.ok(look.startsWith("/* STARTER: the interface's look."), "ui.css");
    assert.match(look.slice(0, look.indexOf("*/")), /UI_STARTER/);
    assert.doesNotMatch(look.slice(0, look.indexOf("*/")), /^\/\//m);
});

test("as created, the starter wears the starter's look, and is told so", async () => {
    const { lookOf, starterReport } = await import(
        join(repo, "scripts/games/interface-check.mjs")
    );
    const { marks, warnings } = starterReport(
        lookOf(join(repo, "games/lantern-tag")),
        lookOf(target),
        "`npx oncyber docs interface`"
    );
    // Renaming the game changed none of its look.
    assert.deepEqual(marks, ["palette", "typeface", "icon"]);
    assert.deepEqual(
        warnings.map((warning) => warning.code),
        ["UI_STARTER"]
    );
});

test("as created, the starter passes the brief, party, bot and contract checks", async () => {
    const { briefWarnings, readGameFiles, staticFindings } = await import(
        join(repo, "scripts/games/process.mjs")
    );
    const { contractFindings } = await import(
        join(repo, "scripts/games/contract-check.mjs")
    );
    const { checkListing } = await import(
        join(repo, "scripts/games/listing.mjs")
    );
    const manifest = JSON.parse(read("game.json"));
    assert.deepEqual(
        await staticFindings({ manifest, files: readGameFiles(target) }),
        []
    );
    const contract = contractFindings({
        root: repo,
        id: "sky-run",
        manifest,
        source: target,
        listed: true,
    });
    assert.deepEqual(contract.findings, []);
    assert.deepEqual(checkListing(manifest).findings, []);
    // It passes, and is told to write its own brief: the check knows the
    // starter's by the note `oncyber new` puts on top of it.
    assert.deepEqual(
        briefWarnings(read("BRIEF.md")).map((warning) => warning.code),
        ["BRIEF_STARTER"]
    );
});

test("the starter's own tests pass where it was created", () => {
    const run = spawnSync(
        process.execPath,
        ["--test", "test/round.test.js", "test/match.test.js"],
        { cwd: target, encoding: "utf8" }
    );
    assert.equal(run.status, 0, run.stdout + run.stderr);
});

test("a step into reach catches the first lantern once across a save", async () => {
    const { idle, next } = await replayGameplay(target);
    assert.equal(idle.round.scores.self, 0);
    assert.equal(next.round.scores.self, 1);
    assert.deepEqual(next.round.lit, {});
});

test("an id or a name that would not survive is refused, and nothing is overwritten", () => {
    assert.match(starterProblem({ id: "Sky", name: "x" }), /lowercase/);
    assert.match(starterProblem({ id: "ab", name: "x" }), /3 to 32/);
    assert.match(
        starterProblem({ id: "9lives", name: "x" }),
        /starting with a letter/
    );
    assert.match(
        starterProblem({ id: "sky-run", name: 'Sky "Run"' }),
        /plain text/
    );
    assert.match(starterProblem({ id: "sky-run", name: "<b>" }), /plain text/);
    assert.equal(
        starterProblem({ id: "sky-run", name: "Sky Run 2: Night" }),
        null
    );
    // The site's own rules for an id, said at creation.
    assert.match(
        starterProblem({ id: "sky--run", name: "x" }),
        /single dashes/
    );
    assert.match(
        starterProblem({ id: "sky-run-", name: "x" }),
        /single dashes/
    );
    assert.match(starterProblem({ id: "sky-party", name: "x" }), /-party/);
    assert.throws(
        () => createStarter({ target, id: "sky-run" }),
        /already exists/
    );
    assert.throws(
        () => createStarter({ target: join(dir, "Bad"), id: "Bad" }),
        /lowercase/
    );
    assert.ok(!existsSync(join(dir, "Bad")));
});

test("installed from npm, a new game names this package by its version", () => {
    // Never by a folder: npx's cache, or node_modules here, is gone on
    // another machine, in CI or after a clone.
    assert.equal(
        packageSpec("/tmp/anywhere/game", { packed: true, version: "0.2.0" }),
        "^0.2.0"
    );
});

test("from a checkout, a new game names this package by where it is", () => {
    assert.match(
        packageSpec(join(repo, "games/some-game")),
        /^file:\.\.\/cli$/
    );
    assert.match(
        packageSpec("/somewhere/far/away/from/here/game"),
        /^file:\/.*games\/cli$/
    );
});

test("--experience writes a place: format world, one shared party, no rounds", async () => {
    const place = join(dir, "sun-deck");
    const made = createStarter({
        target: place,
        id: "sun-deck",
        name: "Sun Deck",
        experience: true,
    });
    const at = (file) => join(place, file);
    for (const file of [
        "BRIEF.md",
        "README.md",
        ".gitignore",
        "game.json",
        "bot.json",
        "scenario.json",
        "index.html",
        "src/game.js",
        "src/host.js",
        "src/world.js",
        "src/motion.js",
        "src/rules.js",
        "test/gameplay.mjs",
        "public/models/sculpture.glb",
        "public/licenses/Cinzel-OFL-1.1.txt",
        "public/licenses/three-MIT.txt",
    ])
        assert.ok(existsSync(at(file)), file);
    for (const file of [
        "src/round.js",
        "src/match.js",
        "test/round.test.js",
        "test/match.test.js",
        "public/licenses/Fredoka-OFL-1.1.txt",
    ])
        assert.ok(!existsSync(at(file)), file);
    assert.deepEqual(
        made.files,
        all(place)
            .map((path) => path.slice(place.length + 1))
            .sort()
    );
    for (const path of all(place))
        if (/\.(m?js|json|html|css|md)$/.test(path))
            assert.doesNotMatch(
                readFileSync(path, "utf8"),
                /lantern-tag|Lantern Tag|Rooftop|%[A-Z]+%|round\.js|match\.js/,
                path
            );
    const manifest = JSON.parse(readFileSync(at("game.json"), "utf8"));
    checkInterface(place);
    assert.equal(manifest.name, "Sun Deck");
    assert.equal(manifest.format, "world");
    assert.deepEqual(manifest.runtime.input.camera.keyboard, ["KeyQ"]);
    assert.equal(manifest.runtime.input.camera.gamepad, "right-stick-press");
    assert.equal(manifest.locomotion, "lobby");
    assert.deepEqual(manifest.runtime.input.jump.keyboard, ["Space"]);
    assert.ok(manifest.party.shared);
    assert.ok(!("results" in manifest) && !("saved" in manifest));
    assert.ok(manifest.runtime.assets.includes("models/sculpture.glb"));
    const pkg = JSON.parse(readFileSync(at("package.json"), "utf8"));
    assert.deepEqual(pkg.oncyber, { id: "sun-deck", site: "oncyber" });
    // The CLI checks movement on the roof without a match test suite.
    assert.ok(!("test" in pkg.scripts));
    const { idle, next } = await replayGameplay(place);
    assert.ok(next.x > idle.x && next.z < idle.z);
    assert.ok(Math.abs(Math.hypot(next.x, next.z) - 1.4) < 1e-10);
    assert.match(
        readFileSync(at("src/world.js"), "utf8"),
        /^\/\/ STARTER: the place/
    );
    assert.match(readFileSync(at("README.md"), "utf8"), /--experience/);
    assert.match(
        readFileSync(at("README.md"), "utf8"),
        /oncyber docs multiplayer/
    );
    assert.match(readFileSync(at("src/game.js"), "utf8"), /createPoseSender\(/);
    assert.match(
        readFileSync(at("BRIEF.md"), "utf8"),
        /\*\*Starter brief\.\*\*/
    );
});
