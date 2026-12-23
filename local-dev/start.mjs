#!/usr/bin/env node
// `pnpm dev:local`: the whole app on your machine with no Firebase account
// and no keys. Starts the Firebase emulators (auth, Firestore, Realtime
// Database, Storage) with sample spaces, the local lobby server when it is
// installed, and the Next.js dev server pointed at all of them.
//
//   pnpm dev:local            keep what you changed last time
//   pnpm dev:local --reset    start again from the fixtures
//   pnpm dev:local --no-lobby skip the lobby server

import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { connect } from "node:net";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ensureJava } from "./java.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const DATA = join(HERE, ".emulator-data");
const args = new Set(process.argv.slice(2));

// On Windows npm, npx and pnpm are .cmd scripts, which only start through a
// shell, and Ctrl+C reaches every process in the console at once, so the
// children are started and stopped differently there.
const WINDOWS = process.platform === "win32";

// Pinned so every contributor runs the same emulators.
const FIREBASE_TOOLS = "firebase-tools@15.34.2";
const PROJECT_ID = "demo-oncyber";
const HOSTS = {
    auth: "127.0.0.1:9099",
    firestore: "127.0.0.1:8085",
    database: "127.0.0.1:9000",
    storage: "127.0.0.1:9199",
};
const LOBBY = "127.0.0.1:2568";

const log = (msg) => console.log(`\x1b[36m[dev:local]\x1b[0m ${msg}`);

function waitForPort(hostPort, timeoutMs = 120_000) {
    const [host, port] = hostPort.split(":");
    const deadline = Date.now() + timeoutMs;
    return new Promise((resolve, reject) => {
        const attempt = () => {
            const socket = connect(Number(port), host);
            socket.once("connect", () => {
                socket.destroy();
                resolve();
            });
            socket.once("error", () => {
                socket.destroy();
                if (Date.now() > deadline)
                    reject(new Error(`nothing listening on ${hostPort}`));
                else setTimeout(attempt, 500);
            });
        };
        attempt();
    });
}

function waitForPortClosed(hostPort, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    const attempt = () =>
        waitForPort(hostPort, 0).then(
            () =>
                Date.now() > deadline
                    ? false
                    : new Promise((r) => setTimeout(r, 500)).then(attempt),
            () => true
        );
    return attempt();
}

/** One command line for cmd.exe, each argument quoted where it needs it. */
const winQuote = (arg) =>
    /[\s"&|<>^()%!]/.test(arg) ? `"${arg.replace(/"/g, '""')}"` : arg;
const commandLine = (cmd, cmdArgs) => [cmd, ...cmdArgs].map(winQuote).join(" ");

/** spawn(), but able to start npm, npx and pnpm on Windows. */
function start(cmd, cmdArgs, options = {}, sync = false) {
    if (!WINDOWS) return (sync ? spawnSync : spawn)(cmd, cmdArgs, options);
    return (sync ? spawnSync : spawn)(commandLine(cmd, cmdArgs), {
        ...options,
        shell: true,
        windowsHide: true,
    });
}

const children = [];
function run(name, cmd, cmdArgs, options = {}) {
    const child = start(cmd, cmdArgs, {
        // No stdin on Windows: none of these read it, and cmd.exe would stop
        // on Ctrl+C to ask "Terminate batch job (Y/N)?".
        stdio: WINDOWS ? ["ignore", "inherit", "inherit"] : "inherit",
        cwd: ROOT,
        // Own process group, so stop() reaches everything it starts (npx ->
        // firebase -> the Java emulators), not just the first process.
        detached: !WINDOWS,
        ...options,
    });
    child.on("exit", (code, signal) => {
        if (!stopping) {
            log(`${name} stopped (${signal || code}); shutting down.`);
            stop(code || 1);
        }
    });
    children.push({ name, child });
    return child;
}

const EMULATORS = "Firebase emulators";
const emulatorCli = (command, rest = []) => [
    "--yes",
    FIREBASE_TOOLS,
    command,
    "--project",
    PROJECT_ID,
    ...rest,
];

let stopping = false;
function stop(code = 0, { interrupted = false } = {}) {
    if (stopping) return;
    stopping = true;
    if (WINDOWS) return stopWindows(code, interrupted);
    // SIGINT lets the emulators save their data before they exit.
    for (const { child } of children) {
        if (child.exitCode != null) continue;
        try {
            process.kill(-child.pid, "SIGINT");
        } catch {
            child.kill("SIGINT");
        }
    }
    const exited = children.map(
        ({ child }) =>
            new Promise((resolve) =>
                child.exitCode != null ? resolve() : child.on("exit", resolve)
            )
    );
    Promise.race([
        Promise.all(exited),
        new Promise((resolve) => setTimeout(resolve, 20_000)),
    ]).then(() => process.exit(code));
}

// Windows has no process groups to signal. Ctrl+C already reached every
// child, so the emulators save their data and exit on their own; wait for
// them. When something else stopped the run, save the data through the
// emulators first, then end each child's whole process tree.
async function stopWindows(code, interrupted) {
    const ours = children.find(
        ({ name, child }) => name === EMULATORS && child.exitCode == null
    );
    const alive = () => children.filter(({ child }) => child.exitCode == null);
    const killTrees = (which = () => true) => {
        for (const { child } of alive().filter(({ child }) => which(child)))
            spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
                stdio: "ignore",
            });
    };

    if (ours && !interrupted) {
        log("saving the emulator data");
        const exportArgs = emulatorCli("emulators:export", [DATA, "--force"]);
        const saved = start(
            "npx",
            exportArgs,
            { cwd: HERE, stdio: "inherit" },
            true
        );
        if (saved.error || saved.signal || saved.status !== 0) {
            // Ending the emulators now would lose every change since the
            // last save, so stop the rest and leave them running to retry.
            const why =
                saved.error?.message ||
                (saved.signal
                    ? `signal ${saved.signal}`
                    : `exit ${saved.status}`);
            killTrees((child) => child !== ours.child);
            console.error(
                `\nSaving the emulator data failed (${why}), so the emulators` +
                    " are still running with your changes. Save them with:\n" +
                    `  ${commandLine("npx", exportArgs)}\n` +
                    leftoverHint()
            );
            process.exit(code || 1);
        }
    }
    if (!interrupted) killTrees();

    const exited = Promise.all(
        alive().map(({ child }) => new Promise((r) => child.on("exit", r)))
    );
    // cmd.exe can exit before the emulators it started, so wait for their
    // hub to close too.
    const closed = ours
        ? Promise.all(
              [HOSTS.firestore, HOSTS.database, HUB].map((h) =>
                  waitForPortClosed(h, 30_000)
              )
          ).then((all) => all.every(Boolean))
        : true;
    const done = await Promise.race([
        Promise.all([exited, closed]).then(([, c]) => c),
        new Promise((r) => setTimeout(() => r(false), 30_000)),
    ]);
    if (!done) {
        killTrees();
        if (ours) console.error(`\n${leftoverHint()}`);
    }
    process.exit(code);
}

// The emulator UI, hub, logging and its websocket, as firebase.json sets them.
const HUB = "127.0.0.1:4400";
const EMULATOR_PORTS = [
    ...Object.values(HOSTS).map((h) => h.split(":")[1]),
    "4000",
    "4400",
    "4500",
    "9150",
].join(",");

function leftoverHint() {
    const ports = EMULATOR_PORTS;
    return WINDOWS
        ? "If the emulators are still running, stop them from PowerShell with:\n" +
              `  Get-NetTCPConnection -State Listen -LocalPort ${ports} | % { Stop-Process -Force -Id $_.OwningProcess }\n`
        : `Stop them with:\n  lsof -ti tcp:${ports} | xargs kill\n`;
}

// A save goes to a firebase-export-* folder here and writes its metadata
// file last; then the CLI deletes .emulator-data and moves the folder into
// its place. So a folder without the metadata is a save cut off midway, and
// one with it is complete: the only copy if the run stopped between that
// delete and the move. Remove the first kind; restore or keep the second.
const EXPORT_METADATA = "firebase-export-metadata.json";
function recoverExports() {
    const complete = [];
    for (const name of readdirSync(HERE)) {
        if (!name.startsWith("firebase-export-")) continue;
        const dir = join(HERE, name);
        if (existsSync(join(dir, EXPORT_METADATA))) {
            complete.push({ dir, time: statSync(dir).mtimeMs });
            continue;
        }
        rmSync(dir, { recursive: true, force: true });
        log(`removed ${name}, an export a stopped run left unfinished`);
    }
    complete.sort((a, b) => b.time - a.time);
    if (complete.length && !existsSync(DATA) && !args.has("--reset")) {
        const { dir } = complete.shift();
        renameSync(dir, DATA);
        log(`restored your last save from ${dir}`);
    }
    for (const { dir } of complete)
        log(
            `kept ${dir}, a complete save that was never put in place. To use` +
                ` it, stop here and replace ${DATA} with it.`
        );
}

process.on("SIGINT", () => stop(0, { interrupted: true }));
process.on("SIGTERM", () => stop(0));

async function main() {
    // The emulators need Java 21+; find one or download a private copy.
    const javaDir = await ensureJava(log).catch((err) => {
        console.error(
            `\nThe Firebase emulators need Java 21 or newer, and ${err.message}.` +
                "\nInstall it and run again:" +
                "\n  macOS:  brew install openjdk@21" +
                "\n  Linux:  sudo apt install openjdk-21-jre-headless" +
                "\n  Other:  https://adoptium.net\n"
        );
        process.exit(1);
    });
    if (javaDir) process.env.PATH = `${javaDir}${delimiter}${process.env.PATH}`;

    if (args.has("--reset") && existsSync(DATA)) {
        rmSync(DATA, { recursive: true, force: true });
        log("cleared saved emulator data");
    }

    const listening = await Promise.all(
        Object.values(HOSTS).map((h) =>
            waitForPort(h, 0).then(
                () => true,
                () => false
            )
        )
    );
    if (listening.every(Boolean)) {
        log("Firebase emulators already running; using them");
    } else if (listening.some(Boolean)) {
        const taken = Object.values(HOSTS).filter((_, i) => listening[i]);
        console.error(
            `\nPorts ${taken.join(", ")} are in use, most likely by emulators` +
                ` left over from an earlier run. ${leftoverHint()}`
        );
        process.exit(1);
    } else {
        // Only when no emulator hub is up to be writing one: a second
        // launcher must not touch the save of another's emulators.
        const hubUp = await waitForPort(HUB, 0).then(
            () => true,
            () => false
        );
        if (!hubUp) recoverExports();

        const emulatorArgs = emulatorCli("emulators:start", [
            "--config",
            join(HERE, "firebase.json"),
            "--only",
            "auth,firestore,database,storage",
            "--export-on-exit",
            DATA,
        ]);
        if (existsSync(DATA)) emulatorArgs.push("--import", DATA);
        log("starting the Firebase emulators (the first run downloads them)");
        // cwd here so their debug logs land in local-dev/ (ignored by git).
        run(EMULATORS, "npx", emulatorArgs, { cwd: HERE });
        await Promise.all(Object.values(HOSTS).map((h) => waitForPort(h)));
    }

    process.env.FIRESTORE_EMULATOR_HOST = HOSTS.firestore;
    process.env.FIREBASE_AUTH_EMULATOR_HOST = HOSTS.auth;
    process.env.FIREBASE_DATABASE_EMULATOR_HOST = HOSTS.database;
    const { seed, isSeeded, DEMO_LOGIN } = await import("./seed.mjs");
    if (await isSeeded()) {
        log("using the data saved from your last run (--reset to start over)");
    } else {
        const n = await seed();
        log(
            `seeded ${n.exhibits} sample spaces, ${n.destinations} templates and ${n.users} demo users`
        );
    }

    const lobbySecret = "local-dev-lobby-identity-secret-not-for-production";
    if (!args.has("--no-lobby")) {
        // The lobby server is its own npm package; install it on first run.
        if (!existsSync(join(ROOT, "multiplayer/node_modules/ts-node"))) {
            log("installing the lobby server (first run only)");
            const install = start(
                "npm",
                ["--prefix", "multiplayer", "ci"],
                { cwd: ROOT, stdio: "inherit" },
                true
            );
            if (install.status !== 0) {
                throw new Error(
                    "npm --prefix multiplayer ci failed; rerun with --no-lobby to skip the lobby"
                );
            }
        }
        log("starting the local lobby server");
        run(
            "Lobby server",
            "npm",
            ["--prefix", "multiplayer", "run", "lobby:dev"],
            {
                env: { ...process.env, LOBBY_IDENTITY_SECRET: lobbySecret },
            }
        );
        await waitForPort(LOBBY);
    }

    // Every value the app reads for Firebase, set here so they win over
    // anything in frontend/.env.local (Next never overrides a set variable).
    const env = {
        ...process.env,
        NEXT_PUBLIC_API: "http://localhost:13000",
        NEXT_PUBLIC_FIREBASE_PROJECT_ID: PROJECT_ID,
        NEXT_PUBLIC_FIREBASE_API_KEY: "demo-api-key",
        NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: `${PROJECT_ID}.firebaseapp.com`,
        NEXT_PUBLIC_FIREBASE_APP_ID: "1:000000000000:web:demo",
        NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: `${PROJECT_ID}.appspot.com`,
        NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: "000000000000",
        NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID: "",
        NEXT_PUBLIC_FIREBASE_FUNCTIONS_URL: "",
        NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST: HOSTS.auth,
        NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST: HOSTS.firestore,
        NEXT_PUBLIC_FIREBASE_DATABASE_EMULATOR_HOST: HOSTS.database,
        FIREBASE_ADMIN_PROJECT_ID: PROJECT_ID,
        FIREBASE_ADMIN_PRIVATE_KEY: "",
        FIREBASE_ADMIN_CLIENT_EMAIL: "",
        FIREBASE_ADMIN_DATABASE_URL: `http://${HOSTS.database}?ns=${PROJECT_ID}-default-rtdb`,
        // The bucket published games can be kept in. Releases still go to
        // the local folder here unless GAMES_PUBLISHING_STORAGE=on is set
        // (docs/games/publishing.md).
        FIREBASE_STORAGE_EMULATOR_HOST: HOSTS.storage,
        SECRET_JWT_KEY:
            process.env.SECRET_JWT_KEY ||
            "local-dev-session-signing-key-not-for-production",
        // Signs signed-out drafts (Create a template without an account).
        ANON_EDIT_SECRET:
            process.env.ANON_EDIT_SECRET ||
            "local-dev-anon-draft-signing-key-not-for-production",
        LOBBY_IDENTITY_SECRET: lobbySecret,
        NEXT_PUBLIC_LOBBY_REGIONS: JSON.stringify([
            {
                id: "local",
                httpUrl: `http://${LOBBY}`,
                wsUrl: `ws://${LOBBY}`,
                protocol: 1,
            },
        ]),
        NEXT_PUBLIC_LOBBY_REGION: "local",
    };

    log("starting Next.js on http://localhost:13000");
    log(
        `sign in with Email > ${DEMO_LOGIN.email}; the emulator prints the sign-in link here. Data browser: http://127.0.0.1:4000`
    );
    run("Next.js", "pnpm", ["-C", "frontend", "dev"], { env });
}

main().catch((err) => {
    console.error(err);
    stop(1);
});
