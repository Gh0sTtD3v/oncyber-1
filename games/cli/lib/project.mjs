// The game in the current folder.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";

/** The id a game is published under (docs/games/publishing.md). */
export const PUBLISH_ID = /^[a-z0-9][a-z0-9-]{2,40}$/;

/** Why `id` cannot be published under, or null. */
export function idProblem(id) {
    if (typeof id !== "string" || !PUBLISH_ID.test(id))
        return "an id is 3 to 41 lowercase letters, digits or dashes, starting with a letter or digit";
    if (id.includes("--") || id.endsWith("-"))
        return "an id has single dashes and none at the end";
    // Those spell the rooms of a party.
    if (id.includes("-party-") || id.endsWith("-party"))
        return 'an id cannot contain "-party-" or end in "-party"';
    return null;
}

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

/** The folders right under `dir` that hold a game (a game.json), at most 3. */
function gamesBelow(dir) {
    try {
        return readdirSync(dir, { withFileTypes: true })
            .filter(
                (entry) =>
                    entry.isDirectory() &&
                    !entry.name.startsWith(".") &&
                    entry.name !== "node_modules" &&
                    existsSync(join(dir, entry.name, "game.json"))
            )
            .map((entry) => entry.name)
            .slice(0, 3);
    } catch {
        return [];
    }
}

/**
 * The nearest folder above `dir` that holds a game (a game.json beside a
 * package.json), within a few levels: where a shell that went into `src/`
 * should go back to.
 */
function gameAbove(dir) {
    let at = dir;
    for (let level = 0; level < 5; level++) {
        const up = dirname(at);
        if (up === at) return null;
        at = up;
        if (
            existsSync(join(at, "game.json")) &&
            existsSync(join(at, "package.json"))
        )
            return at;
    }
    return null;
}

/**
 * @param {string} [dir] the game's folder, default the current one
 * @returns {{ dir: string, id: string, out: string, reports: string, manifest: object }}
 */
export function readProject(dir = process.cwd()) {
    dir = resolve(dir);
    const manifestPath = join(dir, "game.json");
    if (!existsSync(manifestPath)) {
        // A shell that starts each command where it began is one folder
        // up from the game it just made: name the folder to go to.
        const games = gamesBelow(dir);
        const above = games.length ? null : gameAbove(dir);
        const up = above && relative(dir, above).split("\\").join("/");
        throw new Error(
            games.length
                ? `no game.json here. The game is one folder down: run this in ${games
                      .map((name) => `./${name}`)
                      .join(" or ")} (\`cd ${games[0]}\` first)`
                : above
                ? `no game.json here. This is inside a game, whose folder is ${up}: run this there, with paths from there (\`cd ${up}\` first)`
                : "no game.json here. Run this in a game's folder, or make one with `npx oncyber new <id>`"
        );
    }
    let manifest;
    try {
        manifest = readJson(manifestPath);
    } catch (error) {
        throw new Error(`game.json is not JSON: ${error.message}`);
    }
    const pkgPath = join(dir, "package.json");
    const pkg = existsSync(pkgPath) ? readJson(pkgPath) : {};
    const id = pkg.oncyber?.id ?? basename(dir);
    const problem = idProblem(id);
    if (problem)
        throw new Error(
            `"${id}" is not a game id: ${problem}. Set "oncyber": { "id": "<id>" } in package.json`
        );
    return {
        dir,
        id,
        out: join(dir, "dist"),
        reports: join(dir, ".oncyber"),
        manifest,
        scripts: pkg.scripts ?? {},
        // `"oncyber": { "house": true }`: the game is one of the site's
        // own, published by a site admin, and is checked against what the
        // site keeps for those (docs/games/publishing.md).
        house: pkg.oncyber?.house === true,
    };
}
