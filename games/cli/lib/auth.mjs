// Signing in. The same flow as the repository's world tool
// (scripts/world-cli.mjs): open the site's /cli-auth page, the signed-in
// visitor authorises, the browser comes back to a short-lived server on
// this machine with a single-use code, and the code is exchanged for a
// session token (docs/games/publishing.md, "Signing in").
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
    chmodSync,
    existsSync,
    mkdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { homedir, platform } from "node:os";
import { dirname, join } from "node:path";

export const DEFAULT_BASE_URL = "https://oncyber.io";

/**
 * Sites known by name, for `--site <name>` or ONCYBER_BASE_URL=<name>.
 * During the games beta, games are published to the games preview, not to
 * oncyber.io, which shows no games yet.
 */
export const NAMED_SITES = {
    beta: "https://oncyber-git-games-dev-oncyber.vercel.app",
    oncyber: DEFAULT_BASE_URL,
    local: "http://localhost:13000",
};

/** Where games are published during the beta (NAMED_SITES.beta). */
export const BETA_SITE = NAMED_SITES.beta;

/** The site this run talks to: ONCYBER_BASE_URL, without a trailing slash. */
export function baseUrl(env = process.env) {
    const given = env.ONCYBER_BASE_URL || DEFAULT_BASE_URL;
    const value = Object.hasOwn(NAMED_SITES, given)
        ? NAMED_SITES[given]
        : given;
    let url;
    try {
        url = new URL(value);
    } catch {
        throw new Error(`ONCYBER_BASE_URL is not a URL: ${value}`);
    }
    if (!["https:", "http:"].includes(url.protocol))
        throw new Error(`ONCYBER_BASE_URL must be http or https: ${value}`);
    return url.origin;
}

export const credentialsPath = (home = homedir()) =>
    join(home, ".oncyber", "credentials.json");

/** The saved login, or null. */
export function readCredentials(path = credentialsPath()) {
    try {
        const saved = JSON.parse(readFileSync(path, "utf8"));
        return typeof saved?.token === "string" && saved.token ? saved : null;
    } catch {
        return null;
    }
}

/** Save a login where only this user can read it. */
export function saveCredentials(
    { token, userId, baseUrl: site },
    path = credentialsPath()
) {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(
        path,
        JSON.stringify({ token, userId, baseUrl: site }, null, 2) + "\n",
        { mode: 0o600 }
    );
    // An existing file keeps its old mode through writeFileSync.
    chmodSync(path, 0o600);
    return path;
}

export function forgetCredentials(path = credentialsPath()) {
    const had = existsSync(path);
    rmSync(path, { force: true });
    return had;
}

/**
 * The session token for `site`: ONCYBER_SESSION_TOKEN, else the saved login
 * when it was made on this same site. A token is never sent to a site it
 * was not issued by.
 */
export function sessionToken({
    env = process.env,
    site = baseUrl(env),
    path = credentialsPath(),
} = {}) {
    if (env.ONCYBER_SESSION_TOKEN) return env.ONCYBER_SESSION_TOKEN;
    const saved = readCredentials(path);
    if (!saved) return null;
    // A login saved before the site was recorded counts for the default.
    return (saved.baseUrl ?? DEFAULT_BASE_URL) === site ? saved.token : null;
}

function openBrowser(url) {
    const command =
        platform() === "darwin"
            ? "open"
            : platform() === "win32"
            ? "start"
            : "xdg-open";
    try {
        const child = spawn(
            command,
            platform() === "win32" ? ["", url] : [url],
            {
                shell: platform() === "win32",
                detached: true,
                stdio: "ignore",
            }
        );
        // No browser to open (a server, a container): the address is printed.
        child.on("error", () => {});
        child.unref();
    } catch {
        // The address is printed for the person to open.
    }
}

/**
 * Where the browser goes once the terminal has its answer: the site's own
 * sign-in page, which says how it ended in the site's look
 * (frontend/pages/cli-auth.tsx, `?result=`).
 */
export const resultUrl = (site, ok) => {
    const url = new URL("/cli-auth", site);
    url.searchParams.set("result", ok ? "signed-in" : "failed");
    return url.toString();
};

/**
 * Wait for the browser to come back with a code. Resolves with
 * `{ code }`; `onListening(url)` is called with the address to open.
 */
export function waitForCode({ site, timeoutMs = 5 * 60 * 1000, onListening }) {
    const state = randomBytes(16).toString("hex");
    return new Promise((done, fail) => {
        const server = createServer((req, res) => {
            const url = new URL(req.url, "http://localhost");
            if (url.pathname !== "/callback") {
                res.writeHead(404).end();
                return;
            }
            const code = url.searchParams.get("code");
            const ok = url.searchParams.get("state") === state && code;
            res.writeHead(303, {
                Location: resultUrl(site, Boolean(ok)),
                "Cache-Control": "no-store",
            }).end();
            clearTimeout(timer);
            server.close();
            if (ok) done({ code });
            else fail(new Error("the sign-in came back without a valid code"));
        });
        const timer = setTimeout(() => {
            server.close();
            fail(new Error("sign-in timed out: no answer from the browser"));
        }, timeoutMs);
        server.on("error", fail);
        server.listen(0, "127.0.0.1", () => {
            const url = new URL("/cli-auth", site);
            url.searchParams.set("state", state);
            url.searchParams.set(
                "callback",
                `http://localhost:${server.address().port}/callback`
            );
            onListening(url.toString());
        });
    });
}

/** `oncyber login`. Returns `{ userId, path }`. */
export async function login({
    site,
    rpc,
    log = console.log,
    open = openBrowser,
    path = credentialsPath(),
    timeoutMs,
}) {
    const { code } = await waitForCode({
        site,
        timeoutMs,
        onListening(url) {
            log(`Opening ${url}`);
            log("If no browser opens, open that address yourself.");
            log(
                "No browser can reach this terminal (a coding agent in the cloud, SSH)? Stop this and run `oncyber login --code`."
            );
            open(url);
        },
    });
    const { token, userId } = await rpc("cli", "exchange", { code });
    if (typeof token !== "string" || !token)
        throw new Error("the site answered the sign-in without a token");
    saveCredentials({ token, userId, baseUrl: site }, path);
    return { userId, path };
}

// ---------------------------------------------------------------------------
// Signing in where no browser can reach this terminal: `oncyber login --code`.
//
// A coding agent in the cloud, or a machine over SSH, cannot be called back
// on localhost. The terminal prints a link instead; the person opens it,
// approves, and carries the code it shows back to the terminal (or to the
// agent, in a chat). The link names a challenge, the SHA-256 of a secret
// that stays on this machine, and the site trades the code for a session
// only together with that secret (frontend/pages/api/_v2/cli/exchange.ts).
// Seen by anyone else, the code is worth nothing.

export const challengeOf = (verifier) =>
    createHash("sha256").update(verifier).digest("base64url");

/**
 * How long a printed link can wait for its person: an agent may hand it
 * over and hear back hours later. The code itself lasts five minutes.
 */
export const PENDING_LOGIN_MS = 24 * 60 * 60 * 1000;

export const pendingLoginPath = (home = homedir()) =>
    join(home, ".oncyber", "pending-login.json");

/** The link to open for a sign-in by code. */
export function codeLoginLink(site, challenge) {
    const link = new URL("/cli-auth", site);
    link.searchParams.set("challenge", challenge);
    return link.toString();
}

/** Start a sign-in by code: keeps the secret here, returns the link. */
export function startCodeLogin({
    site,
    path = pendingLoginPath(),
    now = Date.now(),
}) {
    const verifier = randomBytes(32).toString("base64url");
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(
        path,
        JSON.stringify({ verifier, baseUrl: site, startedAt: now }) + "\n",
        { mode: 0o600 }
    );
    chmodSync(path, 0o600);
    return codeLoginLink(site, challengeOf(verifier));
}

/**
 * The secret a code belongs to, or why there is none: the sign-in must
 * have been started here, for this site, not long ago.
 */
export function pendingCodeLogin(saved, site, now = Date.now()) {
    if (!saved?.verifier)
        return {
            error: "no sign-in was started here. Run `oncyber login --code` first: it prints the link to open",
        };
    if (saved.baseUrl !== site)
        return {
            error: `the sign-in started here was for ${saved.baseUrl}, not ${site}. Run \`oncyber login --code\` again`,
        };
    if (now - saved.startedAt > PENDING_LOGIN_MS)
        return {
            error: "that sign-in is more than a day old. Run `oncyber login --code` again",
        };
    return { verifier: saved.verifier };
}

/** Finish a sign-in by code. Returns `{ userId, path }`. */
export async function finishCodeLogin({
    site,
    code,
    rpc,
    pending = pendingLoginPath(),
    path = credentialsPath(),
    now = Date.now(),
}) {
    let saved = null;
    try {
        saved = JSON.parse(readFileSync(pending, "utf8"));
    } catch {
        // None started: said below.
    }
    const found = pendingCodeLogin(saved, site, now);
    if (found.error) throw new Error(found.error);
    const { token, userId } = await rpc("cli", "exchange", {
        code: code.trim(),
        verifier: found.verifier,
    });
    if (typeof token !== "string" || !token)
        throw new Error("the site answered the sign-in without a token");
    saveCredentials({ token, userId, baseUrl: site }, path);
    rmSync(pending, { force: true });
    return { userId, path };
}
