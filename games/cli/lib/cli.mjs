// The `oncyber` command. docs/games/publishing.md is the contract for the
// commands that talk to the site.
import { readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import {
    HELP,
    UsageError,
    commandHelp,
    parseArgs,
    usageHint,
} from "./args.mjs";
import {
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

const commands = {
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
            name: typeof flags.name === "string" ? flags.name : id,
            site,
        });
        const at = relative(cwd, target) || ".";
        // The check needs a browser: say so now, not after the first build.
        const browser = hasPlaywright({ dir: target })
            ? ""
            : `
  npm install --save-dev playwright && npx playwright install chromium
                        once: the check runs the game in a real browser`;
        console.log(`${at}/ created: the starter game, ${
            files.length
        } files. It passes \`npx oncyber check\` as it is. Next:
  cd ${at} && npm install${browser}
  npx oncyber docs      how a game fits Oncyber, and the helper for each thing
  npx oncyber dev       the game alone, on a local port
  Rewrite BRIEF.md for your game, then change src/world.js (the world),
  src/round.js (the rules), src/match.js (the party's match) and
  src/ui.css with src/ui.js (the interface: draw your game's own).
  npx oncyber look src/world.js createLantern
                        one thing you shaped, alone, from six sides, with
                        its numbers: seconds, each time you change it
  npx oncyber check     builds, then checks; done is this exiting 0
  npx oncyber login     once (add --code where no browser reaches you)
  npx oncyber publish   build, check, upload; prints the game's link
  npx oncyber live      your drafts, live in your open game page
The game's package.json names the site these talk to ("oncyber": { "site":
"${site}" }${
            site === STARTER_SITE ? ", the games beta" : ""
        }), so none of them needs --site.`);
    },
    dev: ({ rest }, { cwd }) => npmRun(readProject(cwd), "dev", rest),
    build: (_, { cwd }) => npmRun(readProject(cwd), "build"),
    // The check holds the code as it is now: it builds first, so an edit
    // since the last build is never passed on an old one.
    async check({ flags }, { cwd }) {
        const project = readProject(cwd);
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
        const connection = createSite({ baseUrl: where(context).site });
        const again = loginCommand(context);
        // `login <code>` is `login --code <code>`: the code is what matters.
        if (code !== undefined) flags.code = true;
        if (flags.code && code === undefined) {
            const link = startCodeLogin({ site: connection.baseUrl });
            console.log(`Open this link, sign in and approve (it waits a day):

  ${link}

The page shows a code. Then run:

  ${again} --code <code>

An agent: give the link to your person and ask them for the code. The code
is only good on this machine, so it is safe to paste in a chat.`);
            return;
        }
        const signedIn = ({ userId, path }) =>
            console.log(
                `Signed in to ${
                    connection.baseUrl
                } as ${userId}. Saved to ${path}. Commands here now talk to that site${siteNote(
                    context
                )}.`
            );
        if (flags.code) {
            signedIn(
                await finishCodeLogin({
                    site: connection.baseUrl,
                    code,
                    rpc: (service, method, input) =>
                        connection.rpc(service, method, input, {
                            auth: false,
                        }),
                    again,
                })
            );
            return;
        }
        signedIn(
            await login({
                site: connection.baseUrl,
                rpc: (service, method, input) =>
                    connection.rpc(service, method, input, { auth: false }),
                again,
            })
        );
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
        const project = readProject(cwd);
        // Before the minutes of building and checking, not after.
        const connection = requireLogin(context);
        // A check that passed on this very build, with nothing changed
        // since, stands: no need to build and check the same code again.
        if (!flags.fresh && (await passedCheckStands(project)))
            console.log(
                "oncyber: the last check passed on this build and nothing changed since; publishing it (--fresh builds and checks again)"
            );
        else {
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
            }?live signed in as this account, then \`npx oncyber live${siteFlagText(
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
        const connection = requireLogin(context);
        const id = given ?? readProject(context.cwd).id;
        const report = await gameHealth(connection, id);
        if (flags.json) console.log(JSON.stringify(report, null, 2));
        else console.log(healthLines(report, connection.baseUrl).join("\n"));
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
 * Run the command. Resolves with the exit code.
 *
 * @param {string[]} argv the arguments after `oncyber`
 */
export async function main(
    argv,
    { cwd = process.cwd(), env = process.env } = {}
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
            (await commands[parsed.command](parsed, { cwd, env, siteFlag })) ??
            0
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
