// `oncyber docs [topic]`: the pages a game's author reads, from the copy
// this package carries.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { nearest } from "./args.mjs";
import { PACKED, SDK, sdk } from "./paths.mjs";

/** Every topic and its file, relative to the SDK folder. */
export function topics() {
    const pages = {
        guide: "games/llms.txt",
        brief: "games/BRIEF.md",
        games: "docs/games.md",
    };
    for (const file of readdirSync(sdk("docs/games")).sort())
        if (file.endsWith(".md"))
            pages[file.slice(0, -3)] = `docs/games/${file}`;
    return pages;
}

/** The text of a topic; the guide (games/llms.txt) when none is named. */
export function readTopic(topic = "guide") {
    const pages = topics();
    const name = topic.replace(/^docs\/games\//, "").replace(/\.md$/, "");
    const file = Object.hasOwn(pages, name) ? pages[name] : null;
    if (!file || !existsSync(sdk(file))) {
        const meant = nearest(name, Object.keys(pages));
        throw new Error(
            `no page named ${topic}.${
                meant ? ` Did you mean \`npx oncyber docs ${meant}\`?` : ""
            } Pages: ${Object.keys(pages).join(", ")}`
        );
    }
    return { file, text: readFileSync(sdk(file), "utf8") };
}

/**
 * Every topic with what its page is about: its first heading. What
 * `oncyber docs --list` prints, so a page is chosen by its subject.
 */
export function topicList() {
    return Object.entries(topics()).map(([name, file]) => {
        const heading = existsSync(sdk(file))
            ? /^# +(.+)$/m.exec(readFileSync(sdk(file), "utf8"))?.[1]
            : null;
        return { name, file, title: TITLES[name] ?? heading?.trim() ?? file };
    });
}

/** Pages whose first heading does not say what they are for. */
const TITLES = {
    guide: "Building a game for Oncyber: start here",
    brief: "The brief: what a game is, written before its code (the template)",
    games: "Games in Oncyber: an overview",
};

/** Said above a page read outside the repository: where its paths are. */
export const OUTSIDE_NOTE = PACKED
    ? `> You are reading this through the \`oncyber\` command, outside the Oncyber
> repository. Paths such as \`docs/games/...\` and \`games/runtime/src/...\`
> are in this package's copy: ${SDK}
> Read a page with \`npx oncyber docs <name>\` (\`npx oncyber docs --list\`).
> Where a page says \`pnpm games:check <id>\`, run \`npx oncyber check\` in the
> game's folder; for \`pnpm games:publish <id>\`, \`npx oncyber publish\`. Where
> it says \`oncyber <command>\`, that is \`npx oncyber <command>\`. Your game is the
> current folder, not \`games/<id>/\`, and it builds to \`dist/\`.

`
    : "";
