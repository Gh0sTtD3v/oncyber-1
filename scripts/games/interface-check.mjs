// games:check stage: is the game's interface its own?
//
// Advice, never a failure, and only two things, both facts the check can
// read (docs/games/interface.md):
//
//   UI_STARTER  a game made from the starter still wears the starter's
//               look: at least two of its palette, its typeface and its
//               icon are still in the game's own files.
//   UI_PLAIN    its menu screens are built from the UI kit's plain
//               elements (`oui-button`, `oui-panel`): Oncyber's own look,
//               plain on purpose, not a game's.
//
// Whether an interface is good is for a person to say. These only catch a
// game that never got one.
//
// A menu screen here is a top-level block of the game's page (or of its UI
// frame) holding two or more controls a visitor can press. Hidden screens
// count, since menus are mostly hidden at boot; touch pads and other
// `aria-hidden` blocks don't, nor does anything inside a canvas.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

/** The kit's classes that carry its look: a control and a surface. */
export const PLAIN_CLASSES = ["oui-button", "oui-panel"];
/** The starter: the game `oncyber new` copies. */
export const STARTER = "lantern-tag";
/** This many of a look's three marks still the starter's is its look. */
export const STARTER_MARKS = 2;

const CONTROLS = new Set(["button", "select", "input", "textarea"]);
const CONTROL_ROLES = new Set([
    "button",
    "switch",
    "radio",
    "checkbox",
    "option",
    "menuitem",
    "tab",
    "slider",
]);
const SKIP = new Set([
    "script",
    "style",
    "canvas",
    "template",
    "noscript",
    "svg",
    "head",
]);

/**
 * Runs in the page. Returns the body as plain data:
 * `{ tag, id, classes, role, hidden, href, type, children }`.
 */
export function snapshotDom() {
    const walk = (el) => ({
        tag: el.tagName.toLowerCase(),
        id: el.id || "",
        classes: [...el.classList],
        role: el.getAttribute("role") || "",
        hidden: el.getAttribute("aria-hidden") === "true",
        href: el.hasAttribute("href"),
        type: el.getAttribute("type") || "",
        children: [...el.children].map(walk),
    });
    return document.body ? walk(document.body) : null;
}

const skipped = (node) => SKIP.has(node.tag) || node.hidden;
const isControl = (node) =>
    (CONTROLS.has(node.tag) && node.type !== "hidden") ||
    (node.tag === "a" && node.href) ||
    CONTROL_ROLES.has(node.role);

function tally(node) {
    if (skipped(node)) return { controls: 0, plain: false };
    let controls = isControl(node) ? 1 : 0;
    let plain = node.classes.some((name) => PLAIN_CLASSES.includes(name));
    for (const child of node.children) {
        const inner = tally(child);
        controls += inner.controls;
        plain ||= inner.plain;
    }
    return { controls, plain };
}

const nameOf = (node) =>
    node.id
        ? `#${node.id}`
        : node.classes.length
        ? `.${node.classes[0]}`
        : node.tag;

/** The menu screens in one page snapshot: `[{ name, controls, plain }]`. */
export function menuScreens(body) {
    if (!body) return [];
    // Step through wrappers (#app, #ui): a lone child that holds every control.
    let rootNode = body;
    for (;;) {
        const holders = rootNode.children.filter(
            (child) => tally(child).controls > 0
        );
        if (
            holders.length !== 1 ||
            isControl(holders[0]) ||
            tally(holders[0]).controls < 2
        )
            break;
        // A named screen is a screen, not a wrapper, once its children are single controls.
        if (!holders[0].children.some((child) => tally(child).controls >= 2))
            break;
        rootNode = holders[0];
    }
    return rootNode.children
        .map((child) => ({ name: nameOf(child), ...tally(child) }))
        .filter((screen) => screen.controls >= 2);
}

/**
 * The screens of a game from its page snapshots (the game frame and any
 * frame inside it), and one warning that lists those built from the kit's
 * plain elements.
 */
export function plainReport(snapshots, page = "docs/games/interface.md") {
    const screens = snapshots.flatMap(menuScreens);
    const plain = screens.filter((screen) => screen.plain);
    const warnings = plain.length
        ? [
              {
                  code: "UI_PLAIN",
                  message: `${plain.length} of ${
                      screens.length
                  } menu screen(s) are built from the UI kit's plain elements (${PLAIN_CLASSES.join(
                      ", "
                  )}): ${plain
                      .map((s) => s.name)
                      .join(
                          ", "
                      )}. That look is Oncyber's own, plain on purpose, and right for a tool. A game's screens are drawn from its own world (${page})`,
              },
          ]
        : [];
    return { screens, warnings };
}

/** Colours that are anyone's: white and black, however they are written. */
const ANYONES = new Set(["#ffffff", "#000000"]);
/** `#abc` and `#abcd` written out, in lower case, so one colour is one name. */
const longHex = (hex) => {
    const digits = hex.slice(1).toLowerCase();
    return `#${
        digits.length <= 4
            ? [...digits].map((digit) => digit + digit).join("")
            : digits
    }`;
};

/** The colours a look names: every hex colour in its styles, but white and black. */
export function palette(styles) {
    const colours = new Set();
    for (const [hex] of String(styles ?? "").matchAll(
        /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/gi
    ))
        if (!ANYONES.has(longHex(hex).slice(0, 7))) colours.add(longHex(hex));
    return colours;
}

/** Families every machine has: naming one is not choosing a typeface. */
const GENERIC =
    /^(?:serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+|inherit|initial|unset|-apple-system|blinkmacsystemfont|arial|helvetica|helvetica neue|segoe ui|roboto|times new roman|georgia|courier new|verdana|tahoma)$/i;

/**
 * The typeface a look is set in: the first family its styles name that is
 * not a system one (`--font: "Fredoka", ui-rounded, …` gives `Fredoka`).
 */
export function typeface(styles) {
    for (const [, list] of String(styles ?? "")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .matchAll(
            /(?:^|[\s;{])(?:--[\w-]*font[\w-]*|font-family)\s*:([^;}]+)/g
        ))
        for (const family of list.split(",")) {
            const name = family
                .trim()
                .replace(/^var\(.*$/, "")
                .replace(/^["']|["']$/g, "");
            if (name && !GENERIC.test(name)) return name;
        }
    return null;
}

/** The shapes a look draws: the outline of every path in its markup. */
export function shapes(markup) {
    const drawn = new Set();
    for (const [, double, single] of String(markup ?? "").matchAll(
        /<path\b[^>]*?\sd=(?:"([^"]+)"|'([^']+)')/g
    )) {
        const outline = (double ?? single).trim().replace(/\s+/g, " ");
        if (outline) drawn.add(outline);
    }
    return drawn;
}

const kept = (theirs, ours) => {
    let count = 0;
    for (const item of theirs) if (ours.has(item)) count++;
    return count;
};

/**
 * Which of the starter's three marks are still in a game: its palette
 * (more than half of its colours), its typeface, its icon (more than half
 * of the shapes it draws). `starter` and `game` are `{ styles, markup }`:
 * every stylesheet and the first page of each, and the code that draws
 * its art.
 */
export function starterMarks(starter, game) {
    const marks = [];
    const colours = palette(starter?.styles);
    const same = kept(colours, palette(game?.styles));
    if (colours.size && same * 2 > colours.size)
        marks.push({
            mark: "palette",
            detail: `${same} of its ${colours.size} colours`,
        });
    const face = typeface(starter?.styles);
    if (face && typeface(game?.styles) === face)
        marks.push({ mark: "typeface", detail: face });
    const drawn = shapes(starter?.markup);
    const redrawn = kept(drawn, shapes(game?.markup));
    if (drawn.size && redrawn * 2 > drawn.size)
        marks.push({
            mark: "icon",
            detail: `${redrawn} of the ${drawn.size} shapes it draws`,
        });
    return marks;
}

const listed = (parts) =>
    parts.length <= 1
        ? parts.join("")
        : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;

/**
 * The warning for a game that still wears the starter's look. Either side
 * may be missing (the check of the starter itself, or a game with no files
 * to read): then there is nothing to say.
 *
 * @param {string} [page] how the reader opens the interface page.
 */
export function starterReport(
    starter,
    game,
    page = "docs/games/interface.md",
    whose = "Lantern Tag's, drawn from a yard of lanterns at night"
) {
    if (!starter || !game) return { marks: null, warnings: [] };
    const marks = starterMarks(starter, game);
    return {
        marks: marks.map(({ mark }) => mark),
        warnings:
            marks.length >= STARTER_MARKS
                ? [
                      {
                          code: "UI_STARTER",
                          message: `The interface still wears the starter's look: its ${listed(
                              marks.map(
                                  ({ mark, detail }) => `${mark} (${detail})`
                              )
                          )}. That look is ${whose}. Draw this game's from its own world: its own colours, a typeface chosen for it, an icon that is a thing in it, and motion that fits it (${page})`,
                      },
                  ]
                : [],
    };
}

const text = (path) => (existsSync(path) ? readFileSync(path, "utf8") : "");
/** Every file under `folder` whose name matches, as one text. */
function gathered(folder, pattern) {
    if (!existsSync(folder)) return "";
    return readdirSync(folder, { withFileTypes: true, recursive: true })
        .filter((entry) => entry.isFile() && pattern.test(entry.name))
        .map((entry) => text(join(entry.parentPath ?? entry.path, entry.name)))
        .join("\n");
}

/**
 * What a game's look is read from: the first page and every stylesheet
 * under `src/` for its colours and typeface, the first page and the code
 * under `src/` for the art it draws. Null when the game has neither.
 */
export function lookOf(source) {
    if (!source || !existsSync(source)) return null;
    const page = text(join(source, "index.html"));
    const src = join(source, "src");
    const styles = [page, gathered(src, /\.css$/)].join("\n");
    const markup = [page, gathered(src, /\.(?:js|mjs|ts|html|svg)$/)].join(
        "\n"
    );
    return styles.trim() || markup.trim() ? { styles, markup } : null;
}

/**
 * Both warnings for one game. `page` is the check's page with the game
 * booted, `source` the game's folder, `sdk` the folder that holds
 * `games/` (the repository, or the package's copy of it), `guide` how the
 * reader opens the interface page.
 */
export async function scanInterface(page, { source, sdk, guide } = {}) {
    const snapshots = [];
    for (const frame of page.frames()) {
        if (frame === page.mainFrame()) continue;
        try {
            snapshots.push(await frame.evaluate(snapshotDom));
        } catch {
            // A frame that went away mid-check has nothing to report.
        }
    }
    const plain = plainReport(snapshots.filter(Boolean), guide);
    const starterFolder = sdk ? join(sdk, "games", STARTER) : "";
    // The starter itself is Lantern Tag: its look is its own.
    const isStarter =
        !starterFolder || !source || resolve(starterFolder) === resolve(source);
    // An experience starts from the starter with `oncyber new --experience`'s
    // layer on top (games/cli/starter/experience): its look is a starter's too.
    const layer = sdk
        ? [
              join(sdk, "games", "cli", "starter", "experience"),
              join(sdk, "..", "starter", "experience"),
          ].find((folder) => existsSync(folder))
        : null;
    const game = isStarter ? null : lookOf(source);
    const reports = isStarter
        ? []
        : [starterFolder, layer]
              .filter(Boolean)
              .map((folder) =>
                  starterReport(
                      lookOf(folder),
                      game,
                      guide,
                      folder === layer
                          ? "the starter experience's, drawn from a rooftop at sunset"
                          : undefined
                  )
              );
    const starter = reports.find((report) => report.warnings.length) ??
        reports[0] ?? { marks: null, warnings: [] };
    return {
        screens: plain.screens,
        starter: starter.marks,
        warnings: [...starter.warnings, ...plain.warnings],
    };
}
