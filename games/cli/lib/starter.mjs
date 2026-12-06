// The starter game `oncyber new` writes: Lantern Tag (games/lantern-tag in
// the repository, a small contract game that uses every kit and passes
// every check), renamed, with a brief that says it is the starter's and
// notes in the source where a creator changes the world, the rules and the
// party's match. The template has one source: Lantern Tag itself. Only the
// few files a game outside the repository needs differently are kept here,
// in starter/.
import {
    cpSync,
    existsSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { PACKAGE, PACKED, sdk } from "./paths.mjs";
import { idProblem } from "./project.mjs";

/** The contract's id (docs/games/publishing.md), starting with a letter. */
export const STARTER_ID = /^[a-z][a-z0-9-]{2,31}$/;
/**
 * The site a new game's commands talk to, written into its package.json
 * (auth.mjs `projectSite`): the games beta, where games are published
 * until oncyber.io takes them.
 */
export const STARTER_SITE = "beta";
const TEMPLATE_ID = "lantern-tag";
const TEMPLATE_NAME = "Lantern Tag";

/** Not copied: installed and generated files, and what starter/ replaces. */
const SKIP = new Set([
    "node_modules",
    ".check",
    ".oncyber",
    ".device.log",
    "dist",
    // What the template's committed build was made from: the repository's
    // own record (scripts/games/build-record.mjs), not a game's file.
    "build.json",
    "package-lock.json",
    "package.json",
    "vite.config.js",
    "README.md",
    ".gitignore",
]);
const TEXT = /\.(js|mjs|ts|json|html|css|md)$/;

/** Where a creator starts changing things, said at the top of each file. */
const NOTES = {
    "src/world.js": [
        "STARTER: the world. Everything a visitor sees is built in this file from",
        "code. Change the look here: the ground, the walls, the light, the sky.",
        "Where things stand (the posts, the yard's size) comes from src/round.js.",
    ],
    "src/round.js": [
        "STARTER: the rules. One round, as plain data and pure functions: what is",
        "in play, how a point is scored, when the round ends and who won. Change",
        "the game here first, and keep test/round.test.js passing (npm test).",
    ],
    "src/match.js": [
        "STARTER: the party's match. Who runs a round when several people play,",
        "how the others follow it, and what a late or dropped member gets. Keep",
        'game.json "party" and BRIEF.md saying what this file does.',
    ],
    "src/game.js": [
        "STARTER: the game the page runs: screens, input, drawing, leaving. It",
        "joins the world (src/world.js), the rules (src/round.js), the party's",
        "match (src/match.js) and the interface (src/ui.js). The lifecycle it",
        "implements is in the contract page: `npx oncyber docs contract`.",
    ],
    "src/ui.css": [
        "STARTER: the interface's look. This one was drawn for the starter, a",
        "yard of lanterns at night: night blue, lantern gold, a lamp. Your game",
        "is another game. Draw its look from its own world: the palette just",
        "below, the typeface (--font, and the import in src/host.js), the shape",
        "of every button and card, the motion. The check warns (UI_STARTER)",
        "while this is still the starter's: `npx oncyber docs interface`.",
    ],
    "src/ui.js": [
        "STARTER: the interface's parts and how they move: the title, the menu,",
        "the HUD, the round-over card. The game calls it with values (ui.score,",
        "ui.time, ui.screen); it never reaches into the game. Keep that shape.",
        "Change what a visitor sees: the icon (the lamp drawn below), the words,",
        "what flies, pops and counts. The helpers are @oncyber/game-ui/juice:",
        "`npx oncyber docs interface`.",
    ],
};

/** A note as a comment in its file's own language. */
const noted = (path, lines) =>
    path.endsWith(".css")
        ? `/* ${lines.join("\n   ")} */\n\n`
        : lines.map((line) => `// ${line}\n`).join("") + "//\n";

const BRIEF_NOTE = (name) =>
    `> **Starter brief.** This describes ${name} as \`oncyber new\` created it: the\n` +
    "> starter game, unchanged. Rewrite each section for your own game before\n" +
    "> you change the code; the check holds the game to what is written here,\n" +
    "> and warns (`BRIEF_STARTER`) until this note is deleted.\n" +
    "> How to write one: `npx oncyber docs brief`.\n";

function walk(dir, base = dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        if (SKIP.has(entry.name)) return [];
        const path = join(dir, entry.name);
        return entry.isDirectory()
            ? walk(path, base)
            : [relative(base, path).split("\\").join("/")];
    });
}

/** The words starter/ leaves for the new game's id and name. */
const fill = (text, { id, name }) =>
    text.split("%ID%").join(id).split("%NAME%").join(name);

/**
 * How a new game's package.json names this package. Installed from npm, by
 * its version range, so the game installs anywhere (another machine, CI, a
 * clone): never by the folder it happens to sit in now, which may be npx's
 * cache. Run from a checkout of the repository, the game points at the
 * checkout: a short relative path when it is nearby, else the full one.
 */
export function packageSpec(
    target,
    { packed = PACKED, version = packageVersion() } = {}
) {
    if (packed) return `^${version}`;
    const near = relative(resolve(target), PACKAGE).split("\\").join("/");
    return `file:${
        near && near.split("/").filter((part) => part === "..").length <= 3
            ? near
            : PACKAGE
    }`;
}

const packageVersion = () =>
    JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8")).version;

/** What `name` may be: it is written into HTML, JSON and Markdown as is. */
export function starterProblem({ id, name }) {
    if (!STARTER_ID.test(id ?? ""))
        return "the id is 3 to 32 lowercase letters, digits or dashes, starting with a letter";
    if (idProblem(id)) return idProblem(id);
    if (
        typeof name !== "string" ||
        !name.trim() ||
        name.length > 60 ||
        /["\\<>&`$\n\r]/.test(name)
    )
        return "the name is plain text, at most 60 characters";
    return null;
}

/**
 * Write the starter game into `target`.
 *
 * @param {{ target: string, id: string, name?: string, template?: string,
 *   overlay?: string, pkg?: string, site?: string }} options
 *   `template` is Lantern Tag's folder, `overlay` the files kept in
 *   starter/, `pkg` the dependency the game's package.json names for this
 *   package (its version range when installed, a `file:` path from a
 *   checkout), `site` the site its commands talk to (a name auth.mjs
 *   knows, or an origin).
 * @returns {{ target: string, files: string[] }}
 */
export function createStarter({
    target,
    id,
    name = id,
    template = sdk("games", TEMPLATE_ID),
    overlay = join(PACKAGE, "starter"),
    pkg = packageSpec(target),
    site = STARTER_SITE,
}) {
    const problem = starterProblem({ id, name });
    if (problem) throw new Error(problem);
    target = resolve(target);
    if (existsSync(target) && readdirSync(target).length)
        throw new Error(
            `./${basename(
                target
            )} already exists and is not empty: choose another id, or run this where that folder is not`
        );
    if (!existsSync(join(template, "game.json")))
        throw new Error("the starter template is missing from this package");
    mkdirSync(target, { recursive: true });
    const rename = (text) =>
        text.split(TEMPLATE_ID).join(id).split(TEMPLATE_NAME).join(name);
    const files = [];
    const write = (path, text) => {
        mkdirSync(dirname(join(target, path)), { recursive: true });
        writeFileSync(join(target, path), text);
        files.push(path);
    };

    for (const path of walk(template)) {
        if (!TEXT.test(path)) {
            mkdirSync(dirname(join(target, path)), { recursive: true });
            cpSync(join(template, path), join(target, path));
            files.push(path);
            continue;
        }
        let text = rename(readFileSync(join(template, path), "utf8"));
        if (NOTES[path]) text = noted(path, NOTES[path]) + text;
        if (path === "BRIEF.md")
            text = text.replace(/^(# .*\n)/, `$1\n${BRIEF_NOTE(name)}`);
        if (path === "game.json") {
            const manifest = JSON.parse(text);
            // The site sets a published game's rooms itself.
            const { crowdLabel } = manifest.page ?? {};
            manifest.page = crowdLabel ? { crowdLabel } : {};
            text = JSON.stringify(manifest, null, 4) + "\n";
        }
        write(path, text);
    }

    const from = JSON.parse(
        readFileSync(join(template, "package.json"), "utf8")
    );
    write(
        "package.json",
        JSON.stringify(
            {
                name: id,
                version: "0.1.0",
                private: true,
                type: "module",
                // The id the game is checked and published under, and the
                // site its commands talk to.
                oncyber: { id, site },
                scripts: {
                    dev: "vite --host 127.0.0.1",
                    build: "vite build",
                    test: "node --test test/*.test.js",
                    check: "oncyber check",
                },
                dependencies: from.dependencies,
                devDependencies: { ...from.devDependencies, oncyber: pkg },
            },
            null,
            2
        ) + "\n"
    );
    for (const file of readdirSync(overlay))
        write(
            // npm leaves a file named .gitignore out of a package.
            file === "gitignore" ? ".gitignore" : file,
            fill(readFileSync(join(overlay, file), "utf8"), { id, name })
        );
    return { target, files: files.sort() };
}
