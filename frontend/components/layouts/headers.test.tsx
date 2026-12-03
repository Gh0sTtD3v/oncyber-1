/** @jest-environment jsdom */
import React from "react";
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import Headers, {
    fontPreloadsFor,
    HOME_TITLE,
    showsOwnImage,
    SITE_TITLE,
} from "./headers";
import { siteOrigin } from "@utils/siteOrigin";

let mockRouter: { pathname: string; query: Record<string, string> };
jest.mock("next/router", () => ({ useRouter: () => mockRouter }));
jest.mock("next/head", () => ({
    __esModule: true,
    default: ({ children }) => <>{children}</>,
}));

beforeEach(() => {
    process.env.NEXT_PUBLIC_LICENSED_FONTS = "1";
});
afterAll(() => {
    delete process.env.NEXT_PUBLIC_LICENSED_FONTS;
});

function preloads(pathname: string, query: Record<string, string> = {}) {
    mockRouter = { pathname, query };
    const container = document.createElement("div");
    const root = createRoot(container);
    act(() => root.render(<Headers />));
    const links = Array.from(
        container.querySelectorAll('link[rel="preload"]')
    ).map((link) => ({
        href: link.getAttribute("href"),
        as: link.getAttribute("as"),
        type: link.getAttribute("type"),
        crossOrigin: link.getAttribute("crossorigin"),
    }));
    act(() => root.unmount());
    return links;
}

test("world pages, including the lobby's hidden world frame, preload no font", () => {
    expect(preloads("/[slug]", { slug: "rift" })).toEqual([]);
    expect(
        preloads("/[slug]", { slug: "rift", __lobbyAttempt: "a".repeat(24) })
    ).toEqual([]);
    expect(preloads("/spaces/[id]", { id: "abc" })).toEqual([]);
    expect(preloads("/gl/[id]", { id: "abc" })).toEqual([]);
});

test("the landing and lobby preload the one Oncyber Sans file they show", () => {
    const landing = [
        {
            href: "/fonts/Allo/Allo-Variable.woff2",
            as: "font",
            type: "font/woff2",
            crossOrigin: "",
        },
    ];
    expect(preloads("/")).toEqual(landing);
    expect(preloads("/", { lobby: "1" })).toEqual(landing);
    expect(preloads("/landing-carousel")).toEqual(landing);
});

test("other pages, and profile pages under /[slug], keep the previous set", () => {
    for (const links of [
        preloads("/studio"),
        preloads("/[slug]", { slug: "@artist" }),
    ]) {
        expect(links).toHaveLength(4);
        expect(new Set(links.map((link) => link.href)).size).toBe(4);
        expect(links[0]).toEqual({
            href: "/fonts/Allo/Allo-Variable.woff2",
            as: "font",
            type: "font/woff2",
            crossOrigin: "",
        });
        expect(links[3].type).toBe("font/ttf");
    }
});

test("without a router it falls back to the previous set", () => {
    expect(fontPreloadsFor(undefined)).toHaveLength(4);
});

test("a build without the licensed fonts preloads only the open ones", () => {
    delete process.env.NEXT_PUBLIC_LICENSED_FONTS;
    expect(preloads("/").map((link) => link.href)).toEqual([
        "/fonts/Allo/Allo-Variable.woff2",
    ]);
    const other = preloads("/studio").map((link) => link.href);
    expect(other).toEqual(["/fonts/Allo/Allo-Variable.woff2"]);
});

test("the Oncyber Sans preload is the file globals.css uses", () => {
    delete process.env.NEXT_PUBLIC_LICENSED_FONTS;
    const [link] = preloads("/studio");
    expect(link.type).toBe("font/woff2");
    const css = require("fs").readFileSync(
        require("path").join(__dirname, "../../styles/globals.css"),
        "utf8"
    );
    expect(css).toContain(`url("${link.href}") format("woff2")`);
});

function renderedHead(pathname = "/") {
    mockRouter = { pathname, query: {} };
    const container = document.createElement("div");
    const root = createRoot(container);
    act(() => root.render(<Headers />));
    const meta = (selector: string) =>
        container.querySelector(selector)?.getAttribute("content");
    const result = {
        title: container.querySelector("title")?.textContent,
        ogTitle: meta('meta[property="og:title"]'),
        twitterTitle: meta('meta[name="twitter:title"]'),
        ogImage: meta('meta[property="og:image"]'),
        twitterImage: meta('meta[name="twitter:image"]'),
        twitterCard: meta('meta[name="twitter:card"]'),
    };
    act(() => root.unmount());
    return result;
}

test("the tab and search title says what the site is; the link preview keeps the oncyber: forever card", () => {
    const head = renderedHead();
    expect(HOME_TITLE).toBe("oncyber: open metaverse for the creative ones");
    expect(head.title).toBe(HOME_TITLE);
    expect(SITE_TITLE).toBe("oncyber: forever");
    expect(head.ogTitle).toBe(SITE_TITLE);
    expect(head.twitterTitle).toBe(SITE_TITLE);
    expect(head.twitterCard).toBe("summary_large_image");
    expect(head.ogImage).toMatch(/^https?:\/\/.+\/brand\/share-card\.png$/);
    expect(head.twitterImage).toBe(head.ogImage);
});

test("the preview image URL is absolute for each deployment", () => {
    expect(
        siteOrigin({
            VERCEL_ENV: "production",
            VERCEL_PROJECT_PRODUCTION_URL: "www.oncyber.com",
        })
    ).toBe("https://www.oncyber.com");
    expect(siteOrigin({ VERCEL_ENV: "production" })).toBe(
        "https://www.oncyber.com"
    );
    expect(
        siteOrigin({
            VERCEL_ENV: "preview",
            VERCEL_BRANCH_URL: "oncyber-git-x-oncyber.vercel.app",
            VERCEL_URL: "oncyber-abc123-oncyber.vercel.app",
        })
    ).toBe("https://oncyber-git-x-oncyber.vercel.app");
    expect(siteOrigin({})).toBe("http://localhost:13000");
});

function headOf(pathname: string) {
    mockRouter = { pathname, query: {} };
    const container = document.createElement("div");
    const root = createRoot(container);
    act(() => root.render(<Headers />));
    const result = {
        title: container.querySelector("title")?.textContent,
        description: container
            .querySelector('meta[name="description"]')
            ?.getAttribute("content"),
        canonical: container
            .querySelector('link[rel="canonical"]')
            ?.getAttribute("href"),
        ogUrl: container
            .querySelector('meta[property="og:url"]')
            ?.getAttribute("content"),
        siteName: container
            .querySelector('meta[property="og:site_name"]')
            ?.getAttribute("content"),
        jsonLd: container.querySelector('script[type="application/ld+json"]')
            ?.textContent,
    };
    act(() => root.unmount());
    return result;
}

test("the home page names its own address and describes the site once", () => {
    const head = headOf("/");
    expect(head.title).toBe(HOME_TITLE);
    expect(head.canonical).toMatch(/^https:\/\/[^/]+\/$/);
    expect(head.ogUrl).toBe(head.canonical);
    expect(head.siteName).toBe("oncyber");
    const types = JSON.parse(head.jsonLd)["@graph"].map(
        (node) => node["@type"]
    );
    expect(types).toEqual(["Organization", "WebSite"]);
    expect(headOf("/about").jsonLd).toBeUndefined();
});

test("pages that repeated the home title say which page they are", () => {
    const about = headOf("/about");
    expect(about.title).toMatch(/^About oncyber/);
    expect(about.description).not.toBe(headOf("/").description);
    expect(about.canonical).toMatch(/\/about$/);
    expect(headOf("/privacy").title).toBe("Privacy notice · oncyber");
    expect(headOf("/studio").title).toBe("Studio · oncyber");
});

test("pages that set their own address, or should have none, get no default", () => {
    // Spaces, profiles and docs name theirs; a missing link is not indexed.
    for (const pathname of ["/[slug]", "/spaces/[id]", "/docs/[[...slug]]"])
        expect(headOf(pathname).canonical).toBeUndefined();
    expect(headOf("/destinations").canonical).toBeUndefined();
});

test("the share card's size is claimed only where the share card is the image", () => {
    const width = (pathname: string, query: Record<string, string> = {}) => {
        mockRouter = { pathname, query };
        const container = document.createElement("div");
        const root = createRoot(container);
        act(() => root.render(<Headers />));
        const value = container
            .querySelector('meta[property="og:image:width"]')
            ?.getAttribute("content");
        act(() => root.unmount());
        return value;
    };
    expect(width("/")).toBe("1200");
    expect(width("/[slug]", { slug: "@6529" })).toBe("1200");
    expect(width("/[slug]", { slug: "frahm-gallery" })).toBeUndefined();
    expect(width("/spaces/[id]", { id: "abc" })).toBeUndefined();
    // Templates preview with their own cover too.
    expect(width("/destinations/[id]", { id: "x1" })).toBeUndefined();
    expect(width("/mints/[slug]", { slug: "x1" })).toBeUndefined();
    expect(showsOwnImage("/about")).toBe(false);
});

test("a page that found nothing names no address", () => {
    mockRouter = { pathname: "/", query: {} };
    const container = document.createElement("div");
    const root = createRoot(container);
    act(() => root.render(<Headers notFound />));
    expect(container.querySelector('link[rel="canonical"]')).toBeNull();
    expect(container.querySelector('meta[property="og:url"]')).toBeNull();
    act(() => root.unmount());
});
