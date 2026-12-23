import assert from "node:assert/strict";
import { test } from "node:test";
import {
    COMMANDS,
    HELP,
    UsageError,
    commandHelp,
    nearest,
    parseArgs,
    usageHint,
} from "../lib/args.mjs";

test("a command, its arguments and its flags", () => {
    assert.deepEqual(parseArgs(["new", "sky-run", "--name", "Sky Run"]), {
        command: "new",
        args: ["sky-run"],
        flags: { name: "Sky Run" },
        rest: [],
    });
    assert.deepEqual(parseArgs(["new", "--name=Sky Run", "sky-run"]).flags, {
        name: "Sky Run",
    });
    assert.deepEqual(parseArgs(["check", "--video", "--headed"]).flags, {
        video: true,
        headed: true,
    });
    assert.deepEqual(parseArgs(["unpublish", "sky-run"]).args, ["sky-run"]);
    assert.deepEqual(parseArgs(["link", "sky-run", "sky"]).args, [
        "sky-run",
        "sky",
    ]);
    assert.deepEqual(parseArgs(["link", "sky-run", "--clear"]).flags, {
        clear: true,
    });
    assert.deepEqual(parseArgs(["docs"]).args, []);
    assert.deepEqual(parseArgs(["docs", "party"]).args, ["party"]);
});

test("check --only names the stages to run alone; logout --all forgets every login", () => {
    assert.deepEqual(parseArgs(["check", "--only", "party,keys"]).flags, {
        only: "party,keys",
    });
    assert.deepEqual(
        parseArgs(["check", "--only=devices", "--no-build"]).flags,
        { only: "devices", "no-build": true }
    );
    assert.throws(() => parseArgs(["check", "--only"]), /--only needs a value/);
    assert.throws(
        () => parseArgs(["check", "--only", "--video"]),
        /--only needs a value/
    );
    assert.throws(
        () => parseArgs(["publish", "--only", "party"]),
        /oncyber publish has no --only/
    );
    assert.deepEqual(parseArgs(["logout", "--all"]).flags, { all: true });
    assert.deepEqual(parseArgs(["logout", "--site", "beta"]).flags, {
        site: "beta",
    });
    // The help names both.
    assert.match(HELP, /oncyber check --only <stages>/);
    assert.match(HELP, /oncyber logout \[--all\]/);
    assert.match(HELP, /npx oncyber <command>/);
});

test("look takes a file, an export and how to draw it", () => {
    assert.deepEqual(parseArgs(["look", "src/world.js"]), {
        command: "look",
        args: ["src/world.js"],
        flags: {},
        rest: [],
    });
    assert.deepEqual(
        parseArgs([
            "look",
            "src/world.js",
            "createLantern",
            "--args",
            '{ "level": 1 }',
            "--paper=dark",
            "--span",
            "30",
            "--part",
            "lamp",
            "--own-light",
            "--json",
        ]),
        {
            command: "look",
            args: ["src/world.js", "createLantern"],
            flags: {
                args: '{ "level": 1 }',
                paper: "dark",
                span: "30",
                part: "lamp",
                "own-light": true,
                json: true,
            },
            rest: [],
        }
    );
    // A negative number is a value, not a flag.
    assert.deepEqual(parseArgs(["look", "a.js", "--args", "-1"]).flags, {
        args: "-1",
    });
    assert.throws(() => parseArgs(["look"]), /oncyber look needs <file>/);
    assert.throws(
        () => parseArgs(["look", "a.js", "crate", "barrel"]),
        /oncyber look takes at most 2 arguments, and got: a\.js crate barrel/
    );
    assert.throws(
        () => parseArgs(["look", "a.js", "--spn", "3"]),
        /oncyber look has no --spn\. Did you mean --span\?/
    );
    // It reaches no site, so --site is taken and ignored, as on check.
    assert.deepEqual(parseArgs(["look", "a.js", "--site", "beta"]).flags, {});
    const help = commandHelp("look");
    assert.match(help, /^npx oncyber look <file> \[export\]/);
    assert.match(help, /--args <json> +what to call the export with/);
    assert.match(help, /--span <metres> +frame this many metres/);
    assert.match(help, /--paper <light\|dark> +dark draws it as at night/);
    // Every flag says what it does from the same column, whatever its width.
    const columns = help
        .split("\n")
        .filter((line) => line.startsWith("  --"))
        .map((line) => line.match(/^ {2}--\S+(?: <\S+>)? +/)[0].length);
    assert.equal(columns.length, 6);
    assert.deepEqual([...new Set(columns)], [23]);
    assert.match(help, /More: `npx oncyber docs shapes`/);
});

test("what follows -- goes to the game's own dev server", () => {
    assert.deepEqual(parseArgs(["dev", "--", "--port", "5000"]), {
        command: "dev",
        args: [],
        flags: {},
        rest: ["--port", "5000"],
    });
    assert.throws(() => parseArgs(["build", "--", "x"]), UsageError);
});

test("help and version, wherever they are asked", () => {
    for (const argv of [
        [],
        ["help"],
        ["--help"],
        ["publish", "--help"],
        ["-h"],
    ])
        assert.equal(parseArgs(argv).command, "help");
    assert.equal(parseArgs(["--version"]).command, "version");
});

test("mistakes are usage errors, not guesses", () => {
    assert.throws(() => parseArgs(["frob"]), /unknown command: frob$/);
    assert.throws(() => parseArgs(["new"]), /oncyber new needs <id>/);
    assert.throws(
        () => parseArgs(["new", "a", "b"]),
        /oncyber new takes at most 1 argument, and got: a b/
    );
    assert.throws(
        () => parseArgs(["unpublish"]),
        /oncyber unpublish needs <id>/
    );
    assert.throws(() => parseArgs(["link"]), /oncyber link needs <id>/);
    assert.throws(() => parseArgs(["check", "--fast"]), /has no --fast$/);
    assert.throws(
        () => parseArgs(["new", "a", "--name"]),
        /--name needs a value/
    );
    assert.throws(
        () => parseArgs(["new", "a", "--name", "--video"]),
        /--name needs a value/
    );
    assert.throws(() => parseArgs(["check", "--video=1"]), /takes no value/);
    assert.throws(
        () => parseArgs(["publish", "extra"]),
        /oncyber publish takes no arguments, and got: extra/
    );
    assert.throws(
        () => parseArgs(["build", "--", "x"]),
        /oncyber build takes nothing after --/
    );
});

test("a slip of the keys is answered with the word it most likely meant", () => {
    assert.equal(nearest("publsh", Object.keys(COMMANDS)), "publish");
    assert.equal(nearest("chek", Object.keys(COMMANDS)), "check");
    assert.equal(nearest("frobnicate", Object.keys(COMMANDS)), null);
    assert.throws(
        () => parseArgs(["publsh"]),
        /unknown command: publsh\. Did you mean `publish`\?/
    );
    assert.throws(
        () => parseArgs(["check", "--vido"]),
        /oncyber check has no --vido\. Did you mean --video\?/
    );
    assert.throws(
        () => parseArgs(["live", "--notes", "x"]),
        /Did you mean --note\?/
    );
});

test("after a mistake: that command's usage, never the whole help", () => {
    const mistake = (argv) => {
        try {
            parseArgs(argv);
        } catch (error) {
            assert.ok(error instanceof UsageError);
            return usageHint(error);
        }
        assert.fail(`${argv.join(" ")} was taken`);
    };
    assert.equal(
        mistake(["check", "--fast"]),
        [
            "usage: npx oncyber check [--only <stages>] [--no-build] [--video] [--headed] | check --portability",
            "`npx oncyber check --help` says what each part does.",
        ].join("\n")
    );
    // Not even the command was understood: the commands, in a line.
    const unknown = mistake(["frob"]);
    assert.equal(unknown.split("\n").length, 1);
    for (const command of Object.keys(COMMANDS))
        assert.ok(unknown.includes(command), command);
    assert.match(unknown, /`npx oncyber --help` says what each does/);
});

test("--help after a command is that command's help", () => {
    assert.deepEqual(parseArgs(["live", "--help"]).args, ["live"]);
    assert.deepEqual(parseArgs(["help", "check"]).args, ["check"]);
    assert.deepEqual(parseArgs(["--help"]).args, []);
    const live = commandHelp("live");
    assert.match(live, /^npx oncyber live \[--once\]/);
    assert.match(live, /--once +send one draft and wait for the page/);
    assert.match(live, /--wait <seconds> +how long to wait/);
    assert.match(live, /More: `npx oncyber docs live`/);
    // Every command says what it does, and every flag it shows is one it takes.
    for (const [name, spec] of Object.entries(COMMANDS)) {
        assert.ok(spec.about?.length > 20, name);
        for (const flag of Object.keys(spec.help ?? {}))
            assert.ok(Object.hasOwn(spec.flags, flag), `${name} --${flag}`);
        // And every flag it takes is said, but the one the check keeps to itself.
        for (const flag of Object.keys(spec.flags))
            assert.ok(
                flag === "thumbnail" || spec.help?.[flag],
                `${name} --${flag} is not explained`
            );
    }
});

test("--site is taken on every command, and ignored where no site is reached", () => {
    assert.deepEqual(parseArgs(["check", "--site", "beta"]).flags, {});
    assert.deepEqual(parseArgs(["dev", "--site=local"]).flags, {});
    assert.deepEqual(parseArgs(["docs", "party", "--site", "beta"]).args, [
        "party",
    ]);
    assert.throws(() => parseArgs(["check", "--site"]), /--site needs a value/);
    // A new game is told its site.
    assert.deepEqual(parseArgs(["new", "sky-run", "--site", "local"]).flags, {
        site: "local",
    });
});

test("the help names every command", () => {
    for (const command of Object.keys(COMMANDS))
        assert.match(HELP, new RegExp(`oncyber ${command}\\b`), command);
    for (const variable of ["ONCYBER_BASE_URL", "ONCYBER_SESSION_TOKEN"])
        assert.ok(HELP.includes(variable), variable);
});
