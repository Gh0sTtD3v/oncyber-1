#!/usr/bin/env node
// Copies the lobby's animation clips into the kit, so games play the same
// motion the lobby does. Run after the lobby's files change:
//   npm run motion            write motion/*.json
//   npm run motion -- --check exit 1 when they are out of date
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const lobby = resolve(here, "../../../../frontend/public/lobby");
const out = resolve(here, "../motion");
// The emotes a game gets by default: short loops, under 300 KiB together.
// The lobby's full set is 2.3 MiB; a game that wants more can pass its own.
export const KIT_EMOTES = ["HIPHOP", "MOONWALK", "PRAYING", "SITTING"];

// Which of the lobby's files, and which clip under which name: the same
// rules the site's page hands a game its clips by.
const RULES = "../../../../frontend/features/games/motion/lobbyClips.ts";
// Keys to a hundred-thousandth: invisible, and a third of the size.
const round = (value) => Math.round(value * 1e5) / 1e5;

export async function build() {
    const { decodeCC0LocomotionPack } = await import(
        "../../../../frontend/features/lobby/cc0LocomotionPack.ts"
    );
    const { kitLocomotion, LOBBY_MOTION_FILES } = await import(RULES);
    const file = (address) => resolve(lobby, address.replace(/^\/lobby\//, ""));
    const packed = Object.assign(
        {},
        ...LOBBY_MOTION_FILES.packs.map(
            (pack) => decodeCC0LocomotionPack(readFileSync(file(pack))).clips
        )
    );
    const native = JSON.parse(
        readFileSync(file(LOBBY_MOTION_FILES.native), "utf8")
    );
    const clips = kitLocomotion(packed, native);
    for (const [name, clip] of Object.entries(clips))
        if (name !== "WAVING")
            clips[name] = {
                ...clip,
                tracks: clip.tracks.map((track) => ({
                    ...track,
                    values: track.values.map(round),
                })),
            };
    const locomotion = JSON.stringify(clips);
    const all = JSON.parse(
        readFileSync(file(LOBBY_MOTION_FILES.emotes), "utf8")
    );
    const emotes = JSON.stringify(
        Object.fromEntries(KIT_EMOTES.map((name) => [name, all[name]]))
    );
    return { "locomotion.json": locomotion, "emotes.json": emotes };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const check = process.argv.includes("--check");
    let stale = 0;
    for (const [name, text] of Object.entries(await build())) {
        const path = resolve(out, name);
        let current = "";
        try {
            current = readFileSync(path, "utf8");
        } catch {}
        if (current === text) continue;
        stale++;
        if (check)
            console.error(
                `avatar kit: motion/${name} is out of date; run npm run motion`
            );
        else writeFileSync(path, text);
    }
    process.exit(check && stale ? 1 : 0);
}
