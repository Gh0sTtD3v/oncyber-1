import { parse } from "@babel/parser";
import babel from "@babel/traverse";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

export function localModules(source, files, list) {
    const root = resolve(source);
    const names = new Set(
        files.map((path) => relative(root, path).replaceAll("\\", "/"))
    );
    let shared;
    function resolveLocal(file, name) {
        const path = name.startsWith("@/")
            ? "src/" + name.slice(2)
            : name.startsWith("/src/")
            ? name.slice(1)
            : name.startsWith(".")
            ? relative(root, resolve(root, dirname(file), name)).replaceAll(
                  "\\",
                  "/"
              )
            : undefined;
        if (!path) return;
        // A nested web host can share its parent's source package. Keep the
        // same no-symlink file list and follow only reachable imports.
        if (
            path.startsWith("../src/") &&
            !shared &&
            existsSync(join(root, "../package.json"))
        ) {
            shared = true;
            const folder = join(root, "../src");
            if (existsSync(folder) && !lstatSync(folder).isSymbolicLink())
                for (const p of list(folder))
                    names.add(relative(root, p).replaceAll("\\", "/"));
        }
        const extensions = [
            "js",
            "ts",
            "mjs",
            "jsx",
            "tsx",
            "mts",
            "cjs",
            "cts",
        ];
        return [
            path,
            path.replace(/\.js$/, ".ts"),
            ...extensions.flatMap((ext) => [
                path + "." + ext,
                path + "/index." + ext,
            ]),
        ].find((id) => names.has(id));
    }

    function read(file) {
        return parse(readFileSync(join(root, file), "utf8"), {
            sourceType: "unambiguous",
            createImportExpressions: true,
            plugins: [
                /\.[cm]?tsx?$/.test(file) && "typescript",
                !/\.[cm]?ts$/.test(file) && "jsx",
            ].filter(Boolean),
        });
    }
    return { names, resolveLocal, read };
}

// A host can import its WebGPU lens from the parent game, including via
// lazy import. Never convert or write the parent's sources. A real frame
// on the visible canvas is still required by the browser check.
export function sharedRenderer(source, files, list) {
    if (!existsSync(join(source, "../package.json"))) return false;
    const { names, resolveLocal, read } = localModules(source, files, list);
    const queue = new Set(
        [...names].filter((name) =>
            /^src\/(?:renderer|host|game)[./]/.test(name)
        )
    );
    for (const name of queue) {
        let found = false;
        try {
            babel.default(read(name), {
                noScope: true,
                enter(path) {
                    const { node } = path;
                    if (
                        node.source?.type === "StringLiteral" &&
                        node.importKind !== "type"
                    ) {
                        const child = resolveLocal(
                            name,
                            node.source.value.split(/[?#]/)[0]
                        );
                        if (child) queue.add(child);
                    }
                    if (
                        name.startsWith("../src/") &&
                        ((path.isCallExpression() &&
                            node.callee.property?.name === "getContext" &&
                            node.arguments[0]?.value === "webgpu") ||
                            (path.isNewExpression() &&
                                (node.callee.name ??
                                    node.callee.property?.name) ===
                                    "WebGPURenderer"))
                    ) {
                        found = true;
                        path.stop();
                    }
                },
            });
        } catch {
            // Unparseable code cannot establish that a WebGPU path exists.
            continue;
        }
        if (found) return true;
    }
    return false;
}
