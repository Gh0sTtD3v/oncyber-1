#!/usr/bin/env node
// Asset rights for games: the `credits` stage of games:check, and the games
// section of THIRD_PARTY_NOTICES.md.
//
//   node scripts/games/credits.mjs            rewrite the notices section
//   node scripts/games/credits.mjs --check    exit 1 if it is out of date
//
// The rules live in games/runtime/src/credits.ts (pure, tested) and the
// licence allow list in games/licenses.json. This file only reads the disk.
// Docs: docs/games/credits.md.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { GENERATED_THUMBNAIL } from "./listing.mjs";
import {
    STARTER_ID,
    gameOut,
    gameSource,
    houseGame,
    shown,
    standalone,
} from "./layout.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const NOTICES = join(root, "THIRD_PARTY_NOTICES.md");
const { NETWORK_FILE } = createRequire(import.meta.url)(
    join(root, "frontend/features/games/publish/networkPolicy.js")
);

/**
 * Files the check writes beside a build, which need no credit: its reports,
 * the card picture it captures from the running game (listing.mjs) and the
 * network declaration it writes from game.json (networkCheck.mjs).
 */
const REPORTS = new Set([
    "check.json",
    "release.json",
    "credits.json",
    GENERATED_THUMBNAIL,
    NETWORK_FILE,
]);

async function rules() {
    try {
        return await import(
            pathToFileURL(join(root, "games/runtime/src/credits.ts")).href
        );
    } catch (error) {
        if (error?.code === "ERR_UNKNOWN_FILE_EXTENSION")
            throw new Error(
                "the credits check loads TypeScript source and needs Node 22.18 or newer"
            );
        throw error;
    }
}

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

function listFiles(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        return entry.isDirectory() ? listFiles(path) : [path];
    });
}

/** Text means valid UTF-8 with no NUL byte; anything else is a binary file. */
function isText(bytes) {
    if (bytes.includes(0)) return false;
    try {
        new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        return true;
    } catch {
        return false;
    }
}

function builtFiles(out) {
    if (!existsSync(out)) return [];
    return listFiles(out)
        .map((path) => relative(out, path).split(sep).join("/"))
        .filter((path) => !REPORTS.has(path))
        .sort()
        .map((path) => {
            const bytes = readFileSync(join(out, path));
            return { path, bytes: bytes.length, text: isText(bytes) };
        });
}

/** The licence each installed dependency declares, when the game's packages are installed. */
function declaredLicenses(source, dependencies) {
    const found = {};
    for (const name of Object.keys(dependencies)) {
        const path = join(source, "node_modules", name, "package.json");
        if (!existsSync(path)) continue;
        const license = readJson(path).license;
        if (typeof license === "string") found[name] = license;
    }
    return found;
}

/** The UI kit's shelf of typefaces: each face's folder and its ready credit. */
function shelf() {
    const folder = join(root, "games/kits/ui/type");
    if (!existsSync(folder)) return [];
    return readdirSync(folder, { withFileTypes: true })
        .filter(
            (entry) =>
                entry.isDirectory() &&
                existsSync(join(folder, entry.name, "credit.json"))
        )
        .map((entry) => ({
            folder: join(folder, entry.name),
            credit: readJson(join(folder, entry.name, "credit.json")),
        }));
}

const matches = (pattern, path) =>
    new RegExp(
        `^${pattern
            .split("*")
            .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
            .join("[^/]*")}$`
    ).test(path);

/**
 * For an uncredited file that is one of the shelf's fonts: what to paste
 * and what to copy, so the finding carries its own fix. "" for any other.
 */
export function shelfHint(path, faces = shelf()) {
    for (const { folder, credit } of faces)
        if (credit.files.some((pattern) => matches(pattern, path)))
            return `. This one is ${
                credit.title
            } from the UI kit's shelf: paste ${shown(
                root,
                join(folder, "credit.json")
            )} into \`credits\` and copy ${shown(
                root,
                join(folder, "OFL.txt")
            )} to public/${credit.licenseFile}`;
    return "";
}

/** Audit one game's build against its game.json. Reads only. */
export async function auditGame(id) {
    const { auditCredits } = await rules();
    const source = gameSource(root, id);
    const manifest = readJson(join(source, "game.json"));
    const packagePath = join(source, "package.json");
    const dependencies = existsSync(packagePath)
        ? readJson(packagePath).dependencies ?? {}
        : {};
    return auditCredits({
        game: id,
        name: manifest.name ?? id,
        credits: manifest.credits,
        files: builtFiles(gameOut(root, id)),
        licenses: licensesFor(source),
        dependencies,
        declaredLicenses: declaredLicenses(source, dependencies),
    });
}

/**
 * The licence list a game is held to: the allow list and, for a game in
 * this repository, the exceptions recorded here. A game of the site's own
 * that lives outside the repository (layout.mjs, `houseGame`) keeps its
 * exceptions with it, in a `licenses.json` of its own beside game.json:
 * `{ "exceptions": [{ "game", "license", "reason", "confirmedBy" }] }`. An
 * exception is a person's decision about one of Oncyber's games, so no
 * other game outside the repository has any.
 */
function licensesFor(source) {
    const licenses = readJson(join(root, "games/licenses.json"));
    const own = join(source, "licenses.json");
    if (!houseGame() || !existsSync(own)) return licenses;
    const { exceptions } = readJson(own);
    return {
        ...licenses,
        exceptions: [
            ...(licenses.exceptions ?? []),
            ...(Array.isArray(exceptions) ? exceptions : []),
        ],
    };
}

/**
 * The games the notices file lists: the ones the site serves from this
 * repository. Not the starter (layout.mjs), which has no build here; its
 * credits are in its own game.json and its licence texts in its folder.
 */
function gameIds() {
    return readdirSync(join(root, "games"), { withFileTypes: true })
        .filter(
            (entry) =>
                entry.isDirectory() &&
                entry.name !== STARTER_ID &&
                existsSync(join(root, "games", entry.name, "game.json"))
        )
        .map((entry) => entry.name)
        .sort();
}

/** THIRD_PARTY_NOTICES.md with the games section as the manifests say it should be. */
async function expectedNotices() {
    const { creditsNotices, spliceNotices } = await rules();
    const games = [];
    for (const id of gameIds()) games.push((await auditGame(id)).published);
    return spliceNotices(readFileSync(NOTICES, "utf8"), creditsNotices(games));
}

/** What every unlisted file needs, even one the creator made. */
export const OWN_FILE_HINT =
    ' A file you made yourself (a model or texture you generated) still gets an entry: `{ "origin": "own", "files": ["<path>"] }` in game.json `credits` (docs/games/credits.md, `npx oncyber docs credits`).';

/**
 * The `credits` stage of games:check. Writes credits.json beside the build
 * (what the page's credits panel reads) and returns blocking findings and
 * non-blocking warnings.
 */
export async function checkCredits(id) {
    const audit = await auditGame(id);
    const findings = audit.findings.map((finding) =>
        finding.code === "ASSET_UNCREDITED"
            ? {
                  ...finding,
                  message:
                      finding.message +
                      OWN_FILE_HINT +
                      shelfHint(
                          /^(.+?) is in the build\b/.exec(
                              finding.message
                          )?.[1] ?? ""
                      ),
              }
            : finding
    );
    if (!findings.length) {
        writeFileSync(
            join(gameOut(root, id), "credits.json"),
            JSON.stringify(audit.published, null, 2) + "\n"
        );
        // The notices file lists the games the site serves from here.
        if (
            !standalone() &&
            id !== STARTER_ID &&
            (await expectedNotices()) !== readFileSync(NOTICES, "utf8")
        )
            findings.push({
                code: "NOTICES_STALE",
                message:
                    "THIRD_PARTY_NOTICES.md does not match the games' credits; run `pnpm games:credits` and commit it",
            });
    }
    return {
        findings,
        warnings: audit.warnings,
        thirdParty: audit.published.credits.length,
        own: audit.published.own,
    };
}

if (
    process.argv[1] &&
    resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
    const expected = await expectedNotices();
    const current = readFileSync(NOTICES, "utf8");
    if (process.argv.includes("--check")) {
        if (expected !== current) {
            console.error(
                "games: THIRD_PARTY_NOTICES.md is out of date; run `pnpm games:credits`"
            );
            process.exit(1);
        }
        console.log("games: THIRD_PARTY_NOTICES.md matches the games' credits");
    } else {
        if (expected !== current) writeFileSync(NOTICES, expected);
        console.log(
            expected === current
                ? "games: THIRD_PARTY_NOTICES.md already up to date"
                : "games: wrote the games section of THIRD_PARTY_NOTICES.md"
        );
    }
}
