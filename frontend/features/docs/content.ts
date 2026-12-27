import fs from "fs";
import path from "path";

/** Server-only: reads the Markdown docs in frontend/content/docs. */

export interface DocPage {
    slug: string;
    title: string;
    description: string;
    order: number;
    body: string;
    /** Questions and answers, when the page is written as them (`faq: true`). */
    faq?: FaqEntry[];
}

/** Markdown as plain text: links keep their words, marks go. */
function plain(markdown: string): string {
    return markdown
        .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
        .replace(/[`*_]/g, "")
        .replace(/\s+/g, " ")
        .trim();
}

/** A name or description as one line that cannot break a Markdown link. */
function oneLine(text: string): string {
    return String(text ?? "")
        .replace(/[[\]()]/g, "")
        .replace(/\s+/g, " ")
        .trim();
}

export interface FaqEntry {
    question: string;
    /** The answer as plain text. */
    answer: string;
    /** The answer as written, with its links. */
    markdown: string;
}

/** Each "## Question?" heading with the text under it. */
export function faqOf(body: string): FaqEntry[] {
    return body
        .split(/^## /m)
        .slice(1)
        .map((section) => {
            const [heading, ...rest] = section.split("\n");
            const markdown = rest.join("\n").trim();
            return {
                question: plain(heading),
                answer: plain(markdown),
                markdown,
            };
        })
        .filter(({ question, answer }) => question.endsWith("?") && answer);
}

/** The about page (/about): what Oncyber is, in plain words. */
export interface AboutPage {
    title: string;
    description: string;
    /** The opening statement, before the questions. */
    lead: string;
    faq: FaqEntry[];
    /** The whole page as Markdown, for llms-full.txt. */
    body: string;
}

export function aboutPage(): AboutPage {
    const page = parse(
        "about",
        fs.readFileSync(path.join(process.cwd(), "content", "about.md"), "utf8")
    );
    const [opening] = page.body.split(/^## /m);
    return {
        title: page.title,
        description: page.description,
        lead: plain(opening.replace(/^# .*$/m, "")),
        faq: faqOf(page.body),
        body: page.body,
    };
}

const DIR = path.join(process.cwd(), "content", "docs");

function parse(slug: string, raw: string): DocPage {
    const match = raw.match(/^---\n([\s\S]*?)\n---\n/);
    const meta: Record<string, string> = {};
    (match?.[1] || "").split("\n").forEach((line) => {
        const [key, ...rest] = line.split(":");
        if (key && rest.length) meta[key.trim()] = rest.join(":").trim();
    });
    const body = match ? raw.slice(match[0].length) : raw;
    return {
        slug,
        title: meta.title || slug,
        description: meta.description || "",
        order: Number(meta.order) || 0,
        body,
        ...(meta.faq === "true" ? { faq: faqOf(body) } : {}),
    };
}

export function allDocs(): DocPage[] {
    return fs
        .readdirSync(DIR)
        .filter((file) => file.endsWith(".md"))
        .map((file) => {
            const name = file.replace(/\.md$/, "");
            return parse(
                name === "index" ? "" : name,
                fs.readFileSync(path.join(DIR, file), "utf8")
            );
        })
        .sort((a, b) => a.order - b.order);
}

/** The plain-text index agents read at /llms.txt. */
export interface FeaturedSpace {
    title: string;
    href: string;
    creator?: string;
    description?: string;
}

/** Only add deployment-specific instructions on development and preview sites. */
export function publishSite(
    origin: string,
    env: Record<string, string | undefined> = {
        NEXT_PUBLIC_VERCEL_ENV: process.env.NEXT_PUBLIC_VERCEL_ENV,
    }
) {
    return env.NEXT_PUBLIC_VERCEL_ENV === "production" ? "" : origin;
}

export function siteNote(site: string) {
    if (!site) return [];
    return [
        `This site is ${site}. Only use it for an explicit test on this deployment.`,
        `For that test, substitute ${site} for \`<site>\` in every command.`,
        `Start a test project with \`npx oncyber@latest new <id> --name "Its Name" --site ${site}\`.`,
        `That stores \`"oncyber": { "site": "${site}" }\` in the test project.`,
        "",
    ];
}

export function guideForSite(body: string, site: string) {
    if (!site) return body;
    const note = siteNote(site)
        .map((line) => (line ? `> ${line}` : ""))
        .join("\n");
    const here = body.replace(
        `\`<site>/games/<id>\``,
        `\`${site}/games/<id>\``
    );
    return `${note}\n${here}`;
}

export function llmsText(
    origin: string,
    featured: FeaturedSpace[] = [],
    site = ""
) {
    const docs = allDocs();
    return [
        "# Oncyber",
        "",
        "> Make and visit 3D spaces and games on the web. To publish a game or",
        "> a 3D experience, use the `oncyber` command: no copy of this",
        "> project's code is needed.",
        "",
        "Oncyber is an open-source home for 3D spaces on the web: galleries,",
        "worlds people build in the browser, and a shared lobby where everyone",
        "meets and travels between them with the same identity and avatar.",
        "Each page below is also available as Markdown by adding .md to its URL.",
        "",
        "## Where to publish",
        "",
        "Asked to publish a game or experience? First look at the folder you",
        "work in: if it holds a 3D project (a three.js scene, a game, a Vite or",
        "plain HTML app), say in one line which one you found and that you",
        "will publish it, and go on unless the person says otherwise. If it",
        "holds none, ask what they want to make, or make what they described.",
        "",
        "Build and test without signing in. When the creator is ready to publish,",
        "confirm the destination if the only clue is the stock /about prompt,",
        'which says "on Oncyber". Honor any site the creator explicitly chose.',
        "If the destination is unclear, ask",
        '"Where should I publish this? OO (oo.gg) is for games. Oncyber (oncyber.com)',
        'is for art, galleries and social hangouts." Wait for their answer.',
        "Both use the same SDK. For updates, keep the original site. If the request",
        "and project disagree, confirm the destination before publishing.",
        "",
        "Replace `<site>` in the commands with the chosen URL. Use `--site https://oo.gg`",
        "for OO or `--site https://www.oncyber.com` for Oncyber. Use the same site",
        "for sign-in and publishing. If publishing is unavailable, explain why and",
        "stop. Never switch sites or publish to both without permission.",
        "Publishing creates a shareable draft. Homepage placement is separate.",
        "",
        ...siteNote(site),
        "Asked to publish on either platform, or to make a game or any",
        `interactive 3D experience for it? Read ${origin}/games/llms.txt first`,
        "and do every step yourself with the `oncyber` command (npm package",
        "`oncyber`, Node 22.18 or newer): the person you work for types",
        "nothing. Only sign in on the chosen platform. Reuse a valid login.",
        "If the CLI asks for approval, have the creator click",
        "Authorize on the link `npx oncyber login --site <site>` prints (it also opens it",
        "where it can). Give them that link every time: it works on any",
        "device, their phone too, and for a day. Working in the cloud (no",
        "browser of theirs on your machine)? Ask them to paste back the code",
        "the page shows after Authorize, then run `npx oncyber login --site <site> --code",
        '<code>`. If the command says "not approved yet", run it again: it',
        "waits on the same link. A three.js",
        "project they already",
        'made: follow the guide\'s "Bring an experience you already made". From',
        'an empty folder: `npx oncyber@latest new <id> --name "Its Name"`',
        "(add `--experience` for a place, not a game), `cd <id> && npm install`, `npm install",
        "--save-dev playwright`, `npx oncyber check` (1 to 3 minutes: give it",
        "a long timeout), `npx oncyber login --site <site>`, `npx oncyber publish --site <site>` (prints",
        "the link visitors open).",
        "",
        "On phones, keep the SDK's lobby thumbpad. Declare movement, jump",
        "and run in `runtime.input` and keep the starter's `bridge.touchTurn`.",
        "Drag the view to steer independently. See `npx oncyber docs devices`.",
        "",
        "Asked to change a space someone already has here (its artworks, its",
        "layout, a game or moving things on top of it)? The same guide's",
        '"Change a space you already have": `npx oncyber world spaces`, then',
        "`world pull`/`push` for its content and `world script` for code that",
        "runs on it.",
        "",
        "Clone the Oncyber repository only to change Oncyber itself (the",
        '"Run Oncyber locally" and "Contribute" pages below), never to',
        "publish a game.",
        "",
        "## Product",
        "",
        `- [Explore spaces](${origin}/): staff picks and the most visited spaces; search by name, creator or collection with ${origin}/?q=<words>`,
        `- [The lobby](${origin}/?lobby=1): the shared 3D world where visitors meet, chat, talk and travel to spaces together`,
        `- [Studio](${origin}/studio): build a gallery or a world in the browser and publish it, for free`,
        `- [About](${origin}/about): what Oncyber is, in plain questions and answers, and where to find the team`,
        `- A space lives at ${origin}/<its-link> or ${origin}/spaces/<id>; a creator's profile at ${origin}/@<name>`,
        `- [Sitemap](${origin}/sitemap.xml): every public space`,
        "",
        ...(featured.length
            ? [
                  "## Featured spaces",
                  "",
                  ...featured.map(
                      (space) =>
                          `- [${oneLine(space.title)}](${origin}${space.href})${
                              space.creator
                                  ? ` by ${oneLine(space.creator)}`
                                  : ""
                          }${
                              space.description
                                  ? `: ${oneLine(space.description).slice(
                                        0,
                                        160
                                    )}`
                                  : ""
                          }`
                  ),
                  "",
              ]
            : []),
        "## Everything in one file",
        "",
        `- [All docs](${origin}/llms-full.txt): every page below, in full`,
        "",
        "## Docs",
        "",
        ...docs.map(
            (doc) =>
                `- [${doc.title}](${origin}/docs${
                    doc.slug ? `/${doc.slug}` : ""
                }.md): ${doc.description}`
        ),
        "",
    ].join("\n");
}

/** Every docs page in full, in one file, served at /llms-full.txt. */
export function llmsFullText(origin: string) {
    const docs = allDocs();
    const home = docs.find((doc) => !doc.slug);
    return [
        "# Oncyber docs",
        "",
        `> ${home?.description || ""}`,
        "",
        "---",
        "",
        `Source: ${origin}/about`,
        "",
        aboutPage().body.trim(),
        "",
        ...docs.flatMap((doc) => [
            "---",
            "",
            `Source: ${origin}/docs${doc.slug ? `/${doc.slug}` : ""}`,
            "",
            doc.body.trim(),
            "",
        ]),
    ].join("\n");
}
