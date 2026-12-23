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
 * Games are published to oncyber.io; `beta` is the `dev` branch preview, for
 * trying the SDK ahead of it.
 */
export const NAMED_SITES = {
    beta: "https://oncyber-git-dev-oncyber.vercel.app",
    oncyber: DEFAULT_BASE_URL,
    local: "http://localhost:13000",
};

/** The games preview (NAMED_SITES.beta). */
export const BETA_SITE = NAMED_SITES.beta;

/** A site named or written out, as its origin; `what` names it in an error. */
function siteOrigin(given, what) {
    const value = Object.hasOwn(NAMED_SITES, given)
        ? NAMED_SITES[given]
        : given;
    let url;
    try {
        url = new URL(value);
    } catch {
        throw new Error(
            `${what} is not a URL: ${value} (a URL, or ${Object.keys(
                NAMED_SITES
            ).join(", ")})`
        );
    }
    if (!["https:", "http:"].includes(url.protocol))
        throw new Error(`${what} must be http or https: ${value}`);
    return url.origin;
}

/**
 * A site as a game's package.json keeps it: one of the names as it is,
 * else the origin of the URL given. Throws when it is neither.
 */
export const siteToKeep = (given, what = "--site") =>
    Object.hasOwn(NAMED_SITES, given) ? given : siteOrigin(given, what);

/** The site this run talks to: ONCYBER_BASE_URL, without a trailing slash. */
export function baseUrl(env = process.env) {
    return siteOrigin(
        env.ONCYBER_BASE_URL || DEFAULT_BASE_URL,
        "ONCYBER_BASE_URL"
    );
}

/** The name a site is known by (`beta`), else its address. */
export const siteName = (site) =>
    Object.keys(NAMED_SITES).find((name) => NAMED_SITES[name] === site) ?? site;

/**
 * The site a game's own package.json names: `"oncyber": { "site": "oncyber" }`
 * (a name or a URL), or null. `oncyber new` writes it, so every command run
 * in the game's folder talks to the same site with no flag.
 */
export function projectSite(cwd = process.cwd()) {
    try {
        const named = JSON.parse(
            readFileSync(join(cwd, "package.json"), "utf8")
        )?.oncyber?.site;
        return typeof named === "string" && named ? named : null;
    } catch {
        return null;
    }
}

/**
 * The site this run talks to, and what chose it, first of:
 *
 *   1. `--site` (`flag`), then ONCYBER_BASE_URL (`env`);
 *   2. the game's package.json, `"oncyber": { "site": ... }` (`project`);
 *   3. the site of the last sign-in on this machine (`login`);
 *   4. https://oncyber.io (`default`).
 *
 * So a site is said once, where the game is made or at sign-in, and not
 * again on every command.
 *
 * @returns {{ site: string, from: "flag" | "env" | "project" | "login" | "default", given?: string }}
 */
export function chosenSite({
    env = process.env,
    cwd = process.cwd(),
    flag,
    path = credentialsPath(),
} = {}) {
    if (typeof flag === "string" && flag)
        return { site: siteOrigin(flag, "--site"), from: "flag", given: flag };
    if (env.ONCYBER_BASE_URL)
        return {
            site: baseUrl(env),
            from: "env",
            given: env.ONCYBER_BASE_URL,
        };
    const named = projectSite(cwd);
    if (named)
        return {
            site: siteOrigin(named, '"oncyber": { "site" } in package.json'),
            from: "project",
            given: named,
        };
    const last = readCredentials(path);
    if (last?.baseUrl) return { site: last.baseUrl, from: "login" };
    return { site: DEFAULT_BASE_URL, from: "default" };
}

export const credentialsPath = (home = homedir()) =>
    join(home, ".oncyber", "credentials.json");

/** The saved file as it is, or null. */
function readStore(path) {
    try {
        const saved = JSON.parse(readFileSync(path, "utf8"));
        return saved && typeof saved === "object" ? saved : null;
    } catch {
        return null;
    }
}

const isLogin = (login) => typeof login?.token === "string" && !!login.token;

/**
 * Every saved login by its site. The file keeps one per site (`sites`), and
 * the last one at its top level, where older versions of this command read
 * it; a file written by one of those has only the top level.
 */
function savedLogins(path) {
    const saved = readStore(path);
    const logins = {};
    if (saved?.sites && typeof saved.sites === "object")
        for (const [site, login] of Object.entries(saved.sites))
            if (isLogin(login))
                logins[site] = { token: login.token, userId: login.userId };
    // A login saved before the site was recorded counts for the default.
    if (isLogin(saved)) {
        const site = saved.baseUrl ?? DEFAULT_BASE_URL;
        logins[site] ??= { token: saved.token, userId: saved.userId };
    }
    return logins;
}

/** The last sign-in on this machine: `{ token, userId, baseUrl }`, or null. */
export function readCredentials(path = credentialsPath()) {
    const saved = readStore(path);
    return isLogin(saved)
        ? { token: saved.token, userId: saved.userId, baseUrl: saved.baseUrl }
        : null;
}

/** The saved login for `site`: `{ token, userId }`, or null. */
export const savedLogin = (site, path = credentialsPath()) =>
    savedLogins(path)[site] ?? null;

/** The sites this machine has a saved login for. */
export const savedSites = (path = credentialsPath()) =>
    Object.keys(savedLogins(path));

function writeStore(path, logins, last) {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(
        path,
        JSON.stringify(
            {
                token: logins[last].token,
                userId: logins[last].userId,
                baseUrl: last,
                sites: logins,
            },
            null,
            2
        ) + "\n",
        { mode: 0o600 }
    );
    // An existing file keeps its old mode through writeFileSync.
    chmodSync(path, 0o600);
}

/**
 * Save a login where only this user can read it. Logins on other sites
 * are kept: signing in to one site does not sign out of another.
 */
export function saveCredentials(
    { token, userId, baseUrl: site },
    path = credentialsPath()
) {
    const logins = savedLogins(path);
    logins[site] = { token, userId };
    writeStore(path, logins, site);
    return path;
}

/** Forget every saved login. True when there was one. */
export function forgetCredentials(path = credentialsPath()) {
    const had = existsSync(path);
    rmSync(path, { force: true });
    return had;
}

/**
 * Forget the saved login for `site` and keep the others. True when there
 * was one.
 */
export function forgetLogin(site, path = credentialsPath()) {
    const logins = savedLogins(path);
    if (!logins[site]) return false;
    const last = readCredentials(path)?.baseUrl;
    delete logins[site];
    const left = Object.keys(logins);
    if (!left.length) rmSync(path, { force: true });
    else writeStore(path, logins, left.includes(last) ? last : left.at(-1));
    return true;
}

/**
 * The session token for `site`: ONCYBER_SESSION_TOKEN, else the login
 * saved for this same site. A token is never sent to a site it was not
 * issued by.
 */
export function sessionToken({
    env = process.env,
    site = baseUrl(env),
    path = credentialsPath(),
} = {}) {
    if (env.ONCYBER_SESSION_TOKEN) return env.ONCYBER_SESSION_TOKEN;
    return savedLogin(site, path)?.token ?? null;
}

export function openBrowser(url) {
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

/** How long `oncyber login` waits for the browser, said as it starts. */
export const LOGIN_WAIT_MS = 5 * 60 * 1000;

/**
 * Wait for the browser to come back with a code. Resolves with
 * `{ code }`; `onListening(url)` is called with the address to open.
 */
export function waitForCode({ site, timeoutMs = LOGIN_WAIT_MS, onListening }) {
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
            fail(
                new Error(
                    "sign-in timed out: the browser never came back to this terminal. Run it again; where no browser can reach this terminal, add --code"
                )
            );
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

/**
 * `oncyber login`. Returns `{ userId, path }`. `again` is this command as
 * it was run, for the hint that names its `--code` form.
 */
export async function login({
    site,
    rpc,
    log = console.log,
    open = openBrowser,
    path = credentialsPath(),
    timeoutMs = LOGIN_WAIT_MS,
    again = "npx oncyber login",
}) {
    const { code } = await waitForCode({
        site,
        timeoutMs,
        onListening(url) {
            log(`Opening ${url}`);
            log("If no browser opens, open that address yourself.");
            log(
                `No browser can reach this terminal (a coding agent in the cloud, SSH)? Stop this and run \`${again} --code\`.`
            );
            // Said before the wait, so whoever runs this with a time limit
            // (an agent's shell) knows how long it may sit silent.
            log(
                `Waiting for you to approve in the browser, ${
                    timeoutMs >= 60_000
                        ? `${Math.round(timeoutMs / 60_000)} minutes`
                        : `${Math.ceil(timeoutMs / 1000)} seconds`
                } at most...`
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
 * over and hear back hours later. The approval waits as long on the site.
 */
export const PENDING_LOGIN_MS = 24 * 60 * 60 * 1000;

export const pendingLoginPath = (home = homedir()) =>
    join(home, ".oncyber", "pending-login.json");

/**
 * The link to open for a sign-in by code. `paste`: this terminal has no
 * browser of the person's (a coding agent in the cloud, SSH), so the page
 * shows the code to paste back first; the person's browser is signed in,
 * a browser opened from the cloud is not.
 */
export function codeLoginLink(site, challenge, { paste = false } = {}) {
    const link = new URL("/cli-auth", site);
    link.searchParams.set("challenge", challenge);
    if (paste) link.searchParams.set("paste", "1");
    return link.toString();
}

/** Start a sign-in by code: keeps the secret here, returns the link. */
export function startCodeLogin({
    site,
    path = pendingLoginPath(),
    now = Date.now(),
    paste = false,
}) {
    const verifier = randomBytes(32).toString("base64url");
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(
        path,
        JSON.stringify({
            verifier,
            baseUrl: site,
            startedAt: now,
            ...(paste ? { paste: true } : {}),
        }) + "\n",
        { mode: 0o600 }
    );
    chmodSync(path, 0o600);
    return codeLoginLink(site, challengeOf(verifier), { paste });
}

/**
 * The secret a code belongs to, or why there is none: the sign-in must
 * have been started here, for this site, not long ago.
 */
export function pendingCodeLogin(
    saved,
    site,
    now = Date.now(),
    again = "npx oncyber login"
) {
    if (!saved?.verifier)
        return {
            error: `no sign-in was started here. Run \`${again} --code\` first: it prints the link to open`,
        };
    if (saved.baseUrl !== site)
        return {
            error: `the sign-in started here was for ${
                saved.baseUrl
            }, and this command talks to ${site}. Finish it there (\`npx oncyber login --site ${siteName(
                saved.baseUrl
            )} --code <code>\`), or start one for this site: \`${again} --code\``,
        };
    if (now - saved.startedAt > PENDING_LOGIN_MS)
        return {
            error: `that sign-in is more than a day old. Run \`${again} --code\` again`,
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
    again = "npx oncyber login",
}) {
    let saved = null;
    try {
        saved = JSON.parse(readFileSync(pending, "utf8"));
    } catch {
        // None started: said below.
    }
    const found = pendingCodeLogin(saved, site, now, again);
    if (found.error) throw new Error(found.error);
    let answer;
    try {
        answer = await rpc("cli", "exchange", {
            code: code.trim(),
            verifier: found.verifier,
        });
    } catch (error) {
        // The site's words for a code it does not know: say what to do.
        if (!/invalid|already.used|expired/i.test(String(error?.message)))
            throw error;
        throw new Error(
            `the site did not take that code: it is mistyped, already used, or more than a day old. Open the same link again for a fresh code (the link is good for a day), or start over: \`${again} --code\` prints a new link`
        );
    }
    const { token, userId } = answer ?? {};
    if (typeof token !== "string" || !token)
        throw new Error("the site answered the sign-in without a token");
    saveCredentials({ token, userId, baseUrl: site }, path);
    rmSync(pending, { force: true });
    return { userId, path };
}

/**
 * How long one run waits for the person's approval where nobody said: under
 * the two minutes an agent's shell commonly allows. Run again, it waits again.
 */
export const APPROVAL_WAIT_MS = 100 * 1000;

/** The longest one run may be asked to wait (`--wait`). */
export const APPROVAL_WAIT_MAX_MS = 60 * 60 * 1000;

/**
 * How long this run of `login` waits for the approval: `--wait <seconds>`
 * when given, else five minutes for a person at a terminal whose browser
 * just opened, and APPROVAL_WAIT_MS for anything else (an agent's shell).
 */
export function approvalWaitMs(wait, { browser = false, tty = false } = {}) {
    const asked = Number(wait);
    if (wait !== undefined && wait !== true && Number.isFinite(asked))
        return Math.min(APPROVAL_WAIT_MAX_MS, Math.max(0, asked) * 1000);
    return browser && tty ? LOGIN_WAIT_MS : APPROVAL_WAIT_MS;
}

/**
 * The sign-in started here by link, finished once the person approved it on
 * the page: no code carried back. Asks the site every few seconds, for at
 * most `timeoutMs` (under the two minutes an agent's shell commonly allows).
 * Returns `{ userId, path }`, or null when it is not approved yet.
 */
export async function waitForApproval({
    site,
    rpc,
    pending = pendingLoginPath(),
    path = credentialsPath(),
    timeoutMs = APPROVAL_WAIT_MS,
    intervalMs = 3000,
    now = Date.now,
    sleep = (ms) => new Promise((done) => setTimeout(done, ms)),
    again = "npx oncyber login",
}) {
    let saved = null;
    try {
        saved = JSON.parse(readFileSync(pending, "utf8"));
    } catch {
        // None started: said below.
    }
    const found = pendingCodeLogin(saved, site, now(), again);
    if (found.error) throw new Error(found.error);
    const until = now() + timeoutMs;
    for (;;) {
        const answer = await rpc("cli", "claim", { verifier: found.verifier });
        if (answer && answer.pending === false && answer.token) {
            saveCredentials(
                { token: answer.token, userId: answer.userId, baseUrl: site },
                path
            );
            rmSync(pending, { force: true });
            return { userId: answer.userId, path };
        }
        if (now() + intervalMs > until) return null;
        await sleep(intervalMs);
    }
}

/** The sign-in by link started here for `site`, if one is waiting. */
export function waitingLogin(
    site,
    pending = pendingLoginPath(),
    now = Date.now()
) {
    try {
        const saved = JSON.parse(readFileSync(pending, "utf8"));
        const found = pendingCodeLogin(saved, site, now);
        return found.error
            ? null
            : {
                  link: codeLoginLink(site, challengeOf(found.verifier), {
                      paste: saved.paste === true,
                  }),
              };
    } catch {
        return null;
    }
}

/** Set in cloud coding agents and cloud editors. */
export const CLOUD_MARKERS = [
    "CLAUDE_CODE_REMOTE",
    "CODESPACES",
    "GITPOD_WORKSPACE_ID",
    "REPL_ID",
    "CLOUD_SHELL",
];

/**
 * No browser here to open: a cloud machine, a container, SSH or CI. Plain
 * `login` then signs in by link, as `login --code` does.
 */
export function noBrowserHere(env = process.env, os = platform()) {
    if (env.SSH_CONNECTION || env.SSH_TTY || env.CI) return true;
    // Coding agents and editors that run in the cloud: a browser there,
    // if any, is not signed in as the person.
    if (CLOUD_MARKERS.some((name) => env[name])) return true;
    return os === "linux" && !env.DISPLAY && !env.WAYLAND_DISPLAY;
}
