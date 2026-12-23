import assert from "node:assert/strict";
import {
    mkdtempSync,
    readFileSync,
    rmSync,
    statSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
    BETA_SITE,
    DEFAULT_BASE_URL,
    baseUrl,
    chosenSite,
    credentialsPath,
    forgetCredentials,
    forgetLogin,
    login,
    projectSite,
    readCredentials,
    saveCredentials,
    savedLogin,
    savedSites,
    sessionToken,
    siteName,
} from "../lib/auth.mjs";
import { createSite } from "../lib/site.mjs";
import { createStandin } from "./standin.mjs";

const home = mkdtempSync(join(tmpdir(), "oncyber-home-"));
after(() => rmSync(home, { recursive: true, force: true }));
const path = credentialsPath(home);

test("the site is ONCYBER_BASE_URL, https://oncyber.io when unset", () => {
    assert.equal(baseUrl({}), "https://oncyber.io");
    assert.equal(DEFAULT_BASE_URL, "https://oncyber.io");
    assert.equal(
        baseUrl({ ONCYBER_BASE_URL: "http://localhost:13000/" }),
        "http://localhost:13000"
    );
    assert.throws(
        () => baseUrl({ ONCYBER_BASE_URL: "not a url" }),
        /not a URL/
    );
    assert.throws(
        () => baseUrl({ ONCYBER_BASE_URL: "ftp://x" }),
        /http or https/
    );
});

test("a login is saved to ~/.oncyber/credentials.json, readable by its owner only", () => {
    assert.equal(path, join(home, ".oncyber", "credentials.json"));
    // An older, wider file is narrowed too.
    saveCredentials(
        { token: "t0", userId: "u", baseUrl: "https://oncyber.io" },
        path
    );
    writeFileSync(path, "{}", { mode: 0o644 });
    saveCredentials(
        {
            token: "saved-token",
            userId: "account-1",
            baseUrl: "https://oncyber.io",
        },
        path
    );
    assert.equal(statSync(path).mode & 0o777, 0o600);
    // The last login at the top, where older versions of the command read
    // it, and one login per site.
    assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), {
        token: "saved-token",
        userId: "account-1",
        baseUrl: "https://oncyber.io",
        sites: {
            "https://oncyber.io": {
                token: "saved-token",
                userId: "account-1",
            },
        },
    });
    assert.equal(readCredentials(path).token, "saved-token");
});

test("ONCYBER_SESSION_TOKEN stands in for a saved login; a saved one is for its own site", () => {
    assert.equal(
        sessionToken({ env: { ONCYBER_SESSION_TOKEN: "from-env" }, path }),
        "from-env"
    );
    assert.equal(sessionToken({ env: {}, path }), "saved-token");
    assert.equal(
        sessionToken({
            env: { ONCYBER_BASE_URL: "http://localhost:13000" },
            path,
        }),
        null
    );
    assert.equal(
        sessionToken({ env: {}, path: join(home, "none.json") }),
        null
    );
    assert.equal(forgetCredentials(path), true);
    assert.equal(forgetCredentials(path), false);
    assert.equal(sessionToken({ env: {}, path }), null);
});

test("login: the browser comes back with a code, the code is exchanged, the token saved", async () => {
    const standin = await createStandin();
    try {
        const connection = createSite({ baseUrl: standin.url });
        const rpc = (service, method, input) =>
            connection.rpc(service, method, input, { auth: false });
        const opened = [];
        // The browser's part: follow the page's redirect to the callback.
        const browser = (code, tamper) => async (url) => {
            opened.push(url);
            const auth = new URL(url);
            const back = new URL(auth.searchParams.get("callback"));
            back.searchParams.set(
                "state",
                tamper ?? auth.searchParams.get("state")
            );
            back.searchParams.set("code", code);
            await fetch(back).catch(() => {});
        };
        const said = [];
        const done = await login({
            site: standin.url,
            rpc,
            log: (line) => said.push(line),
            open: browser("good-code"),
            path,
        });
        assert.equal(done.userId, "account-1");
        // It says it is waiting, and how long, before it goes quiet: an
        // agent's shell has a time limit and reads only what was printed.
        assert.match(
            said.at(-1),
            /^Waiting for you to approve in the browser, 5 minutes at most/
        );
        assert.ok(said.some((line) => line.includes("login --code")));
        assert.equal(statSync(path).mode & 0o777, 0o600);
        assert.deepEqual(readCredentials(path), {
            token: "test-token",
            userId: "account-1",
            baseUrl: standin.url,
        });
        const auth = new URL(opened[0]);
        assert.equal(auth.origin + auth.pathname, `${standin.url}/cli-auth`);
        assert.match(auth.searchParams.get("state"), /^[0-9a-f]{32}$/);
        assert.match(
            auth.searchParams.get("callback"),
            /^http:\/\/localhost:\d+\/callback$/
        );
        // The saved login is for that site.
        assert.equal(
            sessionToken({ env: { ONCYBER_BASE_URL: standin.url }, path }),
            "test-token"
        );
        assert.equal(sessionToken({ env: {}, path }), null);

        forgetCredentials(path);
        await assert.rejects(
            login({
                site: standin.url,
                rpc,
                log: () => {},
                open: browser("good-code", "wrong-state"),
                path,
            }),
            /without a valid code/
        );
        await assert.rejects(
            login({
                site: standin.url,
                rpc,
                log: () => {},
                open: browser("used-code"),
                path,
            }),
            /Invalid or already-used code/
        );
        await assert.rejects(
            login({
                site: standin.url,
                rpc,
                log: () => {},
                open: () => {},
                path,
                timeoutMs: 50,
            }),
            /timed out: the browser never came back.*add --code/
        );
        assert.equal(readCredentials(path), null);
    } finally {
        await standin.close();
    }
});

test("login --code: a link with a challenge, then the code with the secret only this machine has", async () => {
    const { challengeOf, finishCodeLogin, pendingLoginPath, startCodeLogin } =
        await import("../lib/auth.mjs");
    const pending = pendingLoginPath(home);
    const saved = join(home, "code-login.json");
    const site = "https://example.test";
    const link = new URL(startCodeLogin({ site, path: pending }));
    assert.equal(link.origin + link.pathname, `${site}/cli-auth`);
    assert.equal(statSync(pending).mode & 0o777, 0o600);
    const challenge = link.searchParams.get("challenge");
    assert.match(challenge, /^[A-Za-z0-9_-]{43}$/);
    // The secret itself never leaves this machine.
    assert.ok(!link.href.includes(JSON.parse(readFileSync(pending)).verifier));
    // A terminal with a browser of the person's: the page needs no code first.
    assert.equal(link.searchParams.get("paste"), null);

    let sent = null;
    const rpc = async (service, method, input) => {
        sent = { service, method, input };
        assert.equal(challengeOf(input.verifier), challenge);
        return { token: "code-token", userId: "account-7" };
    };
    // A code for another site is refused before anything is sent.
    await assert.rejects(
        finishCodeLogin({
            site: "https://elsewhere.test",
            code: "c",
            rpc,
            pending,
            path: saved,
        }),
        /was for https:\/\/example\.test, and this command talks to https:\/\/elsewhere\.test/
    );
    assert.equal(sent, null);
    const done = await finishCodeLogin({
        site,
        code: " the-code \n",
        rpc,
        pending,
        path: saved,
    });
    assert.equal(done.userId, "account-7");
    assert.deepEqual(sent.input.code, "the-code");
    assert.equal(readCredentials(saved).token, "code-token");
    // The secret is used once.
    await assert.rejects(
        finishCodeLogin({ site, code: "again", rpc, pending, path: saved }),
        /no sign-in was started here/
    );
});

test("login --code: a sign-in older than a day is started again", async () => {
    const { pendingCodeLogin, PENDING_LOGIN_MS } = await import(
        "../lib/auth.mjs"
    );
    const saved = { verifier: "v", baseUrl: "https://a.test", startedAt: 0 };
    assert.equal(pendingCodeLogin(saved, "https://a.test", 1).verifier, "v");
    assert.match(
        pendingCodeLogin(saved, "https://a.test", PENDING_LOGIN_MS + 1).error,
        /more than a day old/
    );
});

test("a site by name: beta is where games are published during the beta", async () => {
    const { BETA_SITE } = await import("../lib/auth.mjs");
    assert.equal(baseUrl({ ONCYBER_BASE_URL: "beta" }), BETA_SITE);
    assert.equal(
        baseUrl({ ONCYBER_BASE_URL: "local" }),
        "http://localhost:13000"
    );
    assert.equal(
        baseUrl({ ONCYBER_BASE_URL: "oncyber" }),
        "https://oncyber.io"
    );
});

test("each site keeps its own login: signing in to one does not sign out of another", () => {
    const file = join(home, "sites.json");
    // A file written by an older version: one login, at the top.
    writeFileSync(
        file,
        JSON.stringify({ token: "old", userId: "a", baseUrl: BETA_SITE })
    );
    assert.deepEqual(savedSites(file), [BETA_SITE]);
    assert.equal(savedLogin(BETA_SITE, file).token, "old");
    // One saved before the site was recorded counts for the default.
    const bare = join(home, "bare.json");
    writeFileSync(bare, JSON.stringify({ token: "bare", userId: "a" }));
    assert.equal(
        sessionToken({ env: {}, site: DEFAULT_BASE_URL, path: bare }),
        "bare"
    );
    assert.equal(sessionToken({ env: {}, site: BETA_SITE, path: bare }), null);

    saveCredentials(
        { token: "local", userId: "b", baseUrl: "http://localhost:13000" },
        file
    );
    assert.deepEqual(savedSites(file).sort(), [
        "http://localhost:13000",
        BETA_SITE,
    ]);
    // Each token goes to its own site only.
    assert.equal(sessionToken({ env: {}, site: BETA_SITE, path: file }), "old");
    assert.equal(
        sessionToken({ env: {}, site: "http://localhost:13000", path: file }),
        "local"
    );
    assert.equal(
        sessionToken({ env: {}, site: "https://oncyber.io", path: file }),
        null
    );
    // The last sign-in is the one an older version reads.
    assert.equal(readCredentials(file).baseUrl, "http://localhost:13000");
    assert.equal(statSync(file).mode & 0o777, 0o600);

    // Signing out of one site keeps the other, and the top follows.
    assert.equal(forgetLogin("http://localhost:13000", file), true);
    assert.equal(forgetLogin("http://localhost:13000", file), false);
    assert.deepEqual(savedSites(file), [BETA_SITE]);
    assert.equal(readCredentials(file).baseUrl, BETA_SITE);
    assert.equal(forgetLogin(BETA_SITE, file), true);
    assert.deepEqual(savedSites(file), []);
    assert.equal(readCredentials(file), null);
});

test("the site is said once: a flag, the environment, the game's package.json, the last sign-in, then oncyber.io", () => {
    const game = mkdtempSync(join(tmpdir(), "oncyber-game-"));
    const none = join(home, "no-login.json");
    try {
        // Nothing says: oncyber.io.
        assert.deepEqual(chosenSite({ env: {}, cwd: game, path: none }), {
            site: DEFAULT_BASE_URL,
            from: "default",
        });
        // The last sign-in on this machine.
        const file = join(home, "chosen.json");
        saveCredentials(
            { token: "t", userId: "u", baseUrl: "http://localhost:13000" },
            file
        );
        assert.deepEqual(chosenSite({ env: {}, cwd: game, path: file }), {
            site: "http://localhost:13000",
            from: "login",
        });
        // The game's own package.json, as `oncyber new` writes it.
        writeFileSync(
            join(game, "package.json"),
            JSON.stringify({ oncyber: { id: "sky-run", site: "beta" } })
        );
        assert.equal(projectSite(game), "beta");
        assert.deepEqual(chosenSite({ env: {}, cwd: game, path: file }), {
            site: BETA_SITE,
            from: "project",
            given: "beta",
        });
        // The environment, then the flag, each ahead of the ones before.
        assert.deepEqual(
            chosenSite({
                env: { ONCYBER_BASE_URL: "oncyber" },
                cwd: game,
                path: file,
            }),
            { site: "https://oncyber.io", from: "env", given: "oncyber" }
        );
        assert.deepEqual(
            chosenSite({
                env: { ONCYBER_BASE_URL: "oncyber" },
                cwd: game,
                flag: "local",
                path: file,
            }),
            { site: "http://localhost:13000", from: "flag", given: "local" }
        );
        // What is wrong is named by where it was written.
        writeFileSync(
            join(game, "package.json"),
            JSON.stringify({ oncyber: { site: "nowhere" } })
        );
        assert.throws(
            () => chosenSite({ env: {}, cwd: game, path: file }),
            /"oncyber": \{ "site" \} in package\.json is not a URL: nowhere \(a URL, or beta, oncyber, local\)/
        );
        assert.throws(
            () => chosenSite({ env: {}, cwd: game, flag: "ftp://x" }),
            /--site must be http or https/
        );
        // No package.json, or one that names no site.
        assert.equal(projectSite(join(game, "missing")), null);
        writeFileSync(join(game, "package.json"), "{}");
        assert.equal(projectSite(game), null);
    } finally {
        rmSync(game, { recursive: true, force: true });
    }
});

test("a site is named back the way a person types it", () => {
    assert.equal(siteName(BETA_SITE), "beta");
    assert.equal(siteName("http://localhost:13000"), "local");
    assert.equal(siteName("https://example.test"), "https://example.test");
});

test("no browser of the person's here (a cloud agent): the link asks the page for the code first", async () => {
    const { noBrowserHere, pendingLoginPath, startCodeLogin, waitingLogin } =
        await import("../lib/auth.mjs");
    const pending = pendingLoginPath(home);
    const site = "https://example.test";
    const link = new URL(startCodeLogin({ site, path: pending, paste: true }));
    assert.equal(link.searchParams.get("paste"), "1");
    // Run again, the same link, paste and all.
    assert.equal(waitingLogin(site, pending).link, link.href);
    assert.equal(noBrowserHere({ CLAUDE_CODE_REMOTE: "true" }, "darwin"), true);
    assert.equal(noBrowserHere({ CODESPACES: "true" }, "linux"), true);
    assert.equal(noBrowserHere({}, "darwin"), false);
});
