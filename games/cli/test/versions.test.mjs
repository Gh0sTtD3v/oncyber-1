import test from "node:test";
import assert from "node:assert/strict";
import {
    mkdtempSync,
    readFileSync,
    mkdirSync,
    writeFileSync,
    rmSync,
    symlinkSync,
    cpSync,
    existsSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { parseArgs } from "../lib/args.mjs";
import { readProject } from "../lib/project.mjs";
import { describeRelease, publishGame } from "../lib/publish.mjs";
import {
    collectSource,
    packSource,
    unpackSource,
    writeSource,
    hash,
    download,
} from "../lib/gameSource.mjs";
import { combine, startPush, versionCommand } from "../lib/versions.mjs";
import { sdk } from "../lib/paths.mjs";

function sample(t) {
    const dir = mkdtempSync(join(tmpdir(), "game-versions-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const id = "lantern-tag";
    mkdirSync(join(dir, "src"));
    mkdirSync(join(dir, ".oncyber"));
    cpSync(sdk("games/lantern-tag/game.json"), join(dir, "game.json"));
    writeFileSync(
        join(dir, "package.json"),
        JSON.stringify({ oncyber: { id } })
    );
    writeFileSync(join(dir, "src/game.ts"), "let flower = 1;");
    writeFileSync(join(dir, ".env"), "excluded");
    writeFileSync(
        join(dir, ".oncyber/published.json"),
        JSON.stringify({ site: "https://site.test", release: "1".repeat(16) })
    );
    return readProject(dir);
}
test("source round trip, scoped selection, chunk reuse and non-destructive pull", (t) => {
    const p = sample(t);
    writeFileSync(join(p.dir, "src/art.webp"), Buffer.alloc(780000, 77));
    const source = collectSource(p);
    const chunks = packSource(source);
    const restored = unpackSource(chunks, p.id);
    assert.deepEqual(restored.files, source.files);
    assert.ok(
        !restored.files.has(".env") &&
            !restored.files.has(".oncyber/published.json")
    );
    const into = join(p.dir, "pulled");
    writeSource(into, restored);
    assert.deepEqual(
        readFileSync(join(into, "src/art.webp")),
        source.files.get("src/art.webp")
    );
    assert.throws(() => writeSource(into, restored), /EEXIST/);
    writeFileSync(join(p.dir, "src/game.ts"), "let flower = 3;");
    const newer = packSource(collectSource(p)).map(hash);
    assert.ok(newer.filter((h) => chunks.map(hash).includes(h)).length >= 3);
    symlinkSync(join(p.dir, ".env"), join(p.dir, "src/link.ts"));
    assert.throws(() => collectSource(p), /links/);
});
test("unsafe manifests, credentials and corrupted parts fail closed", async (t) => {
    const p = sample(t);
    const chunks = packSource(collectSource(p));
    const header = JSON.parse(chunks[0]);
    for (const name of [
        "../escape",
        "a/b/../../x",
        ".git/config",
        "a/.env",
        "a\\b",
        "/abs",
        "a/.oncyber/branch.json",
    ]) {
        header.entries[0][0] = name;
        assert.throws(
            () =>
                unpackSource(
                    [Buffer.from(JSON.stringify(header)), ...chunks.slice(1)],
                    p.id
                ),
            /Unsafe/
        );
    }
    await assert.rejects(
        download(
            { rpc: async () => ({ count: 1, bytes: "AQ==", hash: "bad" }) },
            p.id,
            2
        ),
        /Damaged/
    );
    writeFileSync(join(p.dir, "src/secret.json"), "excluded");
    assert.throws(() => collectSource(p), /sensitive/);
    rmSync(join(p.dir, "src/secret.json"));
    writeFileSync(
        join(p.dir, "src/game.ts"),
        'const apiKey="abcdefghijklmnop"'
    );
    assert.throws(() => collectSource(p), /credential/);
});
test("real checked release uses stage, sends only missing source, supports pull and rejects stale work", async (t) => {
    const p = sample(t);
    const site = { baseUrl: "https://site.test" };
    const book = {
        id: p.id,
        heads: { main: 1 },
        live: 1,
        generation: 0,
        rows: [{ number: 1, release: "1".repeat(16) }],
    };
    const rpc = [],
        stored = [];
    let requested;
    site.rpc = async (service, method, body) => {
        assert.equal(service, "gamePublish");
        rpc.push(method);
        switch (method) {
            case "versions":
                return book;
            case "stage":
                requested = body;
                return {
                    uploadId: "test",
                    stored: true,
                    release: body.check.release,
                    missing: [1],
                };
            case "sourceWrite":
                stored[body.index] = Buffer.from(body.bytes, "base64");
                return { stored: true };
            case "finish":
                book.rows.unshift({
                    number: 2,
                    release: requested.check.release,
                });
                book.heads.flowers = 2;
                return {
                    version: 2,
                    release: requested.check.release,
                    url: "/games/lantern-tag?version=2",
                };
            case "sourceRead":
                return {
                    count: stored.length,
                    hash: requested.version.parts[body.index],
                    bytes: stored[body.index].toString("base64"),
                };
            default:
                throw Error("unexpected live write " + method);
        }
    };
    await versionCommand(parseArgs(["branch", "flowers"]), p.dir, site);
    const { flags } = parseArgs(["push", "-m", "Make flowers taller"]);
    const preview = await startPush(p, site, flags);
    stored[0] = preview.chunks[0];
    cpSync(new URL("./fixtures/release/", import.meta.url), p.out, {
        recursive: true,
    });
    const info = await describeRelease(p);
    const path = join(p.reports, "check.json");
    const oldReport = {
        renderer: "webgpu",
        gameplay: "passed",
        gamepad: "passed",
        devices: {
            profiles: { gamepad: { claimed: true, status: "passed" } },
        },
        hosted: { release: info.release },
        status: "passed",
        checkedAt: new Date().toISOString(),
    };
    writeFileSync(path, JSON.stringify(oldReport));
    await assert.rejects(
        publishGame({ project: p, site, preview }),
        /UI separation/
    );
    assert.ok(!rpc.includes("stage"));
    writeFileSync(
        path,
        JSON.stringify({ ...oldReport, uiSeparation: "passed" })
    );
    preview.verify();
    const result = await publishGame({ project: p, site, preview });
    preview.finish(result);
    assert.equal(requested.check.uiSeparation, "passed");
    assert.equal(requested.version.expected, null);
    assert.equal(requested.version.message, "Make flowers taller");
    assert.equal(result.link, "https://site.test/games/lantern-tag?version=2");
    assert.equal(book.live, 1);
    assert.ok(!rpc.includes("begin"));
    assert.equal(rpc.filter((m) => m === "sourceWrite").length, 1);
    await versionCommand(
        parseArgs(["pull", p.id, "--branch", "flowers", "--into", "clone"]),
        p.dir,
        site
    );
    assert.ok(existsSync(join(p.dir, "clone/src/game.ts")));
    const checkout = readProject(join(p.dir, "clone"));
    assert.equal((await startPush(checkout, site, flags)).version.expected, 2);
    book.heads.flowers = 3;
    await assert.rejects(startPush(p, site, flags), /changed/);
    writeFileSync(join(p.dir, "src/game.ts"), "changed");
    assert.throws(() => preview.verify(), /changed/);
});
test("local three-way merge keeps both branches and refuses concurrent edits to the same line", () => {
    const files = (text) => ({
        sub: "",
        files: new Map([["file", Buffer.from(text)]]),
    });
    const base = "one\ntwo\nthree\nfour\nfive\n";
    const ours = files(base.replace("one", "first"));
    const incoming = files(base.replace("five", "last"));
    incoming.files.set("new", Buffer.from("added"));
    const out = combine(ours, files(base), incoming);
    assert.equal(
        out.files.get("file").toString(),
        "first\ntwo\nthree\nfour\nlast\n"
    );
    assert.equal(out.files.get("new").toString(), "added");
    assert.throws(
        () => combine(ours, files(base), files(base.replace("one", "another"))),
        /conflicts/
    );
});

async function twoAgents(t) {
    const p = sample(t);
    const source = collectSource(p);
    const book = {
        id: p.id,
        heads: { main: 2 },
        live: 2,
        generation: 2,
        rows: [
            {
                number: 2,
                release: "2".repeat(16),
                branch: "main",
                source: true,
                ancestors: [1],
            },
        ],
    };
    const chunks = { 2: packSource(source) };
    const site = {
        baseUrl: "https://site.test",
        rpc: async (service, method, body) => {
            assert.equal(service, "gamePublish");
            if (method === "versions") return book;
            assert.equal(method, "sourceRead");
            const parts = chunks[body.revision],
                part = parts[body.index];
            return {
                hash: hash(part),
                count: parts.length,
                bytes: part.toString("base64"),
            };
        },
    };
    const run = (dir, ...args) => versionCommand(parseArgs(args), dir, site);
    await run(p.dir, "pull", p.id, "--into", "flowers");
    const dir = join(p.dir, "flowers");
    writeFileSync(join(dir, "src/game.ts"), "let flower = 2;");
    function advance(conflict = false) {
        writeFileSync(join(p.dir, "src/orchestra.ts"), "let instruments = 14;");
        if (conflict)
            writeFileSync(join(p.dir, "src/game.ts"), "let flower = 3;");
        chunks[3] = packSource(collectSource(p));
        book.heads.main = 3;
        book.rows.unshift({
            number: 3,
            release: "3".repeat(16),
            parent: 2,
            ancestors: [2, 1],
            branch: "main",
            source: true,
        });
    }
    return { p, dir, run, site, advance, book };
}
test("sync replays local changes on a newer head and never writes either checkout", async (t) => {
    const { p, dir, run, site, advance } = await twoAgents(t);
    advance();
    const flags = { message: "Flowers" };
    await assert.rejects(
        startPush(readProject(dir), site, flags),
        /oncyber sync/
    );
    await run(dir, "sync", "--into", "review");
    const merged = readProject(join(dir, "review"));
    assert.equal(
        readFileSync(join(merged.dir, "src/orchestra.ts"), "utf8"),
        "let instruments = 14;"
    );
    assert.equal(
        readFileSync(join(merged.dir, "src/game.ts"), "utf8"),
        "let flower = 2;"
    );
    assert.equal(
        readFileSync(join(p.dir, "src/game.ts"), "utf8"),
        "let flower = 1;"
    );
    assert.equal(existsSync(join(dir, "src/orchestra.ts")), false);
    const next = await startPush(merged, site, flags);
    assert.equal(next.version.parent, 3);
    assert.equal(next.version.expected, 3);
    rmSync(join(merged.dir, "src/orchestra.ts"));
    await assert.rejects(
        startPush(merged, site, flags),
        /Missing tracked files: src\/orchestra.ts/
    );
    await startPush(merged, site, { ...flags, "allow-delete": true });
});
test("sync rejects same-line conflicts without creating a partial result", async (t) => {
    const { dir, run, advance } = await twoAgents(t);
    advance(true);
    await assert.rejects(
        run(dir, "sync", "--into", "review"),
        /conflicts.*src\/game.ts/
    );
    assert.equal(existsSync(join(dir, "review")), false);
    assert.equal(
        readFileSync(join(dir, "src/game.ts"), "utf8"),
        "let flower = 2;"
    );
});
test("merge live retains the other agent's contribution on a separate branch", async (t) => {
    const { dir, run, site, advance, book } = await twoAgents(t);
    await run(dir, "branch", "flowers");
    advance();
    book.live = 3;
    await run(dir, "merge", "live", "--into", "review");
    const merged = readProject(join(dir, "review"));
    const preview = await startPush(merged, site, {
        message: "Keep the orchestra",
    });
    assert.equal(preview.version.parent, 2);
    assert.equal(preview.version.expected, null);
    assert.equal(preview.version.merge, 3);
    assert.equal(
        readFileSync(join(merged.dir, "src/orchestra.ts"), "utf8"),
        "let instruments = 14;"
    );
    assert.equal(
        readFileSync(join(merged.dir, "src/game.ts"), "utf8"),
        "let flower = 2;"
    );
});
test("edit versus delete and two different binary edits both require review", () => {
    const files = (bytes) => ({
        sub: "",
        files: new Map(bytes ? [["asset", Buffer.from(bytes)]] : []),
    });
    const a = files([0, 1]),
        b = files([0, 2]),
        c = files([0, 3]);
    assert.throws(() => combine(a, b, files()), /conflicts.*asset/);
    assert.throws(() => combine(a, b, c), /conflicts.*asset/);
});
test("first migration requires the matching live receipt or an explicit matching hash", async (t) => {
    const project = sample(t);
    rmSync(join(project.dir, ".oncyber/published.json"));
    const book = {
        id: project.id,
        active: false,
        heads: { main: 1 },
        live: 1,
        rows: [{ number: 1, release: "1".repeat(16) }],
    };
    const site = { baseUrl: "https://site.test", rpc: async () => book };
    const flags = parseArgs([
        "push",
        "--base",
        "1".repeat(16),
        "-m",
        "Shared SDK",
    ]).flags;
    await assert.rejects(
        startPush(project, site, { ...flags, base: undefined }),
        /original published/
    );
    await assert.rejects(
        startPush(project, site, { ...flags, base: "2".repeat(16) }),
        /unversioned/
    );
    assert.equal((await startPush(project, site, flags)).version.parent, 1);
    book.active = true;
    await assert.rejects(startPush(project, site, flags), /unversioned/);
});
test("a one-line edit reuses unchanged art during sync and verifies reused bytes", async (t) => {
    const project = sample(t);
    writeFileSync(join(project.dir, "src/art.bin"), Buffer.alloc(700000, 123));
    const source = collectSource(project);
    const cache = new Map(
        packSource(source).map((chunk) => [hash(chunk), chunk])
    );
    writeFileSync(join(project.dir, "src/game.ts"), "let flower = 4;");
    const chunks = packSource(collectSource(project));
    const reads = [];
    const site = {
        rpc: async (_service, _method, { index }) => {
            reads.push(index);
            return {
                count: chunks.length,
                parts: index === 0 ? chunks.map(hash) : undefined,
                hash: hash(chunks[index]),
                bytes: chunks[index].toString("base64"),
            };
        },
    };
    const merged = await download(site, project.id, 3, cache);
    assert.deepEqual(merged.files, collectSource(project).files);
    assert.equal(reads.length, 2);
    assert.ok(chunks.length > reads.length);
    cache.set(hash(chunks[1]), Buffer.from("invalid"));
    await assert.rejects(download(site, project.id, 3, cache), /Damaged local/);
});
