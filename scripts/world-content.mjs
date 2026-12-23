/**
 * A space's content from the terminal: pull it into a file, change the
 * file, push the change. Used by `pnpm world pull|push|snapshot`
 * (./world-cli.mjs) and by `npx oncyber world` (games/cli), which carries a
 * copy of this file.
 *
 * It drives the studio's own procedures (`/api/_v2/exhibit`: get, update,
 * snapshotCreate), so the same rules apply: the space's owner and editors
 * may change artworks and kitbash; only its owner may change its info.
 *
 * The file, `<id>.world.json`:
 *   { "info": {...}, "artworks": {...}, "kitbash": { "<id>": {...} } }
 * Beside it `<file>.base.json` records what was pulled; `push` sends only
 * what differs from it. New kitbash items must match one of the shapes in
 * `frontend/utils/worldContent/componentSchemas.ts` or the push is refused.
 */
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";

/** What a push may change, per part of the file. */
export const PARTS = ["info", "artworks", "kitbash"];

/** Info the site keeps for itself (pages/api/_v2/exhibit/update.ts). */
export const INFO_KEPT = [
    "room",
    "customLink",
    "curator",
    "currentSkin",
    "lastUpdatedHeroImg",
    "cHeroImg",
    "cHeroImg360",
    "fHeroImg",
];

/** Above this many changes a push takes a snapshot first. */
export const AUTO_SNAPSHOT_THRESHOLD = 10;

export const contentFile = (id) => `${id}.world.json`;
export const contentBase = (file) => file.replace(/(\.json)?$/, ".base.json");

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The patches that turn `before` into `after`, one per changed entry of
 * each part. Info the site keeps for itself is left out and named.
 */
export function contentPatches(before = {}, after = {}) {
    const patches = [];
    const skipped = [];
    for (const part of PARTS) {
        const was = before[part] || {};
        const now = after[part] || {};
        for (const key of Object.keys(now)) {
            if (part === "info" && INFO_KEPT.includes(key)) {
                if (!same(was[key], now[key])) skipped.push(`info.${key}`);
                continue;
            }
            if (!(key in was))
                patches.push({ op: "add", path: [part, key], value: now[key] });
            else if (!same(was[key], now[key]))
                patches.push({
                    op: "replace",
                    path: [part, key],
                    value: now[key],
                });
        }
        for (const key of Object.keys(was))
            if (!(key in now)) {
                if (part === "info" && INFO_KEPT.includes(key)) continue;
                patches.push({ op: "remove", path: [part, key] });
            }
    }
    return { patches, skipped };
}

/**
 * @param {string[]} args  pull|push|snapshot <id> [file|label]
 * @param {(method: string, params: object) => Promise<any>} rpc  the site's `exhibit` service
 * @param {{ log?: Function, readFile?: Function, writeFile?: Function,
 *   exists?: Function, baseUrl?: string, again?: string }} io
 */
export async function contentCommand(args, rpc, io = {}) {
    const say = io.log || console.log;
    const read = io.readFile || ((path) => readFile(path, "utf-8"));
    const write =
        io.writeFile || ((path, text) => writeFile(path, text, "utf-8"));
    const exists = io.exists || existsSync;
    const again = io.again || "world";
    const [command, id, third] = args;
    if (!id)
        throw new Error(
            `Usage: ${again} ${
                command || "<pull|push|snapshot>"
            } <space id> [file]`
        );
    const json = (value) => JSON.stringify(value, null, 2) + "\n";

    const pull = async (file) => {
        const space = await rpc("get", { id });
        await write(file, json(space));
        await write(contentBase(file), json(space));
        return space;
    };

    if (command === "pull") {
        const file = third || contentFile(id);
        const space = await pull(file);
        say(
            `Pulled "${
                space.info?.headline || space.info?.name || id
            }" -> ${file}: ${
                Object.keys(space.artworks || {}).length
            } artworks, ${
                Object.keys(space.kitbash || {}).length
            } kitbash items.`
        );
        say(
            `Change ${file}, then \`${again} push ${id}${
                third ? ` ${third}` : ""
            }\`. Leave ${contentBase(file)} alone: push compares with it.`
        );
        return;
    }
    if (command === "push") {
        const file = third || contentFile(id);
        if (!exists(contentBase(file)))
            throw new Error(
                `No ${contentBase(file)}: \`${again} pull ${id}${
                    third ? ` ${third}` : ""
                }\` first.`
            );
        let current;
        try {
            current = JSON.parse(await read(file));
        } catch (error) {
            throw new Error(`${file} is not JSON: ${error.message}`);
        }
        const base = JSON.parse(await read(contentBase(file)));
        const { patches, skipped } = contentPatches(base, current);
        for (const name of skipped)
            say(`warning: ${name} is the site's to set; not sent.`);
        if (!patches.length) {
            say("Nothing changed since the pull.");
            return;
        }
        if (patches.length >= AUTO_SNAPSHOT_THRESHOLD) {
            const snap = await rpc("snapshotCreate", {
                id,
                label: `before a ${patches.length}-change push from the terminal`,
            });
            say(`Snapshot first: ${snap.id}`);
        }
        const answer = await rpc("update", { id, patches });
        // The site answers a refusal as a result, not an error: nothing
        // was written, and the file keeps the change to try again.
        if (answer?.success !== true)
            throw new Error(
                `${id} refused the push, nothing was written: ${
                    answer?.error === "Get out of here"
                        ? "this account is not the space's owner or one of its editors"
                        : answer?.error || "no answer"
                }. ${file} still has your change.`
            );
        say(
            `Pushed ${patches.length} change${
                patches.length === 1 ? "" : "s"
            } to ${id}.`
        );
        await pull(file);
        if (io.baseUrl) say(`See it: ${io.baseUrl}/spaces/${id}`);
        return;
    }
    if (command === "snapshot") {
        const snap = await rpc("snapshotCreate", { id, label: third });
        say(`Snapshot taken: ${snap.id}`);
        return;
    }
    throw new Error(`Unknown command: ${command}`);
}
