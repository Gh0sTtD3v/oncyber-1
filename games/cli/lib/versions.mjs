import {
    mkdtempSync,
    mkdirSync,
    readFileSync,
    writeFileSync,
    existsSync,
    rmSync,
    renameSync,
    lstatSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import {
    collectSource,
    packSource,
    unpackSource,
    hash,
    writeSource,
    download,
} from "./gameSource.mjs";
import { readPublished } from "./publish.mjs";
import { readProject, idProblem } from "./project.mjs";

const statePath = (dir) => join(dir, ".oncyber", "branch.json");
function saveState(dir, state) {
    const folder = join(dir, ".oncyber");
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    if (lstatSync(folder).isSymbolicLink())
        throw Error("Refusing to write through a link.");
    const temp = join(folder, "branch-" + process.pid + ".tmp");
    writeFileSync(temp, JSON.stringify(state, null, 2) + "\n", {
        mode: 0o600,
        flag: "wx",
    });
    renameSync(temp, statePath(dir));
}
function branchName(value) {
    if (
        typeof value !== "string" ||
        !/^[a-z][a-z0-9-]{0,31}$/.test(value) ||
        ["live", "constructor", "prototype"].includes(value)
    )
        throw Error(
            "Use a branch name with lowercase letters, numbers and hyphens."
        );
    return value;
}
function revision(book, number) {
    const row = book.rows.find((r) => r.number === number);
    if (!row) throw Error("Unknown version. Run oncyber versions.");
    return row;
}
function numberOf(input) {
    if (!/^v?[1-9][0-9]*$/.test(input))
        throw Error("Choose a version such as v3.");
    return Number(input.replace(/^v/, ""));
}
export async function getBook(site, id) {
    if (idProblem(id)) throw Error("Invalid game id.");
    const book = await site.rpc("gamePublish", "versions", { id });
    if (book?.id !== id || !book.rows?.length)
        throw Error("Game versions are unavailable on this site.");
    return book;
}
function current(project, site, book, initialRelease) {
    if (existsSync(statePath(project.dir))) {
        if (initialRelease)
            throw Error("--base is only for the first editable version.");
        const state = JSON.parse(readFileSync(statePath(project.dir), "utf8"));
        if (
            state.id !== project.id ||
            state.site !== site.baseUrl ||
            revision(book, state.parent).release !== state.baseRelease
        )
            throw Error(
                "This checkout belongs to another site, game or build."
            );
        branchName(state.branch);
        return state;
    }
    const receipt = readPublished(project);
    const first = revision(book, 1);
    if (initialRelease) {
        if (book.active || book.live !== 1 || first.release !== initialRelease)
            throw Error(
                "--base must match the current unversioned live release. Check oncyber versions --json."
            );
    } else if (
        !receipt ||
        receipt.site !== site.baseUrl ||
        receipt.release !== first.release
    )
        throw Error(
            "Use the original published project or pull a branch into a fresh directory. For the first snapshot only, review oncyber versions --json and pass --base <live release hash>."
        );
    return {
        id: project.id,
        site: site.baseUrl,
        branch: "main",
        parent: 1,
        expected: 1,
        baseRelease: first.release,
    };
}
const head = (book, branch) =>
    Object.hasOwn(book.heads, branch) ? book.heads[branch] : null;
function checkHead(book, state) {
    if (head(book, state.branch) !== state.expected)
        throw Error(
            "This branch has changed. Run oncyber sync to combine changes in a fresh copy or create another branch."
        );
}
function baseline(source) {
    return Array.from(source.files, ([name, bytes]) => [name, hash(bytes)]);
}
function differences(source, state) {
    const base = new Map(state?.baseline);
    const added = [],
        modified = [];
    for (const [name, bytes] of source.files) {
        if (!base.has(name)) added.push(name);
        else if (base.get(name) !== hash(bytes)) modified.push(name);
        base.delete(name);
    }
    return { added, modified, deleted: [...base.keys()] };
}
function checkDeletes(source, state, flags) {
    const { deleted } = differences(source, state);
    if (deleted.length && !flags["allow-delete"])
        throw Error(
            "Missing tracked files: " +
                deleted.join(", ") +
                ". Restore them or explicitly pass --allow-delete after review."
        );
}
export async function startPush(project, site, flags) {
    const book = await getBook(site, project.id);
    const state = current(project, site, book, flags.base);
    checkHead(book, state);
    const message = flags.message?.trim();
    if (!message || message.length > 160)
        throw Error("Describe the preview in 1–160 characters with -m.");
    if (state.root && !flags.root)
        throw Error(
            "This game includes parent files. Review with push --root .. --dry-run, then pass --root .. explicitly."
        );
    const root = flags.root;
    const files = collectSource(project, root);
    checkDeletes(files, state, flags);
    const chunks = packSource(files);
    unpackSource(chunks, project.id);
    const { branch, parent, expected, baseRelease, merge } = state;
    return {
        chunks,
        version: {
            branch,
            parent,
            expected,
            baseRelease,
            merge,
            message,
            parts: chunks.map(hash),
        },
        verify() {
            const latest = packSource(collectSource(project, root)).map(hash);
            if (latest.join() !== this.version.parts.join())
                throw Error("Source changed during the check. Run push again.");
        },
        finish(result) {
            if (!Number.isSafeInteger(result.version))
                throw Error(
                    "The site did not confirm a version. Check history before retrying."
                );
            saveState(project.dir, {
                id: state.id,
                site: state.site,
                branch,
                parent: result.version,
                expected: result.version,
                baseRelease: result.release,
                baseline: baseline(files),
                ...(files.sub ? { root: ".." } : {}),
            });
        },
    };
}
export function inspectSource(project, root) {
    const source = collectSource(project, root);
    const chunks = packSource(source);
    unpackSource(chunks, project.id);
    const state = existsSync(statePath(project.dir))
        ? JSON.parse(readFileSync(statePath(project.dir), "utf8"))
        : null;
    for (const [kind, paths] of Object.entries(differences(source, state)))
        for (const path of paths) console.log(kind, path);
    for (const [name, bytes] of source.files) console.log(bytes.length, name);
    console.log(
        source.files.size,
        "private files,",
        chunks.length,
        "chunks. Nothing uploaded."
    );
}
function common(book, a, b) {
    function ancestors(start) {
        const seen = new Set(),
            stack = [start];
        while (stack.length) {
            const n = stack.pop(),
                row = book.rows.find((r) => r.number === n);
            if (!row || seen.has(n)) continue;
            seen.add(n);
            stack.push(row.parent, row.merge, ...(row.ancestors ?? []));
        }
        return seen;
    }
    const aa = ancestors(a),
        bb = ancestors(b);
    const bases = book.rows.filter((r) => aa.has(r.number) && bb.has(r.number));
    const base = bases[0];
    if (bases.some((r) => r !== base && !base.ancestors?.includes(r.number)))
        throw Error("Ambiguous merge base. Merge manually.");
    if (!base?.source)
        throw Error(
            "The common source is unavailable. Merge the projects manually."
        );
    return base.number;
}
const same = (a, b) => a === b || !!(a && b && a.equals(b));
function mergeFile(ours, base, theirs) {
    if (
        ![ours, base, theirs].every(
            (b) => b && b.length <= 1024 * 1024 && !b.includes(0)
        )
    )
        return;
    const dir = mkdtempSync(join(tmpdir(), "oc-merge-"));
    try {
        const files = [ours, base, theirs].map((bytes, i) => {
            const file = join(dir, ["ours", "base", "theirs"][i]);
            writeFileSync(file, bytes, { mode: 0o600 });
            return file;
        });
        const result = spawnSync("git", ["merge-file", "-p", ...files], {
            cwd: dir,
            maxBuffer: 4 * 1024 * 1024,
        });
        if (result.status === 0) return result.stdout;
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}
// Three-way merge into a fresh directory. Any unresolved conflict leaves
// both checkouts untouched and names the paths to resolve manually.
export function combine(ours, base, theirs) {
    if (ours.sub !== base.sub || ours.sub !== theirs.sub)
        throw Error("The project layout changed. Merge manually.");
    const files = new Map(),
        conflicts = [];
    for (const path of new Set([
        ...ours.files.keys(),
        ...theirs.files.keys(),
        ...base.files.keys(),
    ])) {
        const a = ours.files.get(path),
            b = base.files.get(path),
            c = theirs.files.get(path);
        if (same(a, c) || same(c, b)) {
            if (a) files.set(path, a);
        } else if (same(a, b)) {
            if (c) files.set(path, c);
        } else {
            const merged = mergeFile(a, b, c);
            if (merged) files.set(path, merged);
            else conflicts.push(path);
        }
    }
    if (conflicts.length)
        throw Error(
            "Resolve these conflicts manually before pushing: " +
                conflicts.join(", ")
        );
    return { sub: ours.sub, files };
}
export async function versionCommand(
    { command, args: [arg], flags },
    cwd,
    site
) {
    const project =
        command === "pull" || (command === "versions" && arg)
            ? null
            : readProject(cwd);
    const id = project?.id ?? arg;
    const book = await getBook(site, id);
    if (command === "versions") {
        if (flags.json) return console.log(JSON.stringify(book, null, 2));
        for (const row of book.rows) {
            const tags = Object.keys(book.heads).filter(
                (k) => book.heads[k] === row.number
            );
            if (row.number === book.live) tags.unshift("live");
            if (row.pinned) tags.push("pinned");
            console.log(
                "v" + row.number,
                tags.join(" "),
                row.created.slice(0, 10),
                row.message,
                site.baseUrl + row.url
            );
        }
        return;
    }
    if (command === "pull") {
        if (flags.branch && flags.revision)
            throw Error("Choose --branch or --revision.");
        const name = branchName(flags.branch ?? "main");
        const n = flags.revision ? numberOf(flags.revision) : head(book, name);
        const row = revision(book, n);
        const source = await download(site, id, n);
        const dir = writeSource(resolve(cwd, flags.into ?? id), source);
        const localBranch = flags.revision ? row.branch : name;
        saveState(dir, {
            id,
            site: site.baseUrl,
            branch: localBranch,
            parent: n,
            expected: n,
            baseRelease: row.release,
            baseline: baseline(source),
            ...(source.sub ? { root: ".." } : {}),
        });
        console.log(
            "Restored v" + n,
            "in",
            dir,
            "Review code and scripts before installing or running anything."
        );
        return;
    }
    if (command === "branch") {
        const state = current(project, site, book);
        const name = branchName(arg);
        if (head(book, name) !== null)
            throw Error("Branch exists. Use pull --branch.");
        saveState(cwd, { ...state, branch: name, expected: null });
        console.log(
            "Local branch",
            name,
            "from v" + state.parent,
            "will be created on push."
        );
        return;
    }
    if (command === "merge" || command === "sync") {
        const state = current(project, site, book);
        const sync = command === "sync";
        if (!sync) {
            checkHead(book, state);
            if (state.merge)
                throw Error("Push the pending merge before starting another.");
        }
        const other = sync
            ? head(book, state.branch)
            : arg === "live"
            ? book.live
            : head(book, branchName(arg));
        if (sync && other === state.parent && state.expected === other)
            return console.log("Already at v" + other + ". Nothing changed.");
        if (!other || other === state.parent)
            throw Error("Choose another existing branch.");
        const remote = revision(book, other);
        if (
            sync &&
            (state.expected === null ||
                !remote.ancestors.includes(state.parent))
        )
            throw Error(
                "This branch has a different history. Start a new branch or merge manually."
            );
        const base = sync ? state.parent : common(book, state.parent, other);
        if (!revision(book, base).source)
            throw Error(
                "The starting version has no source. Review the edits manually."
            );
        if (state.root && !flags.root)
            throw Error(
                "This checkout requires --root .. to include parent files."
            );
        const ours = collectSource(project, flags.root);
        checkDeletes(ours, state, flags);
        const cache = new Map(
            packSource(ours).map((bytes) => [hash(bytes), bytes])
        );
        const starting = await download(site, id, base, cache);
        const incoming = await download(site, id, other, cache);
        const merged = combine(ours, starting, incoming);
        unpackSource(packSource(merged), id);
        const dir = writeSource(
            resolve(
                cwd,
                flags.into ??
                    (state.root ? "../../" : "../") +
                        id +
                        "-" +
                        command +
                        "-v" +
                        other
            ),
            merged
        );
        saveState(
            dir,
            sync
                ? {
                      ...state,
                      parent: other,
                      expected: other,
                      baseRelease: remote.release,
                      baseline: baseline(incoming),
                  }
                : { ...state, merge: other }
        );
        console.log(
            "Merged v" + other,
            "into a new copy at",
            dir,
            "Review, then push a preview."
        );
        return;
    }
    const n = command === "drop" ? head(book, branchName(arg)) : numberOf(arg);
    revision(book, n);
    const changed = await site.rpc("gamePublish", "setVersion", {
        id,
        revision: n,
        generation: book.generation,
        action: command,
        ...(command === "drop" ? { branch: arg } : {}),
    });
    console.log(id, command, "v" + n, "· live v" + changed.live);
}
