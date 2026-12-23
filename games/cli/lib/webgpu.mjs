// Upgrade only a renderer whose import, construction and async startup we
// understand. The browser check still has to observe a frame on WebGPU.
import {
    existsSync,
    lstatSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    renameSync,
    writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { stripTypeScriptTypes } from "node:module";
import { pathToFileURL } from "node:url";
import { sdk } from "./paths.mjs";

function walk(node, visit, parents = []) {
    if (!node?.type) return;
    visit(node, parents);
    parents.push(node);
    for (const part of Object.values(node)) {
        if (Array.isArray(part)) {
            for (const item of part) walk(item, visit, parents);
        } else if (part?.type) walk(part, visit, parents);
    }
    parents.pop();
}

const port =
    "Use WebGPURenderer from three/webgpu and await renderer.init() before drawing.";
const shader = "Port custom GLSL and material hooks to node materials or TSL.";
const raw = "Move direct WebGL operations to WebGPU or the renderer API.";
const nameOf = (node) => node?.name ?? node?.property?.name;
const functions = (node) => /Function/.test(node.type);
const optionsAllowed =
    /^(canvas|antialias|alpha|depth|stencil|powerPreference|logarithmicDepthBuffer)$/;

// Only the import binding and constructor change. Leave strings, comments,
// aliases and the rest of the author's source intact.
function rendererImport(tree, callee) {
    for (const statement of tree.body) {
        if (
            statement.type !== "ImportDeclaration" ||
            statement.source.value !== "three"
        )
            continue;
        for (const spec of statement.specifiers) {
            if (
                spec.type === "ImportNamespaceSpecifier" &&
                !callee.computed &&
                spec.local.name === callee.object?.name &&
                callee.property?.name === "WebGLRenderer"
            )
                return { statement, spec };
            if (
                spec.imported?.name === "WebGLRenderer" &&
                spec.local.name === callee.name
            )
                return { statement, spec };
        }
    }
}

function plan(files) {
    const blockers = new Set(),
        constructors = [],
        factories = [];
    let gpu = false;
    for (const file of files) {
        const { tree, path, text } = file;
        // One location for each kind of work in a file leaves room for
        // the rest of the scene, even with dozens of shader hooks.
        const reported = new Set();
        const fail = (node, advice) => {
            if (reported.has(advice)) return;
            reported.add(advice);
            const line = text.slice(0, node.start).split("\n").length;
            blockers.add(`${path}:${line} ${advice}`);
        };
        if (
            tree.body.some(
                (s) =>
                    s.source?.value === "@oncyber/kit-look/three" ||
                    s.source?.value?.includes("/postprocessing/")
            )
        )
            blockers.add(
                path + " Replace WebGL postprocessing with a WebGPU pass."
            );
        walk(tree, (node, parents) => {
            const parent = parents.at(-1);
            if (node.type === "Identifier") {
                if (node.name === "WebGPURenderer") gpu = true;
                if (
                    /^(RawShaderMaterial|ShaderMaterial|ShaderChunk|ShaderLib|UniformsLib|UniformsUtils|onBeforeCompile)$/.test(
                        node.name
                    )
                )
                    fail(node, shader);
                if (
                    /^(WebGL(?:RenderTarget|Utils|CubeRenderTarget)|forceWebGL|forceContextLoss|resetState)$/.test(
                        node.name
                    )
                )
                    fail(node, raw);
            }
            if (node.type === "CallExpression") {
                if (nameOf(node.callee) === "getContext") {
                    const type = node.arguments[0]?.value;
                    if (type === "webgpu") gpu = true;
                    else if (type !== "2d") fail(node, raw);
                }
                if (
                    node.callee.name === "createRenderer" &&
                    parent.type === "VariableDeclarator"
                )
                    factories.push({ file, parents: [...parents] });
            }
            if (node.type !== "NewExpression") return;
            const imported = rendererImport(tree, node.callee);
            if (!imported) {
                if (nameOf(node.callee) === "WebGLRenderer") fail(node, port);
                return;
            }
            const options = node.arguments[0];
            if (
                options &&
                (node.arguments.length > 1 ||
                    options.type !== "ObjectExpression" ||
                    options.properties.some(
                        (p) => !optionsAllowed.test(p.key?.name) || p.computed
                    ))
            )
                fail(
                    node,
                    "Review the renderer options and remove WebGL-only settings. " +
                        port
                );
            constructors.push({ file, node, imported, parents: [...parents] });
        });
    }
    // Respect an authored GPU path with its own fallback. Detect which path
    // actually draws in the running release, not by counting imports.
    if (gpu) return [];
    if (constructors.length > 1)
        blockers.add("Multiple WebGL renderers need individual ports. " + port);
    if (blockers.size || !constructors.length) return [...blockers];
    return editRenderer(constructors[0], factories);
}

function editRenderer({ file, node, imported, parents }, factories) {
    const { statement, spec } = imported;
    file.replace(statement.source, '"three/webgpu"');
    if (spec.imported) file.replace(spec.imported, "WebGPURenderer");
    if (!spec.imported || spec.local.name === "WebGLRenderer")
        file.replace(node.callee.property ?? node.callee, "WebGPURenderer");

    // Both the original inline starter and the isolated renderer factory.
    let game = file,
        chain = parents;
    if (
        parents.at(-1).type === "ReturnStatement" &&
        parents.findLast(functions)?.id?.name === "createRenderer" &&
        file.path === "src/renderer.js" &&
        factories.length === 1 &&
        factories[0].file.tree.body.some(
            (s) =>
                s.source?.value === "./renderer.js" &&
                s.specifiers?.some((p) => p.imported?.name === "createRenderer")
        )
    ) {
        game = factories[0].file;
        chain = factories[0].parents;
    }
    const decl = chain.at(-1),
        line = chain.at(-2),
        scope = chain.at(-3);
    const owner = chain.findLast(functions);
    const id =
        decl.type === "VariableDeclarator"
            ? decl.id.name
            : decl.type === "AssignmentExpression"
            ? decl.left.name
            : null;
    if (
        !id ||
        !["BlockStatement", "Program"].includes(scope?.type) ||
        !(
            line.type === "ExpressionStatement" ||
            line.declarations?.length === 1
        )
    )
        return [
            game.path + " Assign the renderer to its own variable. " + port,
        ];
    const prepare = scope.body.find(
        (s) =>
            s.type === "FunctionDeclaration" &&
            s.async &&
            s.id?.name === "prepare"
    );
    const init = "await " + id + ".init();";
    // Vite 6's default build target rejects top-level await. Only wrap a
    // standalone entry whose imports all precede its code and has no exports.
    const standalone = scope.type === "Program" && !prepare;
    if (standalone) {
        const first = scope.body.findIndex(
            (s) => s.type !== "ImportDeclaration"
        );
        if (
            scope.body.slice(first).some((s) => /^(Import|Export)/.test(s.type))
        )
            return [
                game.path +
                    " Move renderer setup into an async function. " +
                    port,
            ];
        game.insert(scope.body[first].start, ";(async () => {\n");
        game.insert(game.text.length, "\n})();\n");
    }
    if (owner?.async || standalone) {
        game.insert(line.end, "\n" + game.indent(line.start) + init);
    } else if (prepare && !prepare.params.some((p) => p.name === id)) {
        game.insert(
            prepare.body.start + 1,
            "\n" + game.indent(prepare.start) + "    " + init
        );
    } else return [game.path + " No safe async startup point. " + port];

    const blockers = new Set();
    let vrm = false;
    const avatars = game.tree.body.some(
        (s) => s.source?.value === "@oncyber/avatar-kit"
    );
    walk(game.tree, (call, ancestors) => {
        if (call.type !== "CallExpression") return;
        if (
            call.callee.object?.name === id &&
            call.callee.property?.name === "compile"
        ) {
            if (
                ancestors.at(-1).type !== "ExpressionStatement" ||
                !(ancestors.findLast(functions)?.async ?? standalone)
            ) {
                blockers.add(
                    game.path +
                        " Move renderer.compile into async prepare and await renderer.compileAsync."
                );
                return;
            }
            game.insert(call.start, "await ");
            game.replace(call.callee.property, "compileAsync");
        }
        if (avatars && call.callee.name === "createAvatarKit") {
            const options = call.arguments[0];
            const tagMode = options?.properties?.find(
                (p) => p.key?.name === "nameTagMode"
            );
            if (options?.type === "ObjectExpression" && !tagMode)
                game.insert(options.start + 1, ' nameTagMode: "sprite",');
            else if (!["sprite", "custom"].includes(tagMode?.value?.value))
                blockers.add(
                    game.path + ' Use nameTagMode: "sprite" for WebGPU avatars.'
                );
        }
        if (avatars && call.callee.name === "loadVRM") {
            const options = call.arguments[1];
            if (
                options?.type !== "ObjectExpression" ||
                options.properties.some(
                    (p) => p.key?.name === "mtoonMaterialType"
                )
            ) {
                blockers.add(
                    game.path + " Supply MToonNodeMaterial to loadVRM."
                );
                return;
            }
            game.insert(
                options.start + 1,
                " mtoonMaterialType: MToonNodeMaterial,"
            );
            vrm = true;
        }
    });
    if (vrm)
        game.insert(
            game.tree.body[0].start,
            'import { MToonNodeMaterial } from "@pixiv/three-vrm/nodes";\n'
        );
    return [...blockers];
}

// A converted live starter needs the GPU module in its host too. Keep the
// user's JSON formatting and verify the only change is to live.shared.
function planLive(dir, files) {
    const host = files.find((f) => f.path === "src/host.js");
    const path = "game.json",
        abs = join(dir, path);
    if (!host || !existsSync(abs)) return;
    if (!lstatSync(abs).isFile())
        return "Convert the linked manifest manually.";
    const text = readFileSync(abs, "utf8"),
        manifest = JSON.parse(text);
    const shared = manifest.live?.shared;
    if (
        !Array.isArray(shared) ||
        !shared.includes("three") ||
        shared.includes("three/webgpu")
    )
        return;
    const call = host.tree.body.find(
        (s) => s.expression?.callee?.name === "shareModules"
    );
    const modules = call?.expression.arguments[0];
    const next = text.replace(
        /"shared"\s*:\s*\[\s*"three"/,
        '$&, "three/webgpu"'
    );
    shared.splice(1, 0, "three/webgpu");
    if (
        modules?.type !== "ObjectExpression" ||
        JSON.stringify(JSON.parse(next)) !== JSON.stringify(manifest)
    )
        return "Share three/webgpu in host.js and game.json live.shared before converting.";
    host.insert(
        host.tree.body[0].start,
        'import * as OncyberGPU from "three/webgpu";\n'
    );
    host.insert(modules.start + 1, ' "three/webgpu": OncyberGPU,');
    files.push({
        abs,
        path,
        text,
        parse: JSON.parse,
        edits: [[0, text.length, next]],
    });
}

// Stage every replacement before touching a source file. A source backup
// stays local, outside the build, and survives a later browser check failure.
function save(dir, changed) {
    const root = join(dir, ".oncyber");
    mkdirSync(root, { recursive: true });
    if (lstatSync(root).isSymbolicLink())
        throw Error("Refusing a linked backup folder.");
    const backup = mkdtempSync(join(root, "webgpu-"));
    for (const file of changed) {
        if (!readFileSync(file.abs).equals(Buffer.from(file.text)))
            throw Error(file.path + " changed during conversion. Retry.");
        file.before = join(backup, file.path);
        mkdirSync(dirname(file.before), { recursive: true });
        const options = { flag: "wx", mode: lstatSync(file.abs).mode };
        writeFileSync(file.before, file.text, options);
        writeFileSync(file.before + ".next", file.next, options);
    }
    const done = [];
    try {
        for (const file of changed) {
            renameSync(file.before + ".next", file.abs);
            done.push(file);
        }
    } catch (error) {
        for (const file of done) renameSync(file.before, file.abs);
        throw error;
    }
    return relative(dir, backup);
}

export async function convertWebGL({ dir }, { write = true } = {}) {
    const skip = (...blockers) => ({ changed: [], blockers });
    const src = join(dir, "src");
    if (!existsSync(src)) return skip();
    if (lstatSync(src).isSymbolicLink())
        return skip("Convert the linked src folder in its original project.");
    const { sourceFiles } = await import(
        pathToFileURL(sdk("scripts/games/portability.mjs")).href
    );
    const paths = sourceFiles(src);
    const files = paths
        .map((abs) => ({
            abs,
            path: relative(dir, abs).replaceAll("\\", "/"),
            text: readFileSync(abs, "utf8"),
        }))
        .filter((f) =>
            /webgl|webgpu|getContext|Shader(Material|Chunk|Lib)|Uniforms(Lib|Utils)|onBeforeCompile|createRenderer|postprocessing|kit-look\/three|shareModules|forceContextLoss|resetState/i.test(
                f.text
            )
        );
    if (!files.length) return skip();
    const { parseAst } = await import("vite").catch(() => ({}));
    const needsParser =
        files.some((f) => /\bWebGLRenderer\b/.test(f.text)) &&
        !files.some((f) => /WebGPURenderer|three\/webgpu/.test(f.text));
    if (!parseAst)
        return needsParser
            ? skip("Install Vite in the game to convert its renderer. " + port)
            : skip();
    for (const file of files) {
        const { text, path } = file;
        file.parse = (code) =>
            parseAst(path.endsWith(".ts") ? stripTypeScriptTypes(code) : code);
        try {
            file.tree = file.parse(text);
        } catch {
            return needsParser
                ? skip(path + " could not be parsed safely. " + port)
                : skip();
        }
        file.edits = [];
        file.indent = (index) =>
            text
                .slice(text.lastIndexOf("\n", index) + 1, index)
                .match(/^\s*/)[0];
        file.insert = (at, value) => file.edits.push([at, at, value]);
        file.replace = ({ start, end }, value) =>
            file.edits.push([start, end, value]);
    }

    const { sharedRenderer } = await import(
        pathToFileURL(sdk("scripts/games/local-modules.mjs")).href
    );
    if (sharedRenderer(dir, paths, sourceFiles)) return skip();
    const blockers = plan(files);
    if (blockers.length) return skip(...blockers);
    if (files.some((f) => f.edits.length)) {
        const error = planLive(dir, files);
        if (error) return skip(error);
    }
    const changed = files.filter((f) => f.edits.length);
    for (const file of changed) {
        file.next = file.text;
        for (const [start, end, value] of file.edits.sort(([a], [b]) => b - a))
            file.next =
                file.next.slice(0, start) + value + file.next.slice(end);
        try {
            file.parse(file.next);
        } catch {
            return skip(
                file.path + " Could not safely rewrite this renderer. " + port
            );
        }
    }
    return {
        changed: changed.map((f) => f.path),
        blockers: [],
        backup: write && changed.length ? save(dir, changed) : undefined,
    };
}
