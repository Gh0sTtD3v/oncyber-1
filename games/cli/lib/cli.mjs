// The `oncyber` command. docs/games/publishing.md is the contract for the
// commands that talk to the site.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import {
    HELP,
    UsageError,
    commandHelp,
    nearest,
    parseArgs,
    usageHint,
} from "./args.mjs";
import {
    savedLogin,
    chosenSite,
    credentialsPath,
    finishCodeLogin,
    forgetCredentials,
    forgetLogin,
    login,
    savedSites,
    sessionToken,
    siteName,
    startCodeLogin,
    siteToKeep,
    approvalWaitMs,
    noBrowserHere,
    openBrowser,
    pendingLoginPath,
    waitForApproval,
    waitingLogin,
} from "./auth.mjs";
import { OUTSIDE_NOTE, readTopic, topicList } from "./docs.mjs";
import { pathToFileURL } from "node:url";
import { PACKAGE, sdk } from "./paths.mjs";
import { readProject } from "./project.mjs";
import { healthLines, needsWork } from "./health.mjs";
import {
    gameHealth,
    linkGame,
    listGames,
    passedCheckStands,
    publishGame,
    readPublished,
    releaseFiles,
    rememberPublished,
    readAdvice,
    unpublishGame,
} from "./publish.mjs";
import { PLAYWRIGHT_MISSING, hasPlaywright, npmRun, runCheck } from "./run.mjs";
import { SiteError, createSite } from "./site.mjs";
import { STARTER_SITE, createStarter } from "./starter.mjs";

/** What chose the site, said after a sign-in when it was not a flag. */
function siteNote(context) {
    const chosen = where(context);
    return chosen.from === "project"
        ? ' (the game\'s package.json names it: "oncyber": { "site" })'
        : chosen.from === "flag"
        ? " when no --site, ONCYBER_BASE_URL or package.json names another"
        : "";
}

const version = () =>
    JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8")).version;

/**
 * The site this run talks to and what chose it (auth.mjs `chosenSite`):
 * `--site`, ONCYBER_BASE_URL, the game's package.json, the last sign-in,
 * then oncyber.io.
 */
const where = ({ env, cwd, siteFlag }) =>
    chosenSite({ env, cwd, flag: siteFlag });

/**
 * `--site <as typed>` when a flag chose the site, so a command a message
 * suggests reaches the same site as the one that printed it. Chosen any
 * other way, the next command finds it the same way with no flag.
 */
const siteFlagText = (context) => {
    const chosen = where(context);
    return chosen.from === "flag" ? ` --site ${chosen.given}` : "";
};

/** How to sign in to the site this run talks to. */
/** An id as a title: "sky-hoop" is "Sky Hoop". */
const titleOf = (id) =>
    String(id)
        .split("-")
        .filter(Boolean)
        .map((word) => word[0].toUpperCase() + word.slice(1))
        .join(" ");

const loginCommand = (context) => `npx oncyber login${siteFlagText(context)}`;

const site = (context) => {
    const { site: origin } = where(context);
    return createSite({
        baseUrl: origin,
        token: sessionToken({ env: context.env, site: origin }),
    });
};

function requireLogin(context) {
    const connection = site(context);
    if (!connection.token) {
        // Signed in somewhere else: the likeliest reason is the site.
        const others = savedSites().filter((one) => one !== connection.baseUrl);
        throw new SiteError(
            `not signed in to ${connection.baseUrl}. Run \`${loginCommand(
                context
            )}\` (add \`--code\` where no browser can reach this terminal), or set ONCYBER_SESSION_TOKEN.${
                others.length
                    ? ` This machine is signed in to ${others.join(
                          " and "
                      )}: \`--site ${siteName(
                          others[0]
                      )}\` on a command talks to it instead.`
                    : ""
            }`,
            { code: "NOT_SIGNED_IN" }
        );
    }
    return connection;
}

async function check(project, flags) {
    if (!hasPlaywright(project)) {
        console.error(`oncyber: ${PLAYWRIGHT_MISSING}`);
        return 1;
    }
    return runCheck(project, [
        ...["video", "headed", "thumbnail"]
            .filter((name) => flags[name])
            .map((name) => `--${name}`),
        // A few stages alone, to try a fix (scripts/games/games.mjs).
        ...(typeof flags.only === "string" ? ["--only", flags.only] : []),
    ]);
}

async function versionAction(parsed, context) {
    const { versionCommand } = await import("./versions.mjs");
    return versionCommand(parsed, context.cwd, requireLogin(context));
}
// Convert before collecting preview source so the archived files are the
// ones built and tested. Check alone always leaves the source untouched.
async function webgpu(project, { write = true, explicit = false } = {}) {
    const { convertWebGL } = await import("./webgpu.mjs");
    const { blockers, changed, backup } = await convertWebGL(project, {
        write,
    });
    if (blockers.length) {
        throw new Error(
            "WebGPU port needed before publishing.\n" +
                blockers.join("\n") +
                "\nPort these paths, then run `npx oncyber check --only renderer`."
        );
    }
    if (changed.length) {
        console.log(
            `WebGPU: ${write ? "converted" : "would convert"} ${changed.join(
                ", "
            )}`
        );
        if (backup) console.log(`Original files saved in ${backup}`);
        if (write) return readProject(project.dir);
    } else if (explicit) {
        console.log(
            "No automatic edits found. Verify rendering with `npx oncyber check --only renderer`."
        );
    }
    return project;
}

const commands = {
    versions: versionAction,
    branch: versionAction,
    pull: versionAction,
    merge: versionAction,
    sync: versionAction,
    republish: versionAction,
    promote: versionAction,
    rollback: versionAction,
    pin: versionAction,
    unpin: versionAction,
    drop: versionAction,
    async push({ flags }, context) {
        let project = readProject(context.cwd);
        const { inspectSource, startPush } = await import("./versions.mjs");
        if (flags["dry-run"]) return inspectSource(project, flags.root);
        const site = requireLogin(context);
        project = await webgpu(project);
        const preview = await startPush(project, site, flags);
        const built = await npmRun(project, "build");
        if (built !== 0) return 1;
        const checked = await check(project, { thumbnail: true });
        if (checked !== 0) return 1;
        preview.verify();
        const result = await publishGame({
            project,
            site,
            preview,
            log: console.log,
        });
        preview.finish(result);
        console.log(
            "Preview v" + result.version,
            "· live build unchanged",
            result.link
        );
    },
    async new({ args: [id], flags }, { cwd }) {
        const target = resolve(cwd, id);
        // --site names the site the game's own commands talk to.
        const site =
            typeof flags.site === "string"
                ? siteToKeep(flags.site)
                : STARTER_SITE;
        const { files } = createStarter({
            target,
            id,
            // With no name given, the id as a title: "sky-hoop" is Sky Hoop.
            name: typeof flags.name === "string" ? flags.name : titleOf(id),
            site,
            experience: flags.experience === true,
        });
        const at = relative(cwd, target) || ".";
        // The check needs a browser: say so now, not after the first build.
        const browser = hasPlaywright({ dir: target })
            ? ""
            : `
  npm install --save-dev playwright
                        once: the check runs the game in a real browser
                        (\`npx playwright install chromium\` too, only if
                        the check says no Chromium is installed)`;
        const experience = flags.experience === true;
        const change = experience
            ? `Rewrite BRIEF.md for your place, then change src/world.js (the place),
  src/game.js (arrival, walking, what changes over time) and the interface
  in src/ui.html, src/ui.css and src/ui.js. Your own models
  go in public/models/ (\`npx oncyber docs models\`).
  npx oncyber look src/world.js createWorld`
            : `Rewrite BRIEF.md for your game, then change src/world.js (the world),
  src/round.js (the rules), src/match.js (the party's match) and
  src/ui.html, src/ui.css and src/ui.js (layout, style and UI actions).
  npx oncyber look src/world.js createLantern`;
        console.log(`${at}/ created: the starter ${
            experience ? "experience" : "game"
        }, ${
            files.length
        } files. It passes \`npx oncyber check\` as it is. Next:
  cd ${at} && npm install${browser}
  npx oncyber docs      how a game fits Oncyber, and the helper for each thing
  npx oncyber dev       the game alone, on a local port
  ${change}
                        one thing you shaped, alone, from six sides, with
                        its numbers: seconds, each time you change it
  npx oncyber check     builds, then checks; done is this exiting 0
  npx oncyber login     once; its link works on any device, for a day
  npx oncyber publish   build, check, upload; prints the game's link
  npx oncyber live      your drafts, live in your open game page
The game's package.json names the site these talk to ("oncyber": { "site":
"${site}" }${
            site === STARTER_SITE ? ", oncyber.io" : ""
        }), so none of them needs --site.`);
    },
    dev: ({ rest }, { cwd }) => npmRun(readProject(cwd), "dev", rest),
    build: (_, { cwd }) => npmRun(readProject(cwd), "build"),
    async webgpu({ flags }, { cwd }) {
        await webgpu(readProject(cwd), {
            write: !flags["dry-run"],
            explicit: true,
        });
    },
    // The check holds the code as it is now: it builds first, so an edit
    // since the last build is never passed on an old one.
    async check({ flags }, { cwd }) {
        const project = readProject(cwd);
        if (flags.portability) {
            if (Object.keys(flags).length !== 1)
                throw new UsageError("use --portability alone", "check");
            const { portability, checkGameplay } = await import(
                pathToFileURL(sdk("scripts/games/portability.mjs")).href
            );
            const scan = portability(project.dir, project.manifest);
            const result = checkGameplay(project.dir, project.manifest, scan);
            if (scan.checked.length)
                console.log(
                    `Scanned ${scan.checked.slice(0, 6).join(", ")}` +
                        (scan.checked.length > 6
                            ? ` and ${scan.checked.length - 6} more`
                            : "")
                );
            if (scan.uiSeparation === "passed")
                console.log("UI separation passed.");
            for (const finding of result.findings)
                console.log(`  ${finding.code} ${finding.message}`);
            if (result.status !== "passed") return 1;
            console.log(
                "Gameplay passed. The action changed state and the next step matched after JSON restore."
            );
            return 0;
        }
        // A stage named wrongly is said now, not after the build.
        if (typeof flags.only === "string") {
            const { onlyStages } = await import(
                pathToFileURL(sdk("scripts/games/stages.mjs")).href
            );
            const asked = onlyStages(flags.only);
            if (asked.error) throw new UsageError(asked.error, "check");
        }
        if (!flags["no-build"]) {
            const built = await npmRun(project, "build");
            if (built !== 0) {
                console.error(
                    "oncyber: the build failed (above); nothing was checked"
                );
                return 1;
            }
        }
        // The card's picture too, so a publish right after can send this
        // build as it is (passedCheckStands).
        return check(project, { ...flags, thumbnail: true });
    },
    // One thing the game draws, alone: a sheet of six views and what it
    // measures (scripts/games/look.mjs). Seconds, where the check is a
    // minute and a half.
    async look({ args: [file, exportName], flags }, { cwd }) {
        const project = readProject(cwd);
        const { LookProblem, look, lookOptions } = await import(
            pathToFileURL(sdk("scripts/games/look.mjs")).href
        );
        try {
            const { report, lines } = await look({
                dir: project.dir,
                file,
                exportName,
                cwd,
                ...lookOptions(flags),
            });
            console.log(
                flags.json ? JSON.stringify(report, null, 2) : lines.join("\n")
            );
            return 0;
        } catch (error) {
            if (!(error instanceof LookProblem)) throw error;
            console.error(`oncyber: ${error.message}`);
            return 1;
        }
    },
    async login({ args: [code], flags }, context) {
        const site = where(context).site;
        const connection = createSite({ baseUrl: site });
        const again = loginCommand(context);
        // `login <code>` is `login --code <code>`: the code is what matters.
        if (code !== undefined) flags.code = true;
        // A browser can be opened here: plain `login` opens the link in it.
        // Nowhere to open one (a cloud machine, SSH, CI): by link alone.
        const browser = !flags.code && !noBrowserHere(context.env);
        const anonymous = (service, method, input) =>
            connection.rpc(service, method, input, { auth: false });
        const signedIn = ({ userId, path }) =>
            console.log(
                `Signed in to ${site} as ${userId}. Saved to ${path}. Commands here now talk to that site${siteNote(
                    context
                )}.`
            );
        if (code !== undefined) {
            signedIn(
                await finishCodeLogin({ site, code, rpc: anonymous, again })
            );
            return;
        }
        // Already signed in, and the site still takes it: nothing for the
        // person to approve. An agent told to "sign in once" runs this on
        // a machine that already is.
        const saved = savedLogin(site);
        if (saved) {
            const still = await createSite({
                baseUrl: site,
                token: saved.token,
            })
                .rpc("gamePublish", "mine")
                .then(
                    () => true,
                    () => false
                );
            if (still) {
                console.log(
                    `Already signed in to ${site} as ${
                        saved.userId
                    }: nothing to approve. For another account, \`${again.replace(
                        " login",
                        " logout"
                    )}\` first.`
                );
                return;
            }
        }
        // A site from before signing in by link answers `claim` this way.
        // (site.mjs words an unknown method as "does not take games").
        const older = (error) =>
            error?.code === "PUBLISHING_OFF" ||
            /invalid method|no such|404/i.test(String(error?.message));
        // Signing in is one link: opened here where a browser can be, and
        // good on any other device (the person's phone) for a day. The
        // command run again picks the wait back up.
        const rerun = browser ? again : `${again} --code`;
        const waitMs = approvalWaitMs(flags.wait, {
            browser,
            tty: context.tty ?? Boolean(process.stdout.isTTY),
        });
        const seconds = Math.round(waitMs / 1000);
        let waiting = waitingLogin(site);
        if (!waiting) {
            const link = startCodeLogin({ site, paste: !browser });
            if (!browser) {
                // No browser of the person's here (a coding agent in the
                // cloud, SSH): the code they paste back comes first.
                console.log(`Open this link, sign in and click Authorize (it works on any device, for a day):

  ${link}

The page then shows a code. Bring it back here:

  ${again} --code <code>

An agent: give your person this link and ask them to paste back the code
the page shows, then run that command with it. If they only say they
approved, \`${rerun}\` picks the approval up by itself (it waits up to
${seconds} s each time; \`--wait <seconds>\` for longer).`);
                return;
            }
            try {
                // Asked once before a browser opens: does this site sign
                // in by link at all?
                await waitForApproval({
                    site,
                    rpc: anonymous,
                    again,
                    timeoutMs: 0,
                });
            } catch (error) {
                if (!older(error)) throw error;
                // It does not: the browser comes back to this terminal.
                rmSync(pendingLoginPath(), { force: true });
                signedIn(
                    await login({
                        site,
                        rpc: anonymous,
                        again,
                        open: context.open,
                    })
                );
                return;
            }
            console.log(`Opening ${link}`);
            console.log(
                `Sign in there and click Authorize. The same link works on any device (a phone too) and waits a day: if no browser opens here, or the person is elsewhere, give it to them.`
            );
            // Said before the wait, so whoever runs this with a time limit
            // (an agent's shell) knows how long it may sit silent.
            console.log(
                `Waiting for the approval, ${seconds} s at most (\`--wait <seconds>\` for longer; run again, this picks the same link back up)...`
            );
            (context.open ?? openBrowser)(link);
            waiting = { link };
        }
        let done = null;
        try {
            done = await waitForApproval({
                site,
                rpc: anonymous,
                again,
                timeoutMs: waitMs,
            });
        } catch (error) {
            if (!older(error)) throw error;
        }
        if (done) return void signedIn(done);
        console.log(
            browser
                ? `Not approved yet. The link, again (it waits a day, on any device):

  ${waiting.link}

Once the person has approved it, run \`${rerun}\` again; it waits
up to ${seconds} s each time (\`--wait <seconds>\` for longer). (Or they give
you the code the page shows: \`${again} --code <code>\`.)`
                : `Not approved yet. The link, again (it waits a day, on any device):

  ${waiting.link}

Ask the person for the code the page shows after Authorize, then
\`${again} --code <code>\`. Or, once they have approved, run
\`${rerun}\` again; it waits up to ${seconds} s each time.`
        );
        return 3;
    },
    // One site's login, the one this run talks to; --all forgets each.
    logout({ flags }, context) {
        if (flags.all)
            return void console.log(
                forgetCredentials()
                    ? `Removed ${credentialsPath()}`
                    : "No saved login."
            );
        const { site: origin } = where(context);
        const left = () => {
            const others = savedSites();
            return others.length
                ? ` Still signed in to ${others.join(
                      " and "
                  )} (\`npx oncyber logout --all\` forgets every login).`
                : "";
        };
        console.log(
            forgetLogin(origin)
                ? `Signed out of ${origin}.${left()}`
                : `No saved login for ${origin}.${left()}`
        );
    },
    async publish({ flags }, context) {
        const { cwd } = context;
        let project = readProject(cwd);
        // Before the minutes of building and checking, not after.
        const connection = requireLogin(context);
        // A check that passed on this very build, with nothing changed
        // since, stands: no need to build and check the same code again.
        if (!flags.fresh && (await passedCheckStands(project)))
            console.log(
                "oncyber: the last check passed on this build and nothing changed since; publishing it (--fresh builds and checks again)"
            );
        else {
            project = await webgpu(project);
            const built = await npmRun(project, "build");
            if (built !== 0) {
                console.error("oncyber: the build failed; nothing published");
                return 1;
            }
            // The card's picture is taken again from this build.
            const checked = await check(project, {
                ...flags,
                thumbnail: true,
            });
            if (checked !== 0) {
                console.error(
                    "oncyber: the check failed (its findings are above, and in .oncyber/check.json); nothing published"
                );
                return 1;
            }
        }
        const published = await publishGame({
            project,
            site: connection,
            log: console.log,
        });
        await rememberPublished(project, {
            site: connection.baseUrl,
            release: published.release,
        }).catch(() => {
            // Only `oncyber live` reads it, and it can ask the site.
        });
        console.log(
            `${project.id}: published release ${published.release} (${
                published.status ?? "unlisted"
            })`
        );
        console.log(published.link);
        const advice = readAdvice(project);
        if (advice.length) {
            console.log(
                `It is live as it is. ${advice.length} thing${
                    advice.length === 1 ? "" : "s"
                } the check measured would make it start or run better; fix and publish again:`
            );
            for (const one of advice)
                console.log(`  ${one.code}: ${one.message}`);
        }
        // The fast loop from here: drafts into the open page, no publish.
        console.log(
            `To change it from here without publishing: open ${
                connection.baseUrl
            }/games/${
                project.id
            } signed in as this account, then \`npx oncyber live${siteFlagText(
                context
            )} --once --note "what changed"\` after each change swaps it into that page.`
        );
        console.log(
            `Once people have played: \`npx oncyber health${siteFlagText(
                context
            )}\` says how it starts and runs for them, by device.`
        );
    },
    // Drafts of the game's code into its open page, without publishing:
    // docs/games/live.md.
    async live({ flags }, context) {
        const { cwd } = context;
        const project = readProject(cwd);
        const connection = requireLogin(context);
        const { liveDrafts } = await import(
            pathToFileURL(sdk("scripts/games/live-push.mjs")).href
        );
        // A draft carries the code; bigger files are read from the release
        // the game was last published as.
        let published = readPublished(project);
        if (published?.site !== connection.baseUrl) {
            const mine = (await listGames(connection)) ?? [];
            const game = mine.find((one) => one.id === project.id);
            if (!game?.release) {
                console.error(
                    `oncyber: ${project.id} is not published on ${
                        connection.baseUrl
                    }. Live drafts swap code into a published game: run \`npx oncyber publish${siteFlagText(
                        context
                    )}\` once, then this again`
                );
                return 1;
            }
            published = { site: connection.baseUrl, release: game.release };
        }
        const shipped = published.files ? new Set(published.files) : null;
        const wait = Number(flags.wait ?? 30);
        return liveDrafts({
            id: project.id,
            dir: project.dir,
            site: connection.baseUrl,
            token: connection.token,
            once: Boolean(flags.once),
            note: typeof flags.note === "string" ? flags.note : undefined,
            waitMs: Number.isFinite(wait) ? Math.max(0, wait) * 1000 : 30_000,
            assets: releaseFiles(project.id, published.release),
            built: project.out,
            // Unknown when the files were not recorded here: say nothing.
            deployed: (file) => !shipped || shipped.has(file),
        });
    },
    async games({ flags }, context) {
        const connection = requireLogin(context);
        const games = (await listGames(connection)) ?? [];
        if (flags.json) return void console.log(JSON.stringify(games, null, 2));
        if (!games.length)
            return void console.log(
                `No games published on ${connection.baseUrl} by this account.`
            );
        for (const game of games)
            console.log(
                [
                    game.id,
                    game.title,
                    game.status,
                    game.release,
                    game.publishedAt,
                    new URL(
                        game.url ?? `/games/${game.id}`,
                        `${connection.baseUrl}/`
                    ).href,
                ]
                    .filter((value) => value !== undefined && value !== null)
                    .join("  ")
            );
    },
    // In a game's folder the id is the game's own.
    async health({ args: [given], flags }, context) {
        const offline = flags.from !== undefined;
        if (offline && (!flags.from || flags.site !== undefined))
            throw new UsageError(
                "Use --from <report.csv> without --site.",
                "health"
            );
        const connection = offline ? null : requireLogin(context);
        const id = given ?? readProject(context.cwd).id;
        const report = offline
            ? await (
                  await import("./healthImport.mjs")
              ).readExport(resolve(context.cwd, flags.from), id)
            : await gameHealth(connection, id);
        if (flags.json) console.log(JSON.stringify(report, null, 2));
        else console.log(healthLines(report, connection?.baseUrl).join("\n"));
        // Something to fix on the release visitors get: said to a script
        // or an agent the way a failed check is.
        return needsWork(report) ? 1 : 0;
    },
    async unpublish({ args: [id] }, context) {
        const connection = requireLogin(context);
        await unpublishGame(connection, id);
        console.log(
            `${id}: unpublished. Its page no longer loads; the id stays yours.`
        );
    },
    async link({ args: [id, slug], flags }, context) {
        // One or the other: a slug to set, or --clear to give it up.
        if (Boolean(flags.clear) === (slug !== undefined))
            throw new UsageError(
                slug === undefined
                    ? `oncyber link needs the address to give ${id} (\`npx oncyber link ${id} <slug>\`), or --clear to give its address up`
                    : "oncyber link takes a slug or --clear, not both",
                "link"
            );
        const connection = requireLogin(context);
        const linked = await linkGame(connection, id, slug ?? null);
        const address = new URL(
            linked?.url ?? `/games/${id}`,
            `${connection.baseUrl}/`
        ).href;
        console.log(
            linked?.slug
                ? `${id}: its address is now ${address} (/games/${id} still opens it).`
                : `${id}: its link is given up. Its address is ${address}.`
        );
    },
    // A space this account owns or edits: its content and its world
    // script, from files (docs/games/spaces.md). The same procedures the
    // studio and the space's AI sidebar use, with the same rules.
    async world({ args: [what, ...more], flags }, context) {
        const load = (file) => import(pathToFileURL(sdk("scripts", file)).href);
        const usage = (message) => new UsageError(message, "world");
        const KNOWN = ["spaces", "pull", "push", "snapshot", "script"];
        if (!KNOWN.includes(what)) {
            const meant = nearest(what, KNOWN);
            throw usage(
                `oncyber world has no ${what}${
                    meant ? `. Did you mean \`world ${meant}\`?` : ""
                } (${KNOWN.join(", ")})`
            );
        }
        const again = `npx oncyber world${siteFlagText(context)}`;
        // Files are read and written where the command was run.
        const here = (path) => resolve(context.cwd, path);
        const files = {
            readFile: (path) => readFile(here(path), "utf8"),
            writeFile: (path, text) => writeFile(here(path), text, "utf8"),
            exists: (path) => existsSync(here(path)),
        };
        // `script reference` and `script check` read the site's rules only.
        const connection = requireLogin(context);
        const exhibit = (method, input) =>
            connection.rpc("exhibit", method, input);
        const { spaceLines, spaceRef } = await load("world-import.mjs");
        const space = async (given) => {
            if (!given)
                throw usage(
                    `oncyber world ${what} needs a space: its link, its address or its id (\`${again} spaces\` lists yours)`
                );
            return resolveSpace(given, spaceRef, () => exhibit("listMine", {}));
        };
        if (what === "spaces") {
            const mine = await exhibit("listMine", {});
            if (flags.json)
                return void console.log(JSON.stringify(mine, null, 2));
            const lines = spaceLines(mine, connection.baseUrl);
            // The local stack's import is the repository's, not this one's.
            console.log(
                [
                    ...lines.filter((line) => !line.startsWith("Copy one")),
                    `Change one: \`${again} pull <link or id>\`, or its world script: \`${again} script pull <link or id>\``,
                ].join("\n")
            );
            return;
        }
        if (what === "script") {
            const [step, target, file] = more;
            const { scriptCommand } = await load("world-script.mjs");
            const needsSpace = ["pull", "push", "clear"].includes(step);
            const args = [
                step,
                ...(needsSpace
                    ? [await space(target)]
                    : target
                    ? [target]
                    : []),
                ...(file ? [file] : []),
                ...(typeof flags.name === "string"
                    ? ["--name", flags.name]
                    : []),
                ...(flags.rewind ? ["--rewind"] : []),
            ];
            return scriptCommand(
                args,
                (method, input) =>
                    connection.rpc("worldScripts", method, input),
                { baseUrl: connection.baseUrl, ...files }
            );
        }
        const [target, file] = more;
        const { contentCommand } = await load("world-content.mjs");
        return contentCommand(
            [what, await space(target), ...(file ? [file] : [])],
            exhibit,
            { baseUrl: connection.baseUrl, again, ...files }
        );
    },
    docs({ args: [topic], flags }) {
        if (flags.list) {
            for (const { name, title } of topicList())
                console.log(`${name.padEnd(22)}${title}`);
            console.log(
                `\nRead one with \`npx oncyber docs <name>\`; with no name, the guide. The files, to search: ${sdk(
                    "docs/games"
                )}`
            );
            return;
        }
        process.stdout.write(OUTSIDE_NOTE + readTopic(topic).text);
    },
};

/**
 * A space's id from what a person has of it: its id, its link (`/<link>`)
 * or its address on the site. A link is looked up among the account's own
 * spaces; an id is taken as it is, and the site says if it is not theirs.
 */
export async function resolveSpace(given, spaceRef, listMine) {
    const ref = spaceRef(given);
    if (!ref) throw new Error(`not a space's link, address or id: ${given}`);
    if (ref.id && !ref.maybeLink) return ref.id;
    const { spaces = [] } = (await listMine()) ?? {};
    const name = (ref.link ?? ref.id).toLowerCase();
    const found = spaces.find(
        (one) =>
            one.id === ref.id ||
            String(one.info?.customLink ?? "").toLowerCase() === name
    );
    if (found) return found.id;
    if (ref.id) return ref.id;
    throw new Error(
        `none of this account's spaces is at /${ref.link}. \`npx oncyber world spaces\` lists them, with their ids`
    );
}

/**
 * Run the command. Resolves with the exit code.
 *
 * @param {string[]} argv the arguments after `oncyber`
 */
export async function main(
    argv,
    { cwd = process.cwd(), env = process.env, open, tty } = {}
) {
    try {
        const parsed = parseArgs(argv);
        if (parsed.command === "help")
            return void console.log(
                parsed.args[0] ? commandHelp(parsed.args[0]) : HELP
            );
        if (parsed.command === "version") return void console.log(version());
        // --site <url|name> chooses the site for this run, ahead of
        // everything else that can (auth.mjs `chosenSite`).
        const siteFlag =
            typeof parsed.flags.site === "string"
                ? parsed.flags.site
                : undefined;
        return (
            (await commands[parsed.command](parsed, {
                cwd,
                env,
                siteFlag,
                open,
                tty,
            })) ?? 0
        );
    } catch (error) {
        // A saved login the site no longer takes: the command that signs
        // in to this site again, as it is typed here.
        if (
            error instanceof SiteError &&
            error.code === "NOT_SIGNED_IN" &&
            // The site answered: there was a login, and it was refused.
            error.status
        ) {
            const context = { cwd, env, siteFlag: siteFlagOf(argv) };
            throw new Error(
                `${
                    where(context).site
                } did not accept the saved login (it may have expired). Run \`${loginCommand(
                    context
                )}\` again`
            );
        }
        if (!(error instanceof UsageError)) throw error;
        // The mistake, then only what it takes to type it right: the
        // whole help would push the one line that matters off the screen.
        console.error(`oncyber: ${error.message}\n${usageHint(error)}`);
        return 2;
    }
}

/** The value of --site in a command line, read without parsing the rest. */
function siteFlagOf(argv) {
    const at = argv.findIndex(
        (word) => word === "--site" || word.startsWith("--site=")
    );
    if (at < 0) return undefined;
    return argv[at].includes("=") ? argv[at].split(/=(.*)/s)[1] : argv[at + 1];
}
