import assert from "node:assert/strict";
import {
    copyFileSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { test } from "node:test";
import { PNG } from "pngjs";
import { build } from "vite";
import { collectSource, hash, unpackSource } from "../lib/gameSource.mjs";
import { PACKAGE, sdk } from "../lib/paths.mjs";
import { readProject } from "../lib/project.mjs";
import {
    describeRelease,
    passedCheckStands,
    publishGame,
} from "../lib/publish.mjs";
import { startPush } from "../lib/versions.mjs";
import { oncyberGame } from "../vite.mjs";

function field(gray) {
    const image = new PNG({ width: 32, height: 32 });
    image.data.fill(gray);
    for (let i = 3; i < image.data.length; i += 4) image.data[i] = 255;
    return PNG.sync.write(image);
}

test("a guarded preview publishes both texture variants but snapshots only original inputs", async (t) => {
    const dir = mkdtempSync(join(PACKAGE, ".texture-release-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const id = "lantern-tag";
    copyFileSync(sdk("games/lantern-tag/game.json"), join(dir, "game.json"));
    writeFileSync(
        join(dir, "package.json"),
        JSON.stringify({ oncyber: { id } })
    );
    writeFileSync(
        join(dir, "index.html"),
        '<script type="module" src="./src/main.js"></script>'
    );
    mkdirSync(join(dir, "src"));
    writeFileSync(
        join(dir, "src/main.js"),
        'import tex from "./field.png?texture=color"; console.log(tex);'
    );
    const original = field(128);
    const input = join(dir, "src/field.png");
    writeFileSync(input, original);
    const project = readProject(dir);
    const source = collectSource(project);
    const compile = () =>
        build({
            ...oncyberGame(),
            root: dir,
            configFile: false,
            envFile: false,
            logLevel: "silent",
        });

    // Match the CLI's push order. The site is entirely in memory.
    const base = "1".repeat(16);
    const calls = [],
        chunks = [],
        uploaded = new Map();
    let staged;
    const site = {
        baseUrl: "https://offline.invalid",
        async rpc(service, method, body) {
            assert.equal(service, "gamePublish");
            calls.push(method);
            switch (method) {
                case "versions":
                    return {
                        id,
                        live: 1,
                        heads: { main: 1 },
                        rows: [{ number: 1, release: base }],
                    };
                case "stage":
                    staged = body;
                    return {
                        uploadId: "fixture",
                        release: body.check.release,
                        missing: body.version.parts.map((_, i) => i),
                        upload: { mode: "site", url: "/files/" },
                    };
                case "sourceWrite":
                    chunks[body.index] = Buffer.from(body.bytes, "base64");
                    return { stored: true };
                case "finish":
                    assert.equal(uploaded.size, staged.files.length);
                    return { version: 2, release: staged.check.release };
                default:
                    assert.fail("Unexpected method " + method);
            }
        },
        async put(url, bytes) {
            uploaded.set(new URL(url).pathname.slice("/files/".length), bytes);
        },
    };
    const preview = await startPush(project, site, {
        base,
        message: "Field texture",
    });
    await compile();
    preview.verify();
    assert.deepEqual(collectSource(project), source);
    assert.ok(readdirSync(join(project.reports, "ktx2")).length);
    const info = await describeRelease(project);
    assert.ok(!info.files.some((f) => f.path.includes(".oncyber")));
    // Even a matching checked release must reconsider variants at publish.
    writeFileSync(join(project.out, "thumbnail.jpg"), "mock listing thumbnail");
    const paths = info.files.map(({ path }) => path);
    const png = paths.find((path) => /^assets\/.+\.png$/.test(path));
    const ktx = paths.find((path) => /^assets\/.+\.ktx2$/.test(path));
    assert.ok(png && ktx, "both build assets must be listed");
    const js = paths
        .filter((path) => path.endsWith(".js"))
        .map((path) => readFileSync(join(project.out, path), "utf8"))
        .join("");
    assert.ok(js.includes(basename(png)) && js.includes(basename(ktx)));
    const generated = join(project.out, ktx);
    const bytes = readFileSync(generated);
    assert.equal(
        bytes.subarray(0, 12).toString("hex"),
        "ab4b5458203230bb0d0a1a0a"
    );
    assert.equal(bytes.readUInt32LE(20), 32, "source width");
    assert.equal(bytes.readUInt32LE(24), 32, "source height");
    assert.equal(bytes.readUInt32LE(40), 6, "full mip chain to 1×1");
    assert.equal(bytes[bytes.readUInt32LE(48) + 14], 2, "sRGB transfer");

    // Stand in for the browser's check report. A one-byte change to the
    // generated asset alone must invalidate it before any staging RPC.
    writeFileSync(
        join(project.reports, "check.json"),
        JSON.stringify({
            status: "passed",
            checkedAt: new Date(Date.now() + 10000).toISOString(),
            renderer: "webgpu",
            gameplay: "passed",
            uiSeparation: "passed",
            gamepad: "passed",
            devices: {
                profiles: { gamepad: { claimed: true, status: "passed" } },
            },
            hosted: { release: info.release },
        })
    );
    assert.equal((await describeRelease(project)).release, info.release);
    assert.equal(await passedCheckStands(project), false);
    const damaged = Buffer.from(bytes);
    damaged[damaged.length - 1] ^= 1;
    writeFileSync(generated, damaged);
    assert.notEqual((await describeRelease(project)).release, info.release);
    await assert.rejects(
        publishGame({ project, site, preview }),
        /build changed/
    );
    assert.deepEqual(calls, ["versions"]);

    // The same inputs and warm cache must restore the exact checked release.
    await compile();
    preview.verify();
    assert.equal((await describeRelease(project)).release, info.release);

    // A stale snapshot is refused even when the output still matches.
    writeFileSync(input, field(255));
    assert.throws(() => preview.verify(), /Source changed/);
    writeFileSync(input, original);
    preview.verify();
    const result = await publishGame({ project, site, preview });
    preview.finish(result);
    assert.equal(staged.version.baseRelease, base);
    assert.equal(staged.check.release, info.release);
    assert.deepEqual(staged.version.parts, chunks.map(hash));
    assert.deepEqual(unpackSource(chunks, id), source);
    assert.deepEqual(uploaded.get(png), original);
    assert.deepEqual(uploaded.get(ktx), bytes);
    for (const file of info.files)
        assert.equal(hash(uploaded.get(file.path)), file.sha256);
    assert.deepEqual(collectSource(project), source);
    const state = JSON.parse(
        readFileSync(join(project.reports, "branch.json"))
    );
    assert.equal(state.parent, 2);
    assert.equal(state.baseRelease, info.release);
});
