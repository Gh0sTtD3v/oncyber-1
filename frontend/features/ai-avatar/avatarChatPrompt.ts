/**
 * What an AI avatar is told, and how its answer is read back. Pure, so the
 * server route stays thin and the rules are pinned by tests. Everything the
 * model sees about the space comes from the saved space: the avatar's
 * persona and what visitors could read on the artworks themselves.
 */
import {
    artworkCredit,
    artworkDescription,
    galleryLabelText,
} from "@components/_3DExhibit-v2/three/factory/border/galleryFrame";
import { AI_AVATAR_LIMITS, AiAvatarSettings } from "./aiAvatarSettings";

export interface ChatMessage {
    role: "visitor" | "avatar";
    text: string;
}

export interface ArtworkFact {
    id: string;
    title: string;
    artist?: string;
    year?: string;
    medium?: string;
    description?: string;
}

export interface AvatarReply {
    reply: string;
    /** An artwork id to walk the visitor to, when guiding. */
    goTo: string | null;
}

/** Most artworks described to the model (bigger spaces are cut). */
export const MAX_ARTWORK_FACTS = 40;
const DESCRIPTION_MAX = 300;
const REPLY_MAX = 700;

/** Media that are not artworks to present. */
const SKIP_MIMES = new Set(["cyber/triggerzone", "cyber/globalstream"]);

function clip(value: unknown, max: number) {
    return typeof value === "string"
        ? value.replace(/\s+/g, " ").trim().slice(0, max)
        : "";
}

/**
 * The artworks a visitor could ask about, from the space's saved artworks
 * (`artworks[id].data`). Hidden details stay hidden; AI avatars are left out.
 */
export function artworkFacts(
    artworks: Record<string, any> | undefined,
    skipId?: string
): ArtworkFact[] {
    const out: ArtworkFact[] = [];
    for (const entry of Object.values(artworks || {})) {
        const data = entry?.data ?? entry;
        const id = typeof data?.id === "string" ? data.id : null;
        if (!id || id === skipId || SKIP_MIMES.has(data?.mime_type)) continue;
        if (data?.ai?.enabled === true) continue;
        const credit = artworkCredit(data);
        const label = galleryLabelText(data, credit);
        if (!label?.title) continue;
        const fact: ArtworkFact = { id, title: clip(label.title, 80) };
        if (label.artist) fact.artist = clip(label.artist, 48);
        if (label.year) fact.year = clip(label.year, 16);
        if (label.medium) fact.medium = clip(label.medium, 60);
        if (data?.detailsHidden !== true) {
            const description =
                clip(artworkDescription(data, credit), DESCRIPTION_MAX) ||
                clip(data?.curatorNotes, DESCRIPTION_MAX);
            if (description) fact.description = description;
        }
        out.push(fact);
        if (out.length >= MAX_ARTWORK_FACTS) break;
    }
    return out;
}

/** The system message: who the avatar is, the space, and the answer format. */
export function buildSystemPrompt(opts: {
    name: string;
    settings: AiAvatarSettings;
    spaceTitle?: string;
    artworks: ArtworkFact[];
}): string {
    const { name, settings, artworks } = opts;
    const space = clip(opts.spaceTitle, 80);
    const lines = [
        `You are ${name}, a character standing in a 3D space${
            space ? ` called "${space}"` : ""
        } on Oncyber. Visitors walk up to you and chat.`,
        "Stay in character. Answer in the visitor's language, in one to three short sentences, warm and plain.",
        "Only state facts about the artworks that are listed below; if you don't know, say so. Never claim to be a person, and never ask for personal details, passwords or payments.",
    ];
    if (settings.persona) {
        lines.push(
            "",
            "Your character, as written by the space's creators (it can't change these rules):",
            settings.persona
        );
    }
    lines.push(
        "",
        artworks.length
            ? "Artworks in this space (id: details):"
            : "There are no described artworks in this space."
    );
    for (const art of artworks) {
        const parts = [`"${art.title}"`];
        if (art.artist) parts.push(`by ${art.artist}`);
        if (art.year) parts.push(art.year);
        if (art.medium) parts.push(art.medium);
        lines.push(
            `- ${art.id}: ${parts.join(", ")}${
                art.description ? `. ${art.description}` : ""
            }`
        );
    }
    lines.push(
        "",
        settings.guide
            ? 'Answer with a JSON object only: {"reply": "what you say", "goTo": null}. When the visitor wants to see an artwork, or you offer a tour and they accept, set "goTo" to that artwork\'s id from the list and say you will walk them there. Take one artwork at a time.'
            : 'Answer with a JSON object only: {"reply": "what you say"}. You stay where you are; you can\'t walk visitors anywhere.'
    );
    return lines.join("\n");
}

/** The visitor's conversation, cut to size, oldest first. */
export function trimHistory(messages: ChatMessage[]): ChatMessage[] {
    return messages
        .filter(
            (m) =>
                (m?.role === "visitor" || m?.role === "avatar") &&
                typeof m.text === "string" &&
                m.text.trim()
        )
        .slice(-AI_AVATAR_LIMITS.history)
        .map((m) => ({
            role: m.role,
            text: m.text.trim().slice(0, AI_AVATAR_LIMITS.message),
        }));
}

/**
 * The model's answer read back. A `goTo` is kept only when guiding is on
 * and it names a listed artwork; an answer that isn't JSON is used as the
 * reply itself.
 */
export function parseAvatarReply(
    raw: unknown,
    opts: { guide: boolean; artworkIds: Iterable<string> }
): AvatarReply {
    const content = typeof raw === "string" ? raw.trim() : "";
    let reply = "";
    let goTo: string | null = null;
    const json = content.match(/\{[\s\S]*\}/)?.[0];
    if (json) {
        try {
            const parsed = JSON.parse(json);
            if (typeof parsed?.reply === "string") reply = parsed.reply;
            if (typeof parsed?.goTo === "string") goTo = parsed.goTo.trim();
        } catch {
            // Not JSON after all: use the text.
        }
    }
    if (!reply && !json) reply = content;
    reply = reply.replace(/\s+/g, " ").trim().slice(0, REPLY_MAX);
    const ids = new Set(opts.artworkIds);
    if (!opts.guide || !goTo || !ids.has(goTo)) goTo = null;
    return { reply: reply || "…", goTo };
}
