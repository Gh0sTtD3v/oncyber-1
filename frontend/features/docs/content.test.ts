/** @jest-environment node */
import {
    aboutPage,
    allDocs,
    faqOf,
    guideForSite,
    llmsFullText,
    llmsText,
    publishSite,
    siteNote,
} from "./content";

const ORIGIN = "https://www.oncyber.com";
const PREVIEW = "https://oncyber-git-dev-oncyber.vercel.app";

describe("faqOf", () => {
    it("reads each question with its answer as plain text", () => {
        expect(
            faqOf(
                [
                    "# Title",
                    "",
                    "Intro.",
                    "",
                    "## Is it free?",
                    "",
                    "Yes. See the [Studio](/studio) and `this`.",
                    "",
                    "## Not a question",
                    "",
                    "Skipped.",
                    "",
                    "## Empty?",
                    "",
                ].join("\n")
            )
        ).toEqual([
            {
                question: "Is it free?",
                answer: "Yes. See the Studio and this.",
                markdown: "Yes. See the [Studio](/studio) and `this`.",
            },
        ]);
    });
});

describe("the about page", () => {
    it("opens with a statement, then questions and answers", () => {
        const page = aboutPage();
        expect(page.title).toBe("About Oncyber");
        expect(page.lead).toMatch(/^Oncyber is a place on the web/);
        expect(page.faq.length).toBeGreaterThanOrEqual(8);
        expect(page.faq[0].question).toBe("What is Oncyber?");
        for (const { answer } of page.faq) {
            expect(answer.length).toBeGreaterThan(20);
            expect(answer).not.toMatch(/[[\]`]/);
        }
        // Answers keep their links for the page itself.
        expect(
            page.faq.find((entry) => /make a space/.test(entry.question))
                .markdown
        ).toContain("[Studio](/studio)");
    });

    it("is not one of the docs pages", () => {
        expect(allDocs().map((doc) => doc.slug)).not.toContain("about");
        expect(allDocs().every((doc) => doc.faq === undefined)).toBe(true);
    });
});

describe("llmsText", () => {
    it("lists the product, the docs and the featured spaces", () => {
        const text = llmsText(ORIGIN, [
            {
                title: "6529 Museum District",
                href: "/6529om",
                creator: "@6529",
                description: "The first district\nof OM.",
            },
            {
                title: "Starry [Night]",
                href: "/spaces/abc",
                creator: "rayan_oncyber",
            },
        ]);
        expect(text).toContain("## Featured spaces");
        expect(text).toContain(
            `- [6529 Museum District](${ORIGIN}/6529om) by @6529: The first district of OM.`
        );
        // Names keep their underscores; brackets cannot break the link.
        expect(text).toContain(
            `- [Starry Night](${ORIGIN}/spaces/abc) by rayan_oncyber`
        );
        expect(text).toContain(`${ORIGIN}/llms-full.txt`);
        expect(text).toContain(`[About](${ORIGIN}/about)`);
    });

    it("directs game makers to the lobby phone controls on both sites", () => {
        for (const site of ["", PREVIEW]) {
            const text = llmsText(ORIGIN, [], site);
            expect(text).toContain("lobby thumbpad");
            expect(text).toContain("bridge.touchTurn");
        }
    });

    it("leaves the section out when no space could be read", () => {
        expect(llmsText(ORIGIN)).not.toContain("## Featured spaces");
    });
});

describe("publishing destinations", () => {
    it("keeps preview commands specific to explicit tests", () => {
        const text = llmsText(ORIGIN, [], PREVIEW);
        expect(text).toContain("Only use it for an explicit test");
        expect(text).toContain(`"oncyber": { "site": "${PREVIEW}" }`);
        expect(text.indexOf(`--site ${PREVIEW}`)).toBeLessThan(
            text.indexOf("## Product")
        );
    });

    it("shows how to start a test project on the preview", () => {
        const guide = allDocs().find((doc) => doc.slug === "build-a-game");
        const text = guideForSite(guide?.body ?? "", PREVIEW);
        expect(text.startsWith(`> This site is ${PREVIEW}`)).toBe(true);
        expect(text).toContain(
            `npx oncyber@latest new <id> --name "Its Name" --site ${PREVIEW}`
        );
        expect(text).toContain(`\`${PREVIEW}/games/<id>\``);
        expect(text).not.toContain("prints its link on oncyber.io");
        expect(text).not.toContain("`https://oncyber.io/games/<id>`");
        // Production reads the guide as it is written.
        expect(guideForSite(guide?.body ?? "", "")).toBe(guide?.body);
    });

    it("offers both platforms before sign-in and keeps existing releases on their site", () => {
        const site = publishSite(ORIGIN, {
            NEXT_PUBLIC_VERCEL_ENV: "production",
        });
        expect(siteNote(site)).toEqual([]);
        const guide = allDocs().find((doc) => doc.slug === "build-a-game");
        for (const text of [
            llmsText(ORIGIN, [], site),
            guideForSite(guide?.body ?? "", site),
        ]) {
            expect(text).toContain("Where should I publish this?");
            expect(text).toContain("stock /about prompt");
            expect(text).toContain("Reuse a valid login");
            expect(text).toContain("Build and test without signing in");
            expect(text).toContain("--site https://oo.gg");
            expect(text).toContain("--site https://www.oncyber.com");
            expect(text).toContain("keep the original site");
            expect(text.indexOf("Wait for their answer")).toBeLessThan(
                text.indexOf("npx oncyber login --site <site>")
            );
            expect(text).toContain("npx oncyber publish --site <site>");
        }
    });

    it("is the deployment's own address anywhere else", () => {
        expect(
            publishSite(PREVIEW, { NEXT_PUBLIC_VERCEL_ENV: "preview" })
        ).toBe(PREVIEW);
        expect(publishSite("http://localhost:13000", {})).toBe(
            "http://localhost:13000"
        );
    });
});

describe("llmsFullText", () => {
    it("holds every page with its address", () => {
        const text = llmsFullText(ORIGIN);
        expect(text).toContain(`Source: ${ORIGIN}/about`);
        expect(text).toContain("## Is Oncyber free?");
        for (const doc of allDocs())
            expect(text).toContain(
                `Source: ${ORIGIN}/docs${doc.slug ? `/${doc.slug}` : ""}`
            );
    });
});

describe("in-app docs", () => {
    it("lists the game rules for coding agents in /llms.txt", () => {
        const text = llmsText("https://example.test");
        expect(text).toContain(
            "- [What a good game does](https://example.test/docs/good-game.md):"
        );
    });

    it("sends an agent making a game to the SDK's guide first", () => {
        const text = llmsText("https://example.test");
        expect(text).toContain("https://example.test/games/llms.txt");
        expect(text.indexOf("## Building a game")).toBeLessThan(
            text.indexOf("## Docs")
        );
        const guide = allDocs().find((doc) => doc.slug === "build-a-game");
        expect(guide?.body).toContain("## Required of every game");
        expect(guide?.body).toContain(
            "## Areas: open the page when you use one"
        );
    });

    it("serves the game rules with their checks", () => {
        const page = allDocs().find((doc) => doc.slug === "good-game");
        expect(page?.body).toContain("## The rules, in order");
        expect(page?.body).toContain("pnpm games:check");
    });
});

test("llms.txt leads with publishing and says no clone is needed for it", () => {
    const text = llmsText("https://oncyber.io");
    const lines = text.split("\n");
    expect(lines[2]).toMatch(/^> .*publish a game/);
    expect(text).toContain("never to\npublish a game");
    expect(text.indexOf("## Where to publish")).toBeLessThan(
        text.indexOf("Run Oncyber locally")
    );
});
