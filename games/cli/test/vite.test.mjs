// The Vite settings a game gets from `oncyber/vite`: every SDK name a game
// imports is mapped to a file that exists.
import assert from "node:assert/strict";
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { MAPS_FOLDER, keepMaps, oncyberGame, sdkAliases } from "../vite.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

function mapped(name) {
    for (const { find, replacement } of sdkAliases())
        if (find.test(name)) return name.replace(find, replacement);
    return null;
}

test("every SDK import of the starter's source resolves", () => {
    const source = join(repo, "games/lantern-tag/src");
    const names = new Set(
        readdirSync(source).flatMap((file) =>
            [
                ...readFileSync(join(source, file), "utf8").matchAll(
                    /["'](@oncyber\/[^"']+)["']/g
                ),
            ].map((match) => match[1])
        )
    );
    assert.ok(names.size >= 15);
    for (const name of names) {
        const path = mapped(name);
        assert.ok(path && existsSync(path), `${name} -> ${path}`);
    }
});

test("the names whose file is spelled differently, and the kits", () => {
    for (const [name, file] of [
        ["@oncyber/game-runtime", "games/runtime/src/index.ts"],
        [
            "@oncyber/game-runtime/keys-browser",
            "games/runtime/src/keysBrowser.ts",
        ],
        [
            "@oncyber/game-runtime/device-controls",
            "games/runtime/src/deviceControls.ts",
        ],
        [
            "@oncyber/game-runtime/device-check",
            "games/runtime/src/deviceCheck.ts",
        ],
        ["@oncyber/game-runtime/page", "games/runtime/src/page.ts"],
        ["@oncyber/avatar-kit", "games/kits/avatar/src/index.ts"],
        ["@oncyber/avatar-kit/page", "games/kits/avatar/src/page.ts"],
        ["@oncyber/kit-locomotion", "games/kits/locomotion/src/index.ts"],
        ["@oncyber/game-ui", "games/kits/ui/src/index.ts"],
        ["@oncyber/game-ui/oncyber-ui.css", "games/kits/ui/oncyber-ui.css"],
        [
            "@oncyber/figure",
            "frontend/features/procedural-avatar/figure/index.ts",
        ],
    ])
        assert.equal(mapped(name), join(repo, file), name);
    assert.equal(mapped("three"), null);
});

test("a game's config: relative URLs, ./dist, and the game's own settings added", () => {
    const config = oncyberGame();
    assert.equal(config.base, "./");
    assert.equal(config.build.outDir, "dist");
    assert.equal(config.build.assetsInlineLimit, 0);
    assert.deepEqual(config.resolve.dedupe, ["three", "@pixiv/three-vrm"]);
    // The SDK is bundled as source, never pre-bundled as a dependency.
    assert.ok(config.optimizeDeps.exclude.includes("@oncyber/game-runtime"));
    const plugin = { name: "mine" };
    const own = oncyberGame({
        plugins: [plugin],
        resolve: { alias: { "@": "/src" }, dedupe: ["lil-gui"] },
        build: { sourcemap: true },
        server: { port: 5000 },
    });
    assert.equal(own.plugins.at(-1), plugin);
    assert.deepEqual(own.resolve.alias[0], { find: "@", replacement: "/src" });
    assert.equal(own.resolve.alias.length, sdkAliases().length + 1);
    assert.deepEqual(own.resolve.dedupe, [
        "three",
        "@pixiv/three-vrm",
        "lil-gui",
    ]);
    assert.equal(own.build.outDir, "dist");
    assert.equal(own.build.sourcemap, true);
    assert.equal(own.server.port, 5000);
    assert.ok(own.server.fs.allow.length >= 2);
});

test("a build keeps its source maps for the check, outside the build", () => {
    const config = oncyberGame();
    // The bundle does not point to its map, and the map is moved away.
    assert.equal(config.build.sourcemap, "hidden");
    assert.deepEqual(
        config.plugins.map((plugin) => plugin.name),
        ["oncyber:keep-maps"]
    );
    // The game's own plugins are added after it.
    assert.deepEqual(
        oncyberGame({ plugins: [{ name: "mine" }] }).plugins.map(
            (plugin) => plugin.name
        ),
        ["oncyber:keep-maps", "mine"]
    );

    const root = mkdtempSync(join(tmpdir(), "oncyber-maps-"));
    try {
        const dist = join(root, "dist");
        const built = () => {
            mkdirSync(join(dist, "assets"), { recursive: true });
            writeFileSync(join(dist, "index.html"), "<html>");
            writeFileSync(join(dist, "assets/index-a.js"), "code");
            writeFileSync(join(dist, "assets/index-a.js.map"), "{}");
        };
        const plugin = keepMaps();
        built();
        // A map left by the build before this one names a file that is gone.
        mkdirSync(join(root, MAPS_FOLDER, "assets"), { recursive: true });
        writeFileSync(join(root, MAPS_FOLDER, "assets/old.js.map"), "{}");
        plugin.configResolved({ root, build: { sourcemap: "hidden" } });
        plugin.writeBundle({ dir: dist });
        assert.deepEqual(readdirSync(join(dist, "assets")), ["index-a.js"]);
        assert.deepEqual(readdirSync(join(root, MAPS_FOLDER, "assets")), [
            "index-a.js.map",
        ]);
        // A game that asked for source maps its own way keeps them where
        // Vite wrote them.
        rmSync(join(root, MAPS_FOLDER), { recursive: true });
        built();
        const own = keepMaps();
        own.configResolved({ root, build: { sourcemap: true } });
        own.writeBundle({ dir: dist });
        assert.ok(existsSync(join(dist, "assets/index-a.js.map")));
        assert.equal(existsSync(join(root, MAPS_FOLDER)), false);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test("every name an SDK package exports resolves to a file", async () => {
    const { SDK_PACKAGES } = await import("../vite.mjs");
    let count = 0;
    for (const [name, folder] of SDK_PACKAGES) {
        const { exports = {} } = JSON.parse(
            readFileSync(join(repo, folder, "package.json"), "utf8")
        );
        for (const [path, target] of Object.entries(exports)) {
            if (typeof target !== "string") continue;
            // Clips with no recorded licence are left out of the package.
            if (path.startsWith("./motion/")) continue;
            const imported = name + path.slice(1);
            const file = mapped(imported);
            assert.ok(file && existsSync(file), `${imported} -> ${file}`);
            count++;
        }
    }
    assert.ok(count >= 40, `only ${count} exports`);
});

test("every SDK import the guide and the docs show resolves", () => {
    const pages = [
        join(repo, "games/llms.txt"),
        ...readdirSync(join(repo, "docs/games")).map((file) =>
            join(repo, "docs/games", file)
        ),
    ];
    const names = new Set(
        pages.flatMap((page) =>
            [
                ...readFileSync(page, "utf8").matchAll(
                    /from\s+["'](@oncyber\/[^"']+)["']|import\s+["'](@oncyber\/[^"']+)["']/g
                ),
            ]
                .map((match) => (match[1] ?? match[2]).split("?")[0])
                // Clips with no recorded licence are left out of the package.
                .filter(
                    (name) => !name.startsWith("@oncyber/avatar-kit/motion/")
                )
        )
    );
    assert.ok(names.size >= 15, `only ${names.size} imports`);
    for (const name of names) {
        const file = mapped(name);
        assert.ok(file && existsSync(file), `${name} -> ${file}`);
    }
});
