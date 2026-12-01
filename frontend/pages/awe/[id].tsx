import type { GetServerSidePropsContext } from "next";
import dynamic from "next/dynamic";
import Head from "next/head";
import { nodeEnv } from "@env";
import { publicFetch } from "@utils/net/publicFetch";
import {
    isAweWorldId,
    type EmbeddedRuntime,
} from "@features/content-host/runtime";

const EmbeddedExperience = dynamic(
    () => import("@features/content-host/EmbeddedExperience"),
    { ssr: false }
);

export default function AweWorld({
    runtime,
    title,
}: {
    runtime: EmbeddedRuntime;
    title: string;
}) {
    return (
        <>
            <Head>
                <title>{title} · Oncyber</title>
            </Head>
            <EmbeddedExperience runtime={runtime} title={title} />
        </>
    );
}

const TITLE_TTL_MS = 10 * 60 * 1000;
const TITLE_MAX = 200;
const titles = new Map<string, { title: string; until: number }>();

const ENTITIES: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
};

/** The share title a world's own page declares, as plain text. */
export function shareTitle(html: string): string {
    const tag = html.match(
        /<meta\b[^>]*\bproperty=["']og:title["'][^>]*>/i
    )?.[0];
    const content = tag?.match(/\bcontent=(?:"([^"]*)"|'([^']*)')/i);
    const raw = content?.[1] ?? content?.[2] ?? "";
    return raw
        .replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, dec, hex, name) =>
            dec
                ? String.fromCodePoint(Number(dec))
                : hex
                ? String.fromCodePoint(parseInt(hex, 16))
                : ENTITIES[name.toLowerCase()] ?? all
        )
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 160);
}

/**
 * A published world's title, read from the page the player serves for it:
 * null when the player says there is no such world, "" when it could not
 * be read (the visitor still gets to play, under the world's id).
 */
async function worldTitle(id: string): Promise<string | null> {
    const kept = titles.get(id);
    if (kept && kept.until > Date.now()) return kept.title;
    try {
        const url = new URL(
            `/play/${id}`,
            nodeEnv.AWE_PLAYER_ORIGIN || "https://awe.box"
        );
        const response = await publicFetch(url.href, {
            accept: "text/html",
            maxBytes: 2 * 1024 * 1024,
            maxRedirects: 0,
            timeoutMs: 5000,
        });
        if (response.status === 404 || response.status === 403) return null;
        if (response.status !== 200) return "";
        const title = shareTitle(response.body.toString("utf8"));
        if (title) {
            if (titles.size >= TITLE_MAX) titles.clear();
            titles.set(id, { title, until: Date.now() + TITLE_TTL_MS });
        }
        return title;
    } catch {
        return "";
    }
}

export async function getServerSideProps({
    params,
}: Pick<GetServerSidePropsContext, "params">) {
    const id = params?.id;
    if (!isAweWorldId(id)) return { notFound: true };

    const found = await worldTitle(id);
    if (found === null) return { notFound: true };
    const title = found || id;

    // The guest player checks anonymous access to the published world.
    // Only the path segment selects content. Never forward query parameters.
    return {
        props: {
            title,
            runtime: {
                kind: "awe-app" as const,
                url: `https://awe.box/play/${id}`,
            },
            lobbyWorld: true,
        },
    };
}
