/**
 * Rebuilds a destination's room file for its world mod.
 *
 *   cd tasks/world-optimize && npm ci && npm run build -- kongtopia_final
 *
 * Reads the room file the destination serves (downloaded once into cache/),
 * runs the passes in lib/rebuild.ts with the world's recipe
 * (worlds/<slug>.ts), and writes
 *   frontend/public/world-mods/<slug>/room.<hash>.glb
 *   frontend/features/worldMods/worlds/<slug>/roomFile.ts   (names the file)
 *   reports/<slug>.json                                      (what changed)
 * The room's placeholders, portals, colliders and animations are compared
 * before and after; the build fails if any of them moved.
 * Pass --out <dir> to write the file somewhere else and leave the site alone.
 */
import { createHash } from "node:crypto";
import {
    existsSync,
    mkdirSync,
    readFileSync,
    readdirSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import path from "node:path";
import { rebuildRoom, type Recipe } from "./lib/rebuild.ts";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.resolve(HERE, "../..");

const args = process.argv.slice(2);
const slug = args.find((arg) => !arg.startsWith("--"));
const outAt = args.indexOf("--out");
const outOverride = outAt >= 0 ? path.resolve(args[outAt + 1]) : null;
if (!slug || !/^[a-z0-9_-]+$/.test(slug)) {
    console.error("usage: npm run build -- <slug> [--out <dir>]");
    process.exit(1);
}
const world: { source: string; recipe: Recipe } = await import(
    `./worlds/${slug}.ts`
);

// The same identity roomFileIdentity gives a room URL (roomModelSource.js).
const cid = world.source.match(/\/ipfs\/([A-Za-z0-9]{32,})/)?.[1];
const sourceIdentity = cid ? `ipfs:${cid}` : world.source;

const cacheDir = path.join(HERE, "cache");
const cached = path.join(cacheDir, `${slug}.glb`);
if (!existsSync(cached)) {
    mkdirSync(cacheDir, { recursive: true });
    console.log(`downloading ${world.source}`);
    const response = await fetch(world.source);
    if (!response.ok) throw new Error(`download failed: ${response.status}`);
    writeFileSync(cached, Buffer.from(await response.arrayBuffer()));
}

const started = Date.now();
const { bytes, report } = await rebuildRoom(
    new Uint8Array(readFileSync(cached)),
    world.recipe
);
const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 12);
const fileName = `room.${hash}.glb`;

const mb = (value: number) => `${(value / 1e6).toFixed(2)} MB`;
console.log(report.notes.map((note) => `- ${note}`).join("\n"));
console.table({ before: report.before, after: report.after });
for (const check of report.checks) {
    console.log(
        `${check.ok ? "ok  " : "FAIL"} ${check.name} (${check.detail})`
    );
}
console.log(
    `${mb(report.before.fileBytes)} -> ${mb(bytes.byteLength)} in ${(
        (Date.now() - started) /
        1000
    ).toFixed(1)} s`
);

const failed = report.checks.filter((check) => !check.ok);
const outDir =
    outOverride || path.join(ROOT, "frontend/public/world-mods", slug);
mkdirSync(outDir, { recursive: true });
if (failed.length && !args.includes("--force")) {
    console.error(`${failed.length} checks failed: nothing written`);
    process.exit(1);
}
for (const name of readdirSync(outDir)) {
    if (/^room\.[0-9a-f]+\.glb$/.test(name)) rmSync(path.join(outDir, name));
}
writeFileSync(path.join(outDir, fileName), bytes);
if (!outOverride) {
    mkdirSync(path.join(HERE, "reports"), { recursive: true });
    writeFileSync(
        path.join(HERE, "reports", `${slug}.json`),
        JSON.stringify(report, null, 4) + "\n"
    );
    const moduleDir = path.join(
        ROOT,
        "frontend/features/worldMods/worlds",
        slug
    );
    mkdirSync(moduleDir, { recursive: true });
    writeFileSync(
        path.join(moduleDir, "roomFile.ts"),
        `// Written by tasks/world-optimize/build.ts. Do not edit; run the builder.
export const ROOM_FILE = {
    url: "/world-mods/${slug}/${fileName}",
    /** Bytes over the wire. */
    bytes: ${bytes.byteLength},
    /** The file it was built from; used only while the world lists it. */
    replaces: ${JSON.stringify(sourceIdentity)},
};
`
    );
}
console.log(`wrote ${path.join(outDir, fileName)}`);
