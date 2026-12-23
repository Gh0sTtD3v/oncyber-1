import {
    pagePreview,
    pastedLinkQuery,
    pastedWorldCard,
    pastedWorldHref,
    worldCandidates,
} from "./pastedLink";

const preview =
    "https://oncyber-git-claude-project-thread-1g3igp-oncyber.vercel.app";

describe("pastedWorldHref", () => {
    it("takes a game link on this same address", () => {
        expect(
            pastedWorldHref(
                `${preview}/games/luna-luna-1987`,
                `${preview}/?lobby=1`
            )
        ).toBe("/games/luna-luna-1987");
    });

    it("takes a space link from oncyber.io or oncyber.com, with its query", () => {
        expect(
            pastedWorldHref("https://oncyber.io/twinflames?x=1", `${preview}/`)
        ).toBe("/twinflames?x=1");
        expect(
            pastedWorldHref("www.oncyber.com/spaces/abc", "http://localhost/")
        ).toBe("/spaces/abc");
        expect(pastedWorldHref("/games/ace", `${preview}/`)).toBe("/games/ace");
    });

    it("takes another branch preview's path", () => {
        expect(
            pastedWorldHref(
                "https://oncyber-git-dev-oncyber.vercel.app/games/ace",
                "https://oncyber.com/"
            )
        ).toBe("/games/ace");
    });

    it("refuses other sites, plain words and pages that aren't worlds", () => {
        const here = "https://oncyber.com/";
        expect(pastedWorldHref("https://example.com/games/ace", here)).toBe(
            null
        );
        expect(pastedWorldHref("https://oncyber.evil.vercel.app/x", here)).toBe(
            null
        );
        expect(pastedWorldHref("twin flames", here)).toBe(null);
        expect(pastedWorldHref("twinflames", here)).toBe(null);
        expect(pastedWorldHref("https://oncyber.com/", here)).toBe(null);
        expect(pastedWorldHref("https://oncyber.com/about", here)).toBe(null);
        expect(pastedWorldHref("https://oncyber.com/docs/a", here)).toBe(null);
        expect(pastedWorldHref("https://oncyber.com/games/mine", here)).toBe(
            null
        );
        expect(pastedWorldHref("javascript:alert(1)", here)).toBe(null);
    });

    it("ignores the world you are already in", () => {
        expect(
            pastedWorldHref(
                "https://oncyber.com/twinflames",
                "https://oncyber.com/twinflames"
            )
        ).toBe(null);
    });
});

describe("pastedWorldCard", () => {
    it("uses the page's own title and cover", () => {
        const html = `<head><meta property="og:title" content="Luna Luna &amp; friends | oncyber"/>
<meta property="og:image" content="https://cdn.example/cover.jpg"/></head>`;
        const card = pastedWorldCard("/games/luna", pagePreview(html));
        expect(card.title).toBe("Luna Luna & friends");
        expect(card.imageUrls).toEqual(["https://cdn.example/cover.jpg"]);
        expect(card.href).toBe("/games/luna");
    });

    it("falls back to the address", () => {
        expect(pastedWorldCard("/games/luna-luna-1987?x=1").title).toBe(
            "luna-luna-1987"
        );
    });
});

it("pastedLinkQuery spots web addresses", () => {
    expect(pastedLinkQuery("https://oncyber.com/a")).toBe(true);
    expect(pastedLinkQuery("oncyber.io/a")).toBe(true);
    expect(pastedLinkQuery("luna")).toBe(false);
});

it("a page with only the site's title is named by its address", () => {
    expect(
        pastedWorldCard("/games/luna-luna-1987", { title: "oncyber: forever" })
            .title
    ).toBe("luna-luna-1987");
});

it("a bare name is also tried as a game id", () => {
    expect(worldCandidates("/luna-luna-1987")).toEqual([
        "/luna-luna-1987",
        "/games/luna-luna-1987",
    ]);
    expect(worldCandidates("/ace?x=1")).toEqual(["/ace?x=1", "/games/ace?x=1"]);
    expect(worldCandidates("/games/ace")).toEqual(["/games/ace"]);
});
