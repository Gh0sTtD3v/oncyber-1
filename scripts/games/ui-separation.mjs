// Read modules, never run the game's bundler, plugins or browser adapters.
// Babel and its scope information stay in the CLI, outside the game bundle.
import { localModules } from "./local-modules.mjs";
import babel from "@babel/traverse";

const script = /\.[cm]?[jt]sx?$/;
const asset = /\.(?:html?|s?css|less|sass|styl|vue|svelte)$/i;
const rules =
    /^src\/(?:(?:round|match|rules)\.[cm]?[jt]sx?$|(?:logic|rules)\/)/;
const ui = /^src\/ui(?:\/|\.)/;
const adapter = /^src\/(?:renderer|platform|world|sound)(?:\/|\.)/;
const presentation =
    "Keep markup and styles in ui.html and ui.css. Send state to ui.js and receive actions through callbacks.";
const commands =
    "Call UI methods as statements. Keep values in game state and receive changes through action callbacks.";
const browser = [
    [
        /^(?:document|window|navigator|innerHeight|innerWidth|HTMLElement|customElements|getComputedStyle)$/,
        "Use context.graphics for size and keep browser UI and device access in ui.js or host.js.",
    ],
    [
        /^(?:localStorage|sessionStorage|indexedDB)$/,
        "Use the host's saved data service.",
    ],
    [
        /^(?:fetch|WebSocket|XMLHttpRequest|EventSource)$/,
        "Use context.services or the host's party link.",
    ],
    [
        /^(?:requestAnimationFrame|cancelAnimationFrame)$/,
        "Use update(seconds) for gameplay and let the host schedule rendering.",
    ],
    [
        /^(?:AudioContext|Audio|webkitAudioContext)$/,
        "Use context.audio and keep sound creation in sound.js.",
    ],
    [
        /^(?:WebGLRenderer|WebGPURenderer|getContext)$/,
        "Create the renderer in renderer.js using context.graphics.",
    ],
];
const dom =
    /^(?:innerHTML|outerHTML|insertAdjacentHTML|classList|textContent|innerText|querySelector(?:All)?|getElementById|getBoundingClientRect|createElement(?:NS)?|ownerDocument|cssText|styleSheet)$/;
// Shaders often contain #include <color_vertex>, array<f32> and
// struct declarations. Look for HTML elements and CSS selectors.
const html = /(?<![\w])<\/?[a-z][a-z0-9-]*(?:\s+[^<>]*|\s*\/?)>/i;
const css =
    /(?:^|[\s,}])(?:[.#][\w-]+|:root|body|html|canvas|button|dialog|div|span|input)\s*\{\s*[\w-]+\s*:\s*[^{}]+\}/i;
const markup = (text) =>
    html.test(text.replace(/#include\s*<[^>]+>/g, "")) || css.test(text);
const literal = (node) =>
    node?.type === "StringLiteral"
        ? node.value
        : node?.type === "TemplateLiteral" && !node.expressions.length
        ? node.quasis[0].value.cooked
        : undefined;

function inspectUiImport(path, fail) {
    if (!path.isImportDeclaration())
        return fail(path.node, "Import createUi directly in the game entry.");
    for (const spec of path.node.specifiers) {
        if (spec.importKind === "type") continue;
        if (
            spec.type !== "ImportDefaultSpecifier" &&
            !/^createUi$/i.test(spec.imported?.name)
        ) {
            fail(spec, "Import createUi only. " + commands);
            continue;
        }
        // Follow the local binding, including renamed imports. Passing the handle
        // to a helper would let gameplay read controls by an indirect route.
        for (const ref of path.scope.getBinding(spec.local.name)
            .referencePaths) {
            const call = ref.parentPath;
            const declaration = call.parentPath;
            if (
                !call.isCallExpression() ||
                ref.key !== "callee" ||
                !declaration.isVariableDeclarator() ||
                declaration.node.id.type !== "Identifier"
            ) {
                fail(
                    ref.node,
                    "Assign createUi(...) to a local handle. " + commands
                );
                continue;
            }
            const handle = declaration.scope.getBinding(
                declaration.node.id.name
            );
            for (const use of handle.referencePaths) {
                const field = use.parentPath;
                const invoke = field.parentPath;
                if (
                    use.key !== "object" ||
                    !field.isMemberExpression() ||
                    field.key !== "callee" ||
                    !invoke.isCallExpression() ||
                    !invoke.parentPath.isExpressionStatement()
                )
                    fail(use.node, commands);
            }
        }
    }
}

export function scanModules(source, manifest, files, list) {
    const { names, resolveLocal, read } = localModules(source, files, list);
    const requested = manifest?.runtime?.entries?.game ?? "src/game.js";
    const game =
        typeof requested === "string" && requested.replace(/^\.\//, "");
    const entry =
        typeof game === "string" && names.has(game) ? game : undefined;
    const findings = [],
        checked = [],
        reachable = [];
    const seen = new Set();
    function visit(file, isUi, live) {
        const key = (isUi ? "ui:" : "game:") + file;
        if (seen.has(key)) return;
        seen.add(key);
        if (!isUi) {
            checked.push(file);
            if (live) reachable.push(file);
        }
        const reported = new Set();
        function fail(node, advice, code = "UI_SEPARATION", reason = advice) {
            if (reported.has(reason)) return;
            reported.add(reason);
            findings.push({
                code,
                message: file + ":" + node.loc.start.line + " " + advice,
            });
        }
        function api(node, name) {
            const group = browser.find(([pattern]) => pattern.test(name));
            if (group)
                fail(
                    node,
                    "uses " + name + ". " + group[1],
                    "GAME_PORTABILITY",
                    group
                );
        }
        const children = [];
        function edge(path, name) {
            const { node } = path;
            if (
                node.importKind === "type" ||
                node.exportKind === "type" ||
                (node.specifiers?.length &&
                    node.specifiers.every(
                        (s) =>
                            s.importKind === "type" || s.exportKind === "type"
                    ))
            )
                return;
            if (name === undefined) {
                if (!isUi)
                    fail(
                        node,
                        "Use a literal import path so the gameplay dependencies can be checked."
                    );
                return;
            }
            const id = name.split(/[?#]/)[0];
            if (asset.test(id)) {
                if (!isUi) fail(node, presentation);
                return;
            }
            if (
                !/^([.]|@\/|\/src\/)/.test(id) ||
                (/\.[^/]+$/.test(id) && !script.test(id))
            )
                return;
            const target = resolveLocal(file, id);
            if (!target) {
                if (!isUi)
                    fail(
                        node,
                        "Cannot check " +
                            name +
                            ". Put local gameplay modules in src/ and import adapters through the game entry."
                    );
                return;
            }
            if (isUi) {
                if (target === entry || rules.test(target))
                    fail(
                        node,
                        "UI imports gameplay " +
                            target +
                            ". Pass state and callbacks into createUi instead."
                    );
                else children.push([target, true, false]);
            } else if (ui.test(target) || adapter.test(target)) {
                if (file !== entry)
                    fail(
                        node,
                        "Gameplay helpers cannot import " +
                            target +
                            ". Wire presentation and services in " +
                            (entry ?? "the game entry") +
                            "."
                    );
                else if (ui.test(target)) {
                    inspectUiImport(path, fail);
                    children.push([target, true, false]);
                }
            } else if (/^src\/host[./]/.test(target))
                fail(
                    node,
                    "The host loads the game. Receive services through context."
                );
            else children.push([target, false, live]);
        }
        let tree;
        try {
            tree = read(file);
        } catch (error) {
            fail(
                { loc: { start: error.loc ?? { line: 1 } } },
                "Cannot check source. " + error.message
            );
            return;
        }
        babel.default(tree, {
            enter(path) {
                const { node, parent } = path;
                if (path.isTSType() || path.isTSInterfaceDeclaration())
                    return path.skip();
                if (
                    node.source &&
                    (path.isImportDeclaration() ||
                        path.isExportDeclaration() ||
                        path.isImportExpression())
                )
                    edge(path, literal(node.source));
                if (
                    path.isCallExpression() &&
                    node.callee.name === "require" &&
                    !path.scope.getBinding("require")
                )
                    edge(path, literal(node.arguments[0]));
                if (
                    path.isJSXElement() ||
                    path.isJSXFragment() ||
                    (path.isTaggedTemplateExpression() &&
                        /^(html|css)$/.test(node.tag.name)) ||
                    (path.isStringLiteral() && markup(node.value)) ||
                    (path.isTemplateLiteral() &&
                        markup(
                            node.quasis.map((q) => q.value.cooked).join("x")
                        )) ||
                    (path.isNewExpression() &&
                        node.callee.name === "URL" &&
                        asset.test(
                            literal(node.arguments[0])?.split(/[?#]/)[0]
                        ))
                )
                    fail(node, presentation);
                if (isUi) return;
                if (
                    path.isReferencedIdentifier() &&
                    !path.scope.getBinding(node.name)
                )
                    api(node, node.name);
                if (
                    path.isMemberExpression() ||
                    path.isOptionalMemberExpression()
                ) {
                    const name = node.computed
                        ? literal(node.property)
                        : node.property.name;
                    if (
                        node.object.name === "globalThis" ||
                        [
                            "WebGLRenderer",
                            "WebGPURenderer",
                            "getContext",
                        ].includes(name)
                    )
                        api(node, name);
                    if (
                        (dom.test(name) &&
                            !["document", "window"].includes(
                                node.object.name
                            )) ||
                        (name === "style" &&
                            (parent.object === node || parent.left === node)) ||
                        (["value", "checked", "selectedIndex"].includes(name) &&
                            /^(?:currentTarget|target)$/.test(
                                node.object.property?.name
                            ))
                    )
                        fail(node, presentation);
                }
                if (
                    path.isVariableDeclarator() &&
                    node.id.type === "ObjectPattern"
                )
                    for (const prop of node.id.properties) {
                        const key = prop.key?.name ?? literal(prop.key);
                        if (node.init?.name === "globalThis") api(node, key);
                        if (dom.test(key)) fail(node, presentation);
                    }
            },
        });
        for (const child of children) visit(...child);
    }
    if (entry) visit(entry, false, true);
    for (const name of names) {
        if (rules.test(name)) visit(name, false, false);
        if (ui.test(name) && name !== entry) visit(name, true, false);
    }
    return {
        checked,
        findings,
        entry,
        reachable,
        uiSeparation: entry && !findings.length ? "passed" : "failed",
    };
}
