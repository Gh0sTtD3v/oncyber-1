// The command line: `oncyber <command> [arguments] [--flags]`.

/** What `--site` says on every command that talks to a site. */
const SITE_HELP =
    "the site this command talks to: beta, oncyber, local or a URL (default: the game's package.json, then the last sign-in)";

/**
 * Each command: its arguments, the flags it takes (true = with a value),
 * what it does in a sentence or two (`about`), and what each flag does
 * (`help`), for `oncyber <command> --help`.
 */
export const COMMANDS = {
    new: {
        usage: 'new <id> [--name "Name"] [--site <site>]',
        about: "Writes a working starter game into ./<id>: a small, complete game that passes the check as created. The id is 3 to 32 lowercase letters, digits or dashes.",
        min: 1,
        max: 1,
        flags: { name: true, site: true },
        help: {
            name: "the title visitors read (default: the id)",
            site: "the site the game's commands talk to, written into its package.json (default: beta, the games beta site)",
        },
    },
    dev: {
        usage: "dev [-- <vite arguments>]",
        about: "The game alone, on a local port (npm run dev). What follows -- goes to Vite.",
        max: 0,
        rest: true,
        flags: {},
    },
    build: {
        usage: "build",
        about: "Builds the game to ./dist (npm run build).",
        max: 0,
        flags: {},
    },
    check: {
        usage: "check [--only <stages>] [--no-build] [--video] [--headed]",
        about: "Builds, then runs the checks a published game is held to, in a real browser: about 90 s. It names each stage as it ends; findings come last, with the page that holds each rule. Exits 0 when the game passes. The report is .oncyber/check.json, the screenshots are in .check/.",
        max: 0,
        flags: {
            "no-build": false,
            only: true,
            video: false,
            headed: false,
            thumbnail: false,
        },
        help: {
            only: "these stages alone, in seconds, to try a fix: --only party,keys (a failed check names them). Not a whole check",
            "no-build": "check ./dist as it is",
            video: "record the bot's run to .check/bot.webm",
            headed: "show the browser, one stage at a time",
        },
        more: "good-game",
    },
    look: {
        usage: "look <file> [export] [--args <json>] [--part <name>] [--span <metres>] [--paper dark] [--own-light] [--json]",
        about: "Draws one thing the game makes, alone: six views on one sheet, a visitor beside it for scale, and what it measures of it (size, where it stands, triangles, draw calls, textures, faces seen from behind). About 2 s. <file> is a module of the game, whose export is called and what it returns drawn, or a model file (.glb, .gltf, .vrm). The sheet is .oncyber/look/<name>.png.",
        min: 1,
        max: 2,
        flags: {
            args: true,
            part: true,
            span: true,
            paper: true,
            "own-light": false,
            json: false,
        },
        help: {
            args: 'what to call the export with, as JSON: --args "[1.75]"',
            part: "one part of it alone, by its `.name`",
            span: "frame this many metres around its origin: the yard, not the fields beyond it",
            paper: "dark draws it as at night, where a glow reads (default: light)",
            "own-light": "light it by the lights it carries, not the studio's",
            json: "what was measured, as JSON",
        },
        more: "shapes",
    },
    login: {
        usage: "login [--code [code]] [--site <site>]",
        about: "Signs in to the site and saves a token for it on this machine. Opens a browser and waits.",
        max: 1,
        flags: { code: false, site: true },
        help: {
            code: "where no browser can reach this terminal (a cloud agent, SSH): `--code` prints a link to give a person and exits; `--code <code>` finishes with the code they bring back",
            site: SITE_HELP,
        },
        more: "publishing",
    },
    logout: {
        usage: "logout [--all] [--site <site>]",
        about: "Forgets the saved login for the site this command talks to.",
        max: 0,
        flags: { all: false, site: true },
        help: { all: "forget every site's login", site: SITE_HELP },
    },
    publish: {
        usage: "publish [--fresh] [--video] [--headed] [--site <site>]",
        about: "Builds, checks and, when the check passes, uploads the game; prints its link. Right after a passing check with no source changed, it sends that build as it is. The game is unlisted: it runs at its link.",
        max: 0,
        flags: { fresh: false, video: false, headed: false, site: true },
        help: {
            fresh: "always build and check again",
            video: "record the bot's run to .check/bot.webm",
            headed: "show the check's browser",
            site: SITE_HELP,
        },
        more: "publishing",
    },
    live: {
        usage: 'live [--once] [--note "what changed"] [--wait <seconds>] [--site <site>]',
        about: "Sends the game's source to its open <site>/games/<id>?live page as a draft on every save; the page swaps it in without reloading. Says how each draft went in the page: running, or rolled back with the error and the place in your source. The game must be published once.",
        max: 0,
        flags: { once: false, note: true, wait: true, site: true },
        help: {
            once: "send one draft and wait for the page: exits 0 when it runs, 1 when it was rolled back, 2 when no page answered",
            note: "what changed, for the person watching (default: the last commit's subject)",
            wait: "how long to wait for the page's answer (default 30)",
            site: SITE_HELP,
        },
        more: "live",
    },
    games: {
        usage: "games [--json] [--site <site>]",
        about: "What this account has published: id, title, status, release, date, link.",
        max: 0,
        flags: { json: false, site: true },
        help: { json: "as JSON", site: SITE_HELP },
    },
    unpublish: {
        usage: "unpublish <id> [--site <site>]",
        about: "Takes a game down. The id stays yours.",
        min: 1,
        max: 1,
        flags: { site: true },
        help: { site: SITE_HELP },
    },
    health: {
        usage: "health [id] [--json] [--site <site>]",
        about: "How a published game starts and runs for real visitors, by device, with what to fix. Exits 1 while the release on show has something to fix.",
        max: 1,
        flags: { json: false, site: true },
        help: { json: "as JSON", site: SITE_HELP },
        more: "field-health",
    },
    link: {
        usage: "link <id> <slug> | link <id> --clear",
        about: "Gives a published game the address /<slug> beside /games/<id>, when the name is free.",
        min: 1,
        max: 2,
        flags: { clear: false, site: true },
        help: { clear: "give the address up", site: SITE_HELP },
    },
    docs: {
        usage: "docs [topic] [--list]",
        about: "Prints the guide to building a game, or one page of it by name: `docs party`.",
        max: 1,
        flags: { list: false },
        help: { list: "the pages, by name" },
    },
};

/** Commands that reach no site: `--site` on them is taken and ignored. */
const NO_SITE = ["dev", "build", "check", "look", "docs"];

/**
 * A mistake in the command line. `command` is the command it was made on,
 * when that much was understood: what to say next depends on it.
 */
export class UsageError extends Error {
    constructor(message, command) {
        super(message);
        this.command = command;
    }
}

/** How many single-letter edits turn `a` into `b`. */
function distance(a, b) {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const next = [i];
        for (let j = 1; j <= b.length; j++)
            next[j] = Math.min(
                row[j] + 1,
                next[j - 1] + 1,
                row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
            );
        row = next;
    }
    return row[b.length];
}

/** The one of `names` a typing slip most likely meant, or null. */
export function nearest(word, names) {
    const [best] = names
        .map((name) => ({ name, far: distance(word, name) }))
        .filter(({ name, far }) => far <= Math.max(1, name.length / 3))
        .sort((a, b) => a.far - b.far);
    return best?.name ?? null;
}

/** What a flag's value is called in a command's help, when not its name. */
const VALUE = {
    only: "stages",
    wait: "seconds",
    note: "words",
    args: "json",
    part: "name",
    span: "metres",
    paper: "light|dark",
};

/** One command's own help: what it does, how it is typed, its flags. */
export function commandHelp(command) {
    const spec = COMMANDS[command];
    const flags = Object.entries(spec.help ?? {}).map(([name, about]) => [
        `--${name}${spec.flags[name] ? ` <${VALUE[name] ?? name}>` : ""}`,
        about,
    ]);
    // The widest flag sets the column, so every line says what its flag
    // does from the same place.
    const wide = Math.max(18, ...flags.map(([flag]) => flag.length));
    return [
        `npx oncyber ${spec.usage}`,
        "",
        spec.about,
        ...(flags.length
            ? ["", ...flags.map(([f, about]) => `  ${f.padEnd(wide)} ${about}`)]
            : []),
        ...(spec.more ? ["", `More: \`npx oncyber docs ${spec.more}\``] : []),
        "",
    ].join("\n");
}

/** What follows a mistake's own line: enough to type it right. */
export function usageHint(error) {
    const spec = error.command ? COMMANDS[error.command] : null;
    if (!spec)
        return `Commands: ${Object.keys(COMMANDS).join(
            ", "
        )}. \`npx oncyber --help\` says what each does.`;
    return [
        `usage: npx oncyber ${spec.usage}`,
        `\`npx oncyber ${error.command} --help\` says what each part does.`,
    ].join("\n");
}

/**
 * @param {string[]} argv the arguments after `oncyber`
 * @returns {{ command: string, args: string[], flags: Record<string, string | true>, rest: string[] }}
 *   `rest` is everything after a bare `--`. `command` is "help" or
 *   "version" for those flags, wherever they are; "help" carries the
 *   command it was asked about in `args`, when it names one.
 */
export function parseArgs(argv) {
    const split = argv.indexOf("--");
    const own = split < 0 ? argv : argv.slice(0, split);
    const rest = split < 0 ? [] : argv.slice(split + 1);
    if (own.includes("--version") || own[0] === "-v")
        return { command: "version", args: [], flags: {}, rest };
    if (
        !own.length ||
        own.includes("--help") ||
        own.includes("-h") ||
        own[0] === "help"
    ) {
        const about = own.find((word) => Object.hasOwn(COMMANDS, word));
        return { command: "help", args: about ? [about] : [], flags: {}, rest };
    }
    const [command, ...words] = own;
    const spec = Object.hasOwn(COMMANDS, command) ? COMMANDS[command] : null;
    if (!spec) {
        const meant = nearest(command, Object.keys(COMMANDS));
        throw new UsageError(
            `unknown command: ${command}${
                meant ? `. Did you mean \`${meant}\`?` : ""
            }`
        );
    }
    const args = [];
    const flags = {};
    for (let i = 0; i < words.length; i++) {
        const word = words[i];
        if (!word.startsWith("--")) {
            args.push(word);
            continue;
        }
        const [name, inline] = word.slice(2).split(/=(.*)/s);
        // A command that reaches no site takes --site and does nothing
        // with it, so one habit works on every command.
        const ignored = name === "site" && NO_SITE.includes(command);
        if (!ignored && !Object.hasOwn(spec.flags, name)) {
            const meant = nearest(name, Object.keys(spec.flags));
            throw new UsageError(
                `oncyber ${command} has no --${name}${
                    meant ? `. Did you mean --${meant}?` : ""
                }`,
                command
            );
        }
        if (!ignored && !spec.flags[name]) {
            if (inline !== undefined)
                throw new UsageError(`--${name} takes no value`, command);
            flags[name] = true;
            continue;
        }
        const value = inline ?? words[++i];
        if (
            value === undefined ||
            (inline === undefined && value.startsWith("--"))
        )
            throw new UsageError(`--${name} needs a value`, command);
        if (!ignored) flags[name] = value;
    }
    if (
        args.length < (spec.min ?? 0) ||
        args.length > spec.max ||
        (rest.length && !spec.rest)
    )
        throw new UsageError(
            args.length > spec.max
                ? `oncyber ${command} takes ${
                      spec.max
                          ? `at most ${spec.max} argument${
                                spec.max > 1 ? "s" : ""
                            }`
                          : "no arguments"
                  }, and got: ${args.join(" ")}`
                : rest.length && !spec.rest
                ? `oncyber ${command} takes nothing after --`
                : `oncyber ${command} needs ${spec.usage
                      .split(" ")
                      .filter((part) => /^<.*>$/.test(part))
                      .slice(args.length, spec.min)
                      .join(" ")}`,
            command
        );
    return { command, args, flags, rest };
}

export const HELP = `oncyber: build a game for Oncyber

  oncyber new <id> [--name "Name"]   a working starter game in ./<id>
  oncyber dev                        in a game folder: the game alone, on a local port
  oncyber build                      build the game to ./dist
  oncyber check [--video]            build, then the checks a published game is
                                     held to (--no-build checks ./dist as it is).
                                     It names each stage as it ends, about 90 s
  oncyber check --only <stages>      a few stages alone, in seconds, to try a
                                     fix: party, keys, devices, ... (a failed
                                     check says which). Not a whole check
  oncyber look <file> [export]       one thing the game draws, alone: six views
                                     on one sheet and its numbers, in seconds
                                     (a module's export, or a .glb / .vrm)
  oncyber login                      sign in with the browser; saves a token
  oncyber login --code [code]        sign in where no browser can reach this
                                     terminal (a cloud agent, SSH): prints a
                                     link, then takes the code it shows
  oncyber publish                    build, check, upload; prints the game's link
  oncyber live [--note "..."]        your drafts into your open game page as you
                                     save, without publishing. --once sends one,
                                     waits for the page and says if it runs
  oncyber games                      what this account has published
  oncyber unpublish <id>             take a game down
  oncyber health [id]                how a published game starts and runs for real
                                     visitors, by device, and what that asks for
  oncyber link <id> <slug>           give a published game the address /<slug>
  oncyber link <id> --clear          give that address up; /games/<id> stays
  oncyber docs [topic]               the guide to building a game, or one page (--list)
  oncyber logout [--all]             forget the saved login for this site (or all)

Run it as \`npx oncyber <command>\` in a game's folder (or \`oncyber\` where it
is installed globally). \`npx oncyber <command> --help\` says what one
command does and what each of its flags is for.

The site a command talks to is, first of: --site <url|name>;
ONCYBER_BASE_URL; "oncyber": { "site": ... } in the game's package.json
(\`oncyber new\` writes "beta", the games beta site); the site of the last
sign-in; https://oncyber.io. Names: beta, oncyber, local. Each site keeps
its own login.

Environment:
  ONCYBER_BASE_URL        the site: a URL, or beta, oncyber or local
  ONCYBER_SESSION_TOKEN   a session token, used in place of a saved login
  GAMES_CHECK_TIMEOUT_S   how long the check waits for the game (default 180;
                          set 600 or more on a machine with no GPU)
  GAMES_CHECK_JOBS        how many stages the check runs at once (default: one
                          fewer than the cores, at most 3)
  PW_CHANNEL=chrome       check in the installed Chrome instead of Chromium
`;
