// The file list, the release id and the listing entry the command sends
// are the ones the repository's own publishing computes.
import assert from "node:assert/strict";
import {
    cpSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { describeRelease, readAdvice, readCheck } from "../lib/publish.mjs";
import { readProject } from "../lib/project.mjs";
import { standinReleaseId } from "./standin.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
// A small build with the release.json `pnpm games:publish` writes for it
// (scripts/games/games.mjs): the repository commits no game's build, so
// this stands in for one. Every file in the folder is part of it; change
// one and its release.json must be written again by that rule.
const built = join(repo, "games/cli/test/fixtures/release");
const manifest = JSON.parse(
    readFileSync(join(repo, "games/lantern-tag/game.json"), "utf8")
);
const committed = JSON.parse(readFileSync(join(built, "release.json"), "utf8"));

// Do not update v1 when adding a check. Later SDKs must still read reports
// produced by 0.3.0, including games that never opted into controllers.
const portable = JSON.parse(
    readFileSync(join(built, "../portable-v1.json"), "utf8")
);
for (const [name, sample] of Object.entries(portable)) {
    test(`portable v1 reports still publish with the current CLI (${name})`, (t) => {
        const reports = mkdtempSync(join(tmpdir(), "portable-v1-"));
        t.after(() => rmSync(reports, { recursive: true, force: true }));
        const { release } = committed;
        const { manifest, check, devices } = sample;
        for (const extra of [{}, { futureHint: "warning" }]) {
            writeFileSync(
                join(reports, "check.json"),
                JSON.stringify({
                    ...check,
                    devices,
                    hosted: { release },
                    ...extra,
                })
            );
            const actual = readCheck({ reports, manifest }, release);
            for (const [key, value] of Object.entries({ ...check, release }))
                assert.equal(actual[key], value, key);
        }
    });
}

test("a build gives the files and the release id pnpm games:publish wrote", async () => {
    const release = await describeRelease({
        id: "lantern-tag",
        out: built,
        manifest,
    });
    // Path, size and SHA-256 as the repository lists them; the MD5 beside
    // them is for a site's storage to check an upload by, and is no part
    // of the release id.
    assert.deepEqual(
        release.files.map(({ md5, ...file }) => file),
        committed.files
    );
    for (const file of release.files) assert.match(file.md5, /^[0-9a-f]{32}$/);
    assert.equal(release.release, committed.release);
    // The same id by the rule written out in the docs, not the shared code.
    assert.equal(standinReleaseId(release.files), committed.release);
    assert.equal(
        release.bytes,
        committed.files.reduce((sum, file) => sum + file.bytes, 0)
    );
    // What the contract says is not hashed.
    const paths = release.files.map((file) => file.path);
    for (const report of ["check.json", "release.json", "thumbnail.jpg"])
        assert.ok(!paths.includes(report), report);
    for (const part of ["index.html", "network.json", "credits.json"])
        assert.ok(paths.includes(part), part);
    assert.equal(release.thumbnail, "thumbnail.jpg");
});

test("the listing entry is the one pnpm games:catalog generates", async () => {
    const { entry } = await describeRelease({
        id: "lantern-tag",
        out: built,
        manifest,
    });
    // The catalog lists no game today; the entry is the one its generator
    // builds from the same manifest (scripts/games/listing.mjs).
    const { catalogEntry } = await import(
        join(repo, "scripts/games/listing.mjs")
    );
    assert.deepEqual(entry, catalogEntry("lantern-tag", manifest));
    for (const field of [
        "title",
        "tagline",
        "description",
        "players",
        "partySizes",
        "devices",
        "tags",
        "crowdLabel",
    ])
        assert.ok(entry[field] !== undefined, field);
});

test("a build with no index.html, or a manifest with no listing, is refused before anything is sent", async () => {
    const dir = mkdtempSync(join(tmpdir(), "oncyber-cli-"));
    try {
        await assert.rejects(
            describeRelease({ id: "some-game", out: dir, manifest }),
            /oncyber build/
        );
        writeFileSync(join(dir, "index.html"), "<!doctype html>");
        await assert.rejects(
            describeRelease({
                id: "some-game",
                out: dir,
                manifest: { name: "x" },
            }),
            /game\.json: .*listing/
        );
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("the check's word is taken only for the build it checked", async () => {
    const dir = mkdtempSync(join(tmpdir(), "oncyber-cli-"));
    try {
        assert.throws(
            () => readCheck({ reports: dir }, "0".repeat(16)),
            /oncyber check/
        );
        const write = (report) =>
            writeFileSync(join(dir, "check.json"), JSON.stringify(report));
        write({ status: "failed", hosted: { release: committed.release } });
        assert.throws(
            () => readCheck({ reports: dir }, committed.release),
            /failed/
        );
        write({
            status: "passed",
            checkedAt: "2026-11-17T00:00:00.000Z",
            hosted: { release: "f".repeat(16) },
        });
        assert.throws(
            () => readCheck({ reports: dir }, committed.release),
            /changed after/
        );
        const report = {
            status: "passed",
            checkedAt: "2026-11-17T00:00:00.000Z",
            hosted: { release: committed.release },
            run: { backend: "webgpu" },
        };
        for (const renderer of [undefined, "webgl", "mixed", null]) {
            write({ ...report, renderer });
            assert.throws(
                () => readCheck({ reports: dir }, committed.release),
                /WebGPU/
            );
        }
        write({ ...report, renderer: "webgpu" });
        assert.throws(
            () => readCheck({ reports: dir }, committed.release),
            /browser-free gameplay/
        );
        const checked = {
            ...report,
            renderer: "webgpu",
            gameplay: "passed",
            gamepad: "unclaimed",
            ui: { screens: [], starter: null },
        };
        for (const uiSeparation of [undefined, null, "failed", "skipped"]) {
            write({ ...checked, uiSeparation });
            assert.throws(
                () => readCheck({ reports: dir }, committed.release),
                /UI separation/
            );
        }
        write({ ...checked, uiSeparation: "passed" });
        assert.throws(
            () =>
                readCheck(
                    { reports: dir, manifest: { devices: ["gamepad"] } },
                    committed.release
                ),
            /gamepad/
        );
        assert.deepEqual(readCheck({ reports: dir }, committed.release), {
            status: "passed",
            renderer: "webgpu",
            gameplay: "passed",
            uiSeparation: "passed",
            gamepad: "unclaimed",
            checkedAt: "2026-11-17T00:00:00.000Z",
            release: committed.release,
        });
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("the game is the current folder; its id is package.json's, else the folder's name", () => {
    const dir = mkdtempSync(join(tmpdir(), "oncyber-cli-"));
    try {
        assert.throws(() => readProject(dir), /no game\.json here/);
        const game = join(dir, "sky-run");
        cpSync(
            join(repo, "games/lantern-tag/game.json"),
            join(game, "game.json")
        );
        const project = readProject(game);
        assert.equal(project.id, "sky-run");
        assert.equal(project.out, join(game, "dist"));
        assert.equal(project.reports, join(game, ".oncyber"));
        writeFileSync(
            join(game, "package.json"),
            JSON.stringify({ oncyber: { id: "other-id" } })
        );
        assert.equal(readProject(game).id, "other-id");
        writeFileSync(
            join(game, "package.json"),
            JSON.stringify({ oncyber: { id: "No" } })
        );
        assert.throws(() => readProject(game), /not a game id/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("what the check advised is read back for the publish to repeat", () => {
    const dir = mkdtempSync(join(tmpdir(), "oncyber-cli-"));
    try {
        // Never checked, or a report from before there was advice: nothing.
        assert.deepEqual(readAdvice({ reports: dir }), []);
        writeFileSync(join(dir, "check.json"), JSON.stringify({}));
        assert.deepEqual(readAdvice({ reports: dir }), []);
        const warnings = [
            {
                code: "SCENE_TRIANGLES_PHONE",
                message: "a frame draws 240,000 triangles.",
            },
        ];
        writeFileSync(
            join(dir, "check.json"),
            JSON.stringify({ status: "passed", warnings: [...warnings, null] })
        );
        assert.deepEqual(readAdvice({ reports: dir }), warnings);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
