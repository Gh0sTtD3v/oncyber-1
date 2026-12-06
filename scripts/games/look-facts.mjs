// What `oncyber look` says about one thing a game draws: which export of a
// module to look at, how its numbers read as lines, and which of them are
// probably mistakes. It imports nothing: the page that draws the thing
// (look-page.js) and the command that prints (look.mjs) both load this file.
//
// The rule for every line here is the one the checks follow: a number that
// was measured, said plainly. Whether the thing looks right is for whoever
// opens the picture.

/** A visitor's avatar, in metres (the avatar kit's default height). */
export const VISITOR = 1.75;
/** The triangles a phone's whole frame can carry (scene-profile.mjs). */
export const PHONE_TRIANGLES = 100_000;
/** A view where this much of the thing is seen from behind is a fault. */
export const BEHIND_SHARE = 0.02;
/** As many meshes of one geometry and material as make instancing worth it. */
export const REPEATS = 20;
/** A material this metallic shows mostly what is around it. */
export const METAL = 0.5;
/** More groups of parts standing apart than this is a scene, said once. */
export const APART_TOLD = 3;

/** Names a function's result usually keeps its Object3D under. */
export const HOLDERS = [
    "root",
    "group",
    "object",
    "mesh",
    "scene",
    "model",
    "object3d",
];

/** Model files the command opens as they are. */
export const MODEL_FILE = /\.(glb|gltf|vrm)$/i;
/** Modules it imports. */
export const MODULE_FILE = /\.(m?js|jsx|m?ts|tsx)$/i;

const list = (names) =>
    names.length <= 1
        ? names.join("")
        : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/**
 * Which export of a module to look at: the one asked for, else the default,
 * else the only one that can be looked at.
 *
 * @param {object} module
 * @param {string[]} module.names every export
 * @param {string[]} module.usable the functions and Object3Ds among them
 * @param {string} [module.asked] the name on the command line
 * @param {string} module.file the module, as typed
 * @param {string} module.command how the command is typed, up to the file
 * @returns {{ name: string } | { problem: string }}
 */
export function pickExport({ names, usable, asked, file, command }) {
    const again = (name) => `\`${command} ${file} ${name}\``;
    if (asked) {
        if (usable.includes(asked)) return { name: asked };
        if (names.includes(asked))
            return {
                problem: `${file} exports ${asked}, which is neither a function nor a three.js object, so there is nothing to draw. It can look at ${
                    usable.length ? list(usable) : "nothing else in this file"
                }.`,
            };
        return {
            problem: `${file} has no export named ${asked}. ${
                usable.length
                    ? `It exports ${list(usable)}: ${again(usable[0])}.`
                    : "It exports no function and no three.js object."
            }`,
        };
    }
    if (usable.includes("default")) return { name: "default" };
    if (usable.length === 1) return { name: usable[0] };
    if (!usable.length)
        return {
            problem: `${file} exports no function and no three.js object, so there is nothing to draw. Export a function that returns the thing: \`export function crate() { ...; return group; }\`.`,
        };
    return {
        problem: `${file} exports ${list(
            usable
        )}. Name the one to look at: ${again(usable[0])}.`,
    };
}

/** What a value is, in a word or two, for a message. */
function kind(value) {
    if (value === null) return "null";
    if (value === undefined) return "nothing (undefined)";
    if (Array.isArray(value)) return `a list of ${value.length}`;
    if (typeof value === "object") {
        const keys = Object.keys(value);
        return keys.length
            ? `an object with ${list(keys.slice(0, 6))}`
            : "an empty object";
    }
    return `a ${typeof value}`;
}

/**
 * The three.js object in what an export gave: itself, a list of them, or
 * the one kept under a usual name (`{ root }`, `{ group }`, a loaded
 * model's `{ scene }`).
 *
 * @returns {{ object: any, under: string } | { objects: any[] } | { problem: string }}
 */
export function pickObject(value) {
    if (value?.isObject3D) return { object: value, under: "" };
    if (
        Array.isArray(value) &&
        value.length &&
        value.every((one) => one?.isObject3D)
    )
        return { objects: value };
    if (value && typeof value === "object" && !Array.isArray(value)) {
        for (const key of HOLDERS)
            if (value[key]?.isObject3D)
                return { object: value[key], under: key };
        const found = Object.keys(value).filter(
            (key) => value[key]?.isObject3D
        );
        if (found.length === 1)
            return { object: value[found[0]], under: found[0] };
        if (found.length > 1)
            return {
                problem: `it gave an object holding ${
                    found.length
                } three.js objects (${list(
                    found
                )}) and none under a usual name (${list(
                    HOLDERS.slice(0, 4)
                )}). Return the one to draw, or keep it under \`root\`.`,
            };
    }
    return {
        problem: `it gave ${kind(
            value
        )}, not a three.js object. Return the Group or Mesh to draw, or an object that keeps it under \`root\`.`,
    };
}

/**
 * The arguments `--args` names, as a list: JSON, where one value alone
 * stands for a list of one (`--args 1.75`).
 *
 * @returns {{ args: unknown[] } | { problem: string }}
 */
export function parseCallArgs(text) {
    if (text === undefined || text === null || text === "") return { args: [] };
    try {
        const value = JSON.parse(text);
        return { args: Array.isArray(value) ? value : [value] };
    } catch {
        return {
            problem: `--args is JSON: the function's arguments as a list, or its one argument alone, as in --args "[1.75, 2]" or --args '{ "lit": true }'.${
                /[{,]\s*[A-Za-z_$][\w$]*\s*:/.test(text)
                    ? " JSON wants each key in double quotes."
                    : ""
            } Got: ${text}`,
        };
    }
}

/** The most grid squares across a picture: more is a mesh, not a scale. */
export const GRID_SQUARES = 24;

/**
 * The side of one grid square, in metres, for a picture this many metres
 * wide: the smallest of 1 mm, 5 mm, 1 cm, 5 cm, 10 cm, 50 cm, 1 m, 5 m, ...
 * that puts no more than GRID_SQUARES across it.
 */
export function gridStep(span) {
    if (!(span > 0) || !Number.isFinite(span)) return 1;
    for (let power = -3; power <= 5; power++)
        for (const unit of [1, 5]) {
            const step = unit * 10 ** power;
            if (span / step <= GRID_SQUARES) return Number(step.toPrecision(1));
        }
    return 500_000;
}

/** Every how many lines the grid draws a stronger one: on the next 1, 10, 100. */
export const gridStrong = (step) =>
    String(step.toExponential()).startsWith("5") ? 2 : 10;

/** A file name from an export's or a part's name. */
export const fileName = (name) =>
    String(name)
        .replace(/[^A-Za-z0-9._-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 60) || "thing";

const round = (value, digits = 2) => Number(Number(value).toFixed(digits));
/** A length as it is said: 0.68 m, 46 m, and a bead's 0.005 m. */
export function metres(value) {
    const size = Math.abs(value);
    const digits = size >= 100 ? 0 : size >= 0.1 ? 2 : 3;
    const said =
        size > 0 && size < 0.001
            ? Number(Number(value).toPrecision(1))
            : round(value, digits);
    return `${said.toLocaleString("en-US", { maximumFractionDigits: 6 })} m`;
}
/** Bytes as they are said: 2.75 MiB, 85 KiB. */
export function bytes(value) {
    const mib = value / 1048576;
    if (mib >= 0.1) return `${round(mib, mib >= 10 ? 1 : 2)} MiB`;
    return value >= 1024 ? `${Math.round(value / 1024)} KiB` : `${value} bytes`;
}
const count = (value, one, many = `${one}s`) =>
    `${Number(value).toLocaleString("en-US")} ${value === 1 ? one : many}`;
const percent = (share) =>
    share < 0.001
        ? "under 0.1%"
        : `${round(share * 100, share < 0.1 ? 1 : 0)}%`;

/** `axis` and which way, for a middle that is off the origin. */
function offMiddle(centre, size) {
    const parts = [];
    for (const [axis, at, across] of [
        ["x", centre[0], size[0]],
        ["z", centre[2], size[2]],
    ])
        if (Math.abs(at) > Math.max(0.01, across * 0.02))
            parts.push(
                `${metres(Math.abs(at))} to ${at > 0 ? "+" : "-"}${axis}`
            );
    return parts;
}

/** Where its lowest point is against y = 0, where the ground is. */
export function standing(min, size) {
    const low = min[1];
    // A hundredth of its height, between 5 mm and 5 cm, is on the ground.
    const near = Math.min(0.05, Math.max(0.005, size[1] * 0.01));
    if (Math.abs(low) <= near)
        return "on the ground (its lowest point is at y = 0)";
    return low > 0
        ? `its lowest point is ${metres(
              low
          )} above y = 0: placed on the ground it floats that high`
        : `${metres(
              -low
          )} of it is below y = 0: placed on the ground that much is under it`;
}

/** How many files, or errors, a sentence names before it counts the rest. */
const TOLD = 3;

/**
 * What will draw wrong, as sentences. Each is a number that was measured:
 * a part that cannot be drawn, a file that did not come, an error it
 * logged, a hole that will show, more than a phone can carry.
 */
export function faults(facts) {
    const found = [];
    for (const { name } of facts.broken ?? [])
        found.push(
            `${name} has positions that are not numbers (NaN), so it cannot be drawn.`
        );
    const missing = facts.missing ?? [];
    if (missing.length)
        found.push(
            `${count(
                missing.length,
                "file"
            )} it asked for did not come: ${missing
                .slice(0, TOLD)
                .map(({ url, why }) => `${url} (${why})`)
                .join(", ")}${
                missing.length > TOLD
                    ? `, and ${missing.length - TOLD} more`
                    : ""
            }. What ${
                missing.length === 1 ? "it carries" : "they carry"
            } is not in the picture.`
        );
    const logged = facts.logged ?? [];
    if (logged.length)
        found.push(
            `${count(logged.length, "error")} ${
                logged.length === 1 ? "was" : "were"
            } logged while it was made: ${logged.slice(0, TOLD).join(" | ")}${
                logged.length > TOLD
                    ? ` | and ${logged.length - TOLD} more`
                    : ""
            }`
        );
    const behind = (facts.behind ?? []).filter(
        ({ share }) => share >= BEHIND_SHARE
    );
    if (behind.length) {
        const worst = Math.max(...behind.map(({ share }) => share));
        found.push(
            `in the ${list(behind.map(({ view }) => view))} view${
                behind.length === 1 ? "" : "s"
            }, ${behind.length === 1 ? "" : "up to "}${percent(
                worst
            )} of it is the back of one-sided faces${
                facts.behindParts?.length
                    ? ` (${facts.behindParts.join(", ")})`
                    : ""
            }. A game draws nothing there, so a solid thing shows a hole: turn those faces round, close the shape, or give that material \`side: THREE.DoubleSide\`. (A room made to be seen from inside reads the same from outside, and is right.)`
        );
    }
    if (facts.triangles > PHONE_TRIANGLES)
        found.push(
            `it alone is more than a phone's whole frame should draw (${PHONE_TRIANGLES.toLocaleString(
                "en-US"
            )} triangles).`
        );
    return found;
}

/**
 * What is worth knowing: each a fact that is right in one thing and a
 * mistake in another, with which is which.
 */
export function notes(facts) {
    const said = [];
    if (facts.framed)
        said.push(
            `the picture frames ${metres(
                facts.framed.span
            )} around its origin; all of it is ${metres(
                facts.framed.whole[0]
            )} wide and ${metres(facts.framed.whole[2])} deep.`
        );
    const cards = (facts.cards?.views ?? []).filter(
        ({ share }) => share >= BEHIND_SHARE
    );
    if (cards.length)
        said.push(
            `in the ${list(cards.map(({ view }) => view))} view${
                cards.length === 1 ? "" : "s"
            } its flat one-sided parts${
                facts.cards.parts?.length
                    ? ` (${facts.cards.parts.join(", ")})`
                    : ""
            } are seen from behind, where they are not drawn: right for a backdrop or a decal, a hole in a sign or a wall.`
        );
    const apart = facts.apart;
    if (apart?.groups > APART_TOLD)
        said.push(
            `${
                apart.groups
            } parts or groups of parts touch no other part, by ${metres(
                apart.gaps[0]
            )} to ${metres(
                apart.gaps[1]
            )}: right for a scene of separate things, gaps in a thing that should be one piece.`
        );
    else
        for (const { name, parts, nearest, gap } of apart?.found ?? [])
            said.push(
                `${name} touch${
                    parts > 1 ? "" : "es"
                } no other part: the nearest, ${nearest}, is ${metres(
                    gap
                )} away. Right for a part that floats, a gap in a thing that should be one piece.`
            );
    if (facts.metal)
        said.push(
            `${count(facts.metal, "material")} ${
                facts.metal === 1 ? "is" : "are"
            } metal (metalness ${METAL} or more) with no envMap. Metal shows what is around it: in a scene with no \`scene.environment\` it draws near black, as here.`
        );
    if (facts.glows && facts.paper !== "dark")
        said.push(
            `${count(facts.glows, "part")} add${
                facts.glows === 1 ? "s" : ""
            } light to what is behind (AdditiveBlending), which this light paper washes out: --paper dark draws it as at night.`
        );
    for (const { name, count: times } of facts.repeats ?? [])
        said.push(
            `${times} meshes share one geometry and one material (${name}): as one InstancedMesh they are 1 draw call, not ${times}.`
        );
    if (facts.lights && !facts.ownLight)
        said.push(
            `it carries ${count(
                facts.lights,
                "light"
            )} of its own, switched off for this picture (--own-light draws it by them instead).`
        );
    if (facts.hidden)
        said.push(
            `${count(facts.hidden, "part")} set invisible ${
                facts.hidden === 1 ? "is" : "are"
            } left out.`
        );
    return said;
}

/** A thing's textures, as the end of its materials line. */
function texturesLine(textures) {
    if (!textures?.count) return "; no textures";
    const empty = textures.empty ?? 0;
    const told = count(textures.count, "texture");
    if (empty >= textures.count)
        return `; ${told}, with no picture in ${empty === 1 ? "it" : "them"}`;
    return `; ${told}${
        empty ? ` (${empty} with no picture)` : ""
    }, the largest ${textures.largest.width} x ${
        textures.largest.height
    }, about ${bytes(textures.bytes)} on the card`;
}

/**
 * The lines the command prints for one look.
 *
 * @param {object} facts what look-page.js measured
 * @param {{ picture: string }} where the picture, as a path to open
 */
export function factLines(facts, { picture }) {
    const [wide, tall, deep] = facts.size;
    const centre = [0, 1, 2].map((i) => (facts.min[i] + facts.max[i]) / 2);
    const off = offMiddle(centre, facts.size);
    const drawn = [
        facts.meshes ? count(facts.meshes, "mesh", "meshes") : null,
        facts.lines ? count(facts.lines, "line") : null,
        facts.points ? count(facts.points, "point cloud") : null,
        facts.sprites ? count(facts.sprites, "sprite") : null,
    ].filter(Boolean);
    const lines = [
        `${facts.title}`,
        `  picture    ${picture}`,
        `             six views${
            facts.paper === "dark" ? " on dark paper" : ""
        }${
            facts.figure ? `; the orange figure is a ${VISITOR} m visitor` : ""
        }; grid squares are ${metres(
            facts.grid
        )}; the two boldest lines cross at its origin; the arrow points to its front (+z)`,
        `  size       ${metres(wide)} wide, ${metres(tall)} tall, ${metres(
            deep
        )} deep`,
        `  stands     ${standing(facts.min, facts.size)}`,
        `  origin     ${
            off.length
                ? `its middle is ${off.join(
                      " and "
                  )} of its origin, the point it is placed and turned by`
                : "under its middle"
        }`,
        `  triangles  ${facts.triangles.toLocaleString("en-US")} in ${
            drawn.join(", ") || "nothing"
        }, ${count(facts.drawCalls, "draw call")} (${percent(
            facts.triangles / PHONE_TRIANGLES
        )} of the ${PHONE_TRIANGLES.toLocaleString(
            "en-US"
        )} a phone's frame carries)`,
        `  materials  ${facts.materials}${texturesLine(facts.textures)}`,
    ];
    if (facts.file?.bytes)
        lines.push(
            `  file       ${bytes(facts.file.bytes)} to download${
                facts.file.files > 1 ? `, in ${facts.file.files} files` : ""
            }`
        );
    if (facts.heaviest?.length > 1 || facts.heaviest?.[0]?.detail)
        lines.push(
            `  heaviest   ${facts.heaviest
                .map(
                    (one, index) =>
                        `${one.count > 1 ? `${one.count} ` : ""}${one.name}${
                            one.detail ? ` (${one.detail})` : ""
                        }: ${one.triangles.toLocaleString("en-US")}${
                            index ? "" : " triangles"
                        }`
                )
                .join("; ")}`
        );
    const wrong = faults(facts);
    lines.push(
        wrong.length ? `  faults     ${wrong[0]}` : "  faults     none measured"
    );
    for (const one of wrong.slice(1)) lines.push(`             ${one}`);
    const said = notes(facts);
    if (said.length) lines.push(`  notes      ${said[0]}`);
    for (const one of said.slice(1)) lines.push(`             ${one}`);
    return lines;
}
