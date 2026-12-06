import { isMadeBase, madeCode, readMadeCode, type MadeFigure } from "./made";

/**
 * The procedural avatars a visitor can pick. Kept free of the generator's
 * code so menus can list them without loading it.
 *
 * These avatars have no model file. Each is known by a same-origin path
 * that nothing is ever fetched from; the lobby recognises the path and
 * builds the avatar instead.
 */
export interface ProceduralAvatarEntry {
    id: string;
    name: string;
    url: string;
    image: string;
    description: string;
    /**
     * Set for an avatar made from a figure and a style (`figure/`) rather
     * than generated whole: the style's id. Every such avatar wears the
     * bodysuit and the figure's one head of hair.
     */
    figure?: string;
}

const PATH = "/avatars/procedural/";

export const PROCEDURAL_AVATARS: ProceduralAvatarEntry[] = [
    {
        id: "figure",
        name: "Figure",
        url: `${PATH}figure`,
        image: "/lobby/avatars/figure.png",
        description:
            "The Stagehand: dark swept hair, in the white bodysuit with a black stripe down its back.",
        figure: "stagehand",
    },
    {
        id: "usher",
        name: "Usher",
        url: `${PATH}usher`,
        image: "/lobby/avatars/usher.png",
        description:
            "The Stagehand's colleague: brown hair, in the same white bodysuit.",
        figure: "usher",
    },
    {
        id: "runner",
        name: "Runner",
        url: `${PATH}runner`,
        image: "/lobby/avatars/runner.png",
        description:
            "A set runner with a radio on her belt. Generated in code: no model file.",
    },
    {
        id: "stagehand",
        name: "Stagehand",
        url: `${PATH}stagehand`,
        image: "/lobby/avatars/stagehand.png",
        description:
            "A stagehand with headphones round his neck. Generated in code: no model file.",
    },
];

/** The procedural avatar a URL stands for, or null for any other URL. */
export function proceduralAvatarId(url: string | undefined | null) {
    if (!url) return null;
    let path = url;
    try {
        path = new URL(url, "https://oncyber.invalid").pathname;
    } catch {
        return null;
    }
    if (!path.startsWith(PATH)) return null;
    const id = path.slice(PATH.length);
    return PROCEDURAL_AVATARS.some((entry) => entry.id === id) ? id : null;
}

/** The largest variation number a figure avatar's URL may carry. */
export const FIGURE_LOOKS = 9999;

/**
 * A figure avatar's URL, as a variation of its style: 0 is the style as
 * drawn, any other whole number another person of the same character,
 * a little different in look, body and height (see `figure/vary.ts`).
 * The URL is the whole description, so everyone who sees the avatar
 * builds the same one: the figure as that person, in the bodysuit and
 * the hair every figure avatar wears.
 */
export function figureAvatarUrl(id: string, look = 0) {
    const entry = PROCEDURAL_AVATARS.find((item) => item.id === id);
    if (!entry?.figure) return null;
    const n = Math.floor(look);
    return n > 0 && n <= FIGURE_LOOKS ? `${entry.url}?look=${n}` : entry.url;
}

/**
 * Which variation of a figure avatar's character someone is, from what
 * they are known by (an account's id, a wallet's address): the same
 * number for the same name wherever it is worked out, from 1 to
 * `FIGURE_LOOKS`. So a visitor is the same person on every visit, and
 * two visitors are seldom the same one.
 */
export function figureLookFor(who: string) {
    let hash = 0x811c9dc5;
    for (let i = 0; i < who.length; i++)
        hash = Math.imul(hash ^ who.charCodeAt(i), 0x01000193);
    hash ^= hash >>> 15;
    hash = Math.imul(hash, 0x2c1b3c6d);
    hash ^= hash >>> 12;
    return 1 + ((hash >>> 0) % FIGURE_LOOKS);
}

/**
 * What a URL says to build, if it stands for a figure avatar: the style
 * and the variation of it. Null for any other URL. (An older URL may say
 * more, of hair and clothes there no longer are: that is not read.)
 */
export function figureAvatarOf(url: string | undefined | null) {
    const id = proceduralAvatarId(url);
    const entry = id && PROCEDURAL_AVATARS.find((item) => item.id === id);
    if (!entry?.figure) return null;
    let look = 0;
    let made: MadeFigure | null = null;
    try {
        const query = new URL(url, "https://oncyber.invalid").searchParams;
        const n = Number(query.get("look"));
        if (Number.isInteger(n) && n > 0 && n <= FIGURE_LOOKS) look = n;
        if (isMadeBase(entry.id))
            made = readMadeCode(query.get("made"), entry.id);
    } catch {
        look = 0;
    }
    // A made avatar is the person its sliders say, not a variation.
    return made
        ? { id: entry.id, style: entry.figure, look: 0, made }
        : { id: entry.id, style: entry.figure, look };
}

/**
 * The address of an avatar made with the sliders (made.ts): its
 * character's, saying how it was made. It is also what the avatar is
 * saved as.
 */
export function madeAvatarUrl(made: MadeFigure) {
    return `${PATH}${made.base}?made=${madeCode(made)}`;
}

/** What an address says was made with the sliders, or null. */
export const madeAvatarOf = (url: string | undefined | null) =>
    figureAvatarOf(url)?.made ?? null;
