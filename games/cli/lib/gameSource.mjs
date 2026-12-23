// A snapshot is a path/size manifest and raw byte blocks. No shell,
// executable modes, links, archive extractors or dot-directories on pull.
import { createHash } from "node:crypto";
import {
    existsSync,
    lstatSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { idProblem } from "./project.mjs";

const LIMIT = 64 * 1024 * 1024,
    BLOCK = 384 * 1024,
    MAX_FILES = 2400;
const ignored = new Set([
    "node_modules",
    "dist",
    "build",
    "coverage",
    "out",
    "cache",
    "logs",
    "tmp",
]);
const common =
    /^(src|art|moment-runtime|public|assets|tests?|scripts|sdk|shaders|live|models|textures|sounds|fonts|types|lib|game\.json|assets\.mjs|index\.html|package(-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|vite\.config\.[a-z]+|tsconfig[.\w-]*\.json|credits\.json|scenario\.json|bot\.json|.+\.(md|css|ts|tsx|js|mjs|jsx)|LICENSE(\.txt)?)$/;
const sensitive =
    /(^|[._-])(env|secrets?|credentials?|private[-_]?key|service[-_]?account|keystore|wallet|passwords?|auth[-_]?tokens?|id_rsa|id_ed25519)([._-]|$)|\.(pem|key|p12|pfx|jks|log|sqlite|bak)$/i;
export const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const safePart = (name) =>
    /^[a-zA-Z0-9_@+~-][a-zA-Z0-9_.@+ ~-]*$/.test(name) &&
    !/[. ]$/.test(name) &&
    !ignored.has(name.toLowerCase()) &&
    !sensitive.test(name) &&
    !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i.test(name);
function validate(path) {
    if (
        typeof path !== "string" ||
        path.length > 320 ||
        !path.split("/").every(safePart)
    )
        throw Error("Unsafe source path.");
}
function checkContent(bytes, path) {
    if (bytes.includes(0)) return;
    if (
        /-----BEGIN [\w ]*PRIVATE KEY-----|(?:sk-(?:proj-|or-v1-)?[A-Za-z0-9_-]{25,}|gh[pousr]_[a-zA-Z0-9]{30,}|AIza[\w-]{35})|https?:\/\/[^\s\/:]+:[^\s\/]+@|(?:secret|private[_-]?key|api[_-]?key|access[_-]?token|password)["']?\s*[:=]\s*["']?[\w+/.=-]{12,}/i.test(
            bytes.toString()
        )
    )
        throw Error(
            "Possible credential in " + path + ". Remove it from the snapshot."
        );
}
export function collectSource(project, rootFlag) {
    const root = resolve(project.dir, rootFlag ?? ".");
    const sub = relative(root, project.dir).split(sep).join("/");
    if (sub && !safePart(sub))
        throw Error("--root may only select the direct parent of a game.");
    const files = new Map(),
        names = new Set();
    if (!existsSync(join(project.dir, "package.json")))
        throw Error("Snapshots require a package.json with oncyber.id.");
    if (
        JSON.parse(readFileSync(join(project.dir, "package.json"), "utf8"))
            .oncyber?.id !== project.id
    )
        throw Error(
            "Set oncyber.id in package.json so a restored checkout keeps the same id."
        );
    let total = 0;
    function visit(path) {
        validate(path);
        const abs = join(root, path);
        const stat = lstatSync(abs);
        if (stat.isSymbolicLink())
            throw Error("Source links are not supported: " + path);
        if (stat.isDirectory()) {
            for (const name of readdirSync(abs).sort()) {
                if (name.startsWith(".") || ignored.has(name.toLowerCase()))
                    continue;
                if (sensitive.test(name))
                    throw Error(
                        "Review sensitive path before pushing: " +
                            path +
                            "/" +
                            name
                    );
                visit(path + "/" + name);
            }
            return;
        }
        if (
            !stat.isFile() ||
            files.size >= MAX_FILES ||
            (total += stat.size) > LIMIT
        )
            throw Error(
                "Snapshot must have at most 2400 regular files and 64 MiB."
            );
        const key = path.toLowerCase();
        if (names.has(key)) throw Error("Ambiguous source path: " + path);
        names.add(key);
        const bytes = readFileSync(abs);
        checkContent(bytes, path);
        files.set(path, bytes);
    }
    for (const name of readdirSync(project.dir).sort()) {
        if (!name.startsWith(".") && common.test(name))
            visit(sub ? sub + "/" + name : name);
    }
    // A nested Luna-style project opts in to just these sibling inputs.
    if (sub)
        for (const name of [
            "src",
            "art",
            "tests",
            "scripts",
            "package.json",
            "package-lock.json",
            "tsconfig.json",
            "index.html",
            "vite.config.ts",
            "vite.config.js",
            "ONCYBER.md",
            "README.md",
            "NOTICE.txt",
        ])
            if (existsSync(join(root, name))) visit(name);
    return { sub, files };
}
export function packSource({ sub, files }) {
    const chunks = [null],
        entries = [];
    let block = [],
        size = 0;
    function flush() {
        if (!size) return;
        chunks.push(Buffer.concat(block, size));
        block = [];
        size = 0;
    }
    // Group small files. Align larger assets to chunk boundaries, so changing
    // a line of code doesn't force another upload of every texture or model.
    for (const [path, bytes] of [...files].sort(([a], [b]) =>
        a < b ? -1 : 1
    )) {
        entries.push([path, bytes.length]);
        if (bytes.length >= 65536) {
            flush();
            for (let at = 0; at < bytes.length; at += BLOCK)
                chunks.push(bytes.subarray(at, at + BLOCK));
        } else {
            if (size + bytes.length > BLOCK) flush();
            block.push(bytes);
            size += bytes.length;
        }
    }
    flush();
    chunks[0] = Buffer.from(JSON.stringify({ format: 1, sub, entries }));
    if (chunks[0].length > BLOCK || chunks.length > 192)
        throw Error("Snapshot exceeds the private upload limit.");
    return chunks;
}
export function unpackSource(chunks, id) {
    if (
        !chunks.length ||
        chunks.length > 192 ||
        chunks.some((b) => !Buffer.isBuffer(b) || b.length > BLOCK)
    )
        throw Error("Invalid source chunks.");
    const { format, sub, entries } = JSON.parse(chunks[0].toString());
    if (
        format !== 1 ||
        typeof sub !== "string" ||
        (sub && !safePart(sub)) ||
        !Array.isArray(entries) ||
        entries.length > MAX_FILES
    )
        throw Error("Invalid source manifest.");
    const files = new Map(),
        names = new Set();
    const body = Buffer.concat(chunks.slice(1));
    if (body.length > LIMIT) throw Error("Oversized source.");
    let at = 0;
    for (const [path, n] of entries) {
        validate(path);
        if (
            names.has(path.toLowerCase()) ||
            !Number.isSafeInteger(n) ||
            n < 0 ||
            at + n > body.length
        )
            throw Error("Invalid source manifest.");
        names.add(path.toLowerCase());
        files.set(path, body.subarray(at, at + n));
        at += n;
    }
    const prefix = sub ? sub + "/" : "";
    const pkg = JSON.parse(
        files.get(prefix + "package.json")?.toString() ?? "{}"
    );
    if (
        idProblem(id) ||
        at !== body.length ||
        pkg.oncyber?.id !== id ||
        !files.has(prefix + "game.json")
    )
        throw Error("Snapshot does not describe the requested game.");
    return { sub, files };
}
export function writeSource(dir, source) {
    // Create the destination exclusively. Never follow a pre-existing tree
    // or overwrite the user's work. A pull never installs or runs code.
    mkdirSync(dir, { mode: 0o700 });
    for (const [path, bytes] of source.files) {
        validate(path);
        const dest = join(dir, path);
        mkdirSync(dirname(dest), { recursive: true, mode: 0o700 });
        writeFileSync(dest, bytes, { flag: "wx", mode: 0o600 });
    }
    return join(dir, source.sub);
}
export async function download(site, id, revision, cache = new Map()) {
    const chunks = [];
    let parts;
    let count = 1;
    for (let index = 0; index < count; index++) {
        const want = parts?.[index];
        if (want && cache.has(want)) {
            const bytes = cache.get(want);
            if (hash(bytes) !== want)
                throw Error("Damaged local source chunk.");
            chunks.push(bytes);
            continue;
        }
        const part = await site.rpc("gamePublish", "sourceRead", {
            id,
            revision,
            index,
        });
        if (
            !Number.isInteger(part.count) ||
            part.count < 1 ||
            part.count > 192 ||
            (index && count !== part.count)
        )
            throw Error("Invalid source chunk count.");
        if (index === 0 && part.parts !== undefined) {
            parts = part.parts;
            if (
                !Array.isArray(parts) ||
                parts.length !== part.count ||
                parts.some(
                    (sha) =>
                        typeof sha !== "string" || !/^[a-f0-9]{64}$/.test(sha)
                )
            )
                throw Error("Invalid source digest list.");
        }
        const bytes = Buffer.from(part.bytes, "base64");
        if (
            bytes.length > BLOCK ||
            hash(bytes) !== part.hash ||
            (parts && parts[index] !== part.hash)
        )
            throw Error("Damaged source chunk.");
        cache.set(part.hash, bytes);
        chunks.push(bytes);
        count = part.count;
    }
    return unpackSource(chunks, id);
}
