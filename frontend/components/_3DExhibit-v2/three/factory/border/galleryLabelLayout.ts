// tokens-ok-file: label paint drawn in the 3D scene.
import { LABEL_DEPTH, type GalleryLabelText } from "./galleryFrame";

export type LabelIcon = "x" | "instagram" | "website";
export type LabelLine = {
    text: string;
    font: string;
    size: number;
    baseline: "alphabetic" | "top";
    x: number;
    y: number;
    color: string;
};
export type LabelLayout = {
    width: number;
    height: number;
    background: string;
    lines: LabelLine[];
    icons: { icon: LabelIcon; x: number; y: number; size: number }[];
};

/**
 * The label's typeface. The batch registers this family from the brand's
 * Aeonik when the build has it, else from the open Open Sans; until it has
 * loaded, the system sans stands in.
 */
export const LABEL_FAMILY = "Oncyber Label";
const FAMILY = `'${LABEL_FAMILY}', 'Helvetica Neue', Arial, sans-serif`;
/** Matte, warm white card stock. */
export const PLAIN_PLATE_COLOR = "#f4f2ed";

/** Card width in layout units; the world size scales it. */
export const LABEL_UNITS = 640;
const PAD = 48;
const INK = "#161616";
const SOFT = "#4f4b45";
const FAINT = "#6f6b64";
/** Type sizes in layout units, largest to smallest. */
export const LABEL_SIZES = {
    artist: 42,
    /** The title when it leads (no artist). */
    lead: 40,
    title: 34,
    detail: 25,
    note: 25,
    description: 23,
    link: 21,
} as const;

/**
 * A museum wall label: the artist as the headline, the title in italic with
 * its year, then the medium and collection in a smaller, quieter size. With
 * no artist, the title leads. The card grows to fit its lines.
 */
export function layoutGalleryLabel(
    label: GalleryLabelText,
    measure: (font: string, text: string) => number
): LabelLayout {
    const width = LABEL_UNITS;
    const maxWidth = width - PAD * 2;
    const lines: LabelLine[] = [];
    const icons: LabelLayout["icons"] = [];
    const font = (size: number, weight = 400, italic = false) =>
        `${italic ? "italic " : ""}${weight} ${size}px ${FAMILY}`;
    const add = (
        text: string,
        f: string,
        size: number,
        x: number,
        y: number,
        color: string
    ) => {
        lines.push({
            text,
            font: f,
            size,
            baseline: "alphabetic",
            x,
            y,
            color,
        });
    };

    let y = PAD;
    // The previous line's descent, so the next gap is measured from ink.
    let last = 0;
    const next = (size: number, gap: number) => {
        y += (lines.length ? last + gap : 0) + size * 0.74;
        last = size * 0.26;
    };

    const S = LABEL_SIZES;
    if (label.artist) {
        const f = font(S.artist, 500);
        next(S.artist, 0);
        add(
            fit(label.artist, maxWidth, (v) => measure(f, v)),
            f,
            S.artist,
            PAD,
            y,
            INK
        );
        if (label.artistNote) {
            const n = font(S.note);
            next(S.note, 10);
            add(
                fit(label.artistNote, maxWidth, (v) => measure(n, v)),
                n,
                S.note,
                PAD,
                y,
                FAINT
            );
        }
    }

    const titleSize = label.artist ? S.title : S.lead;
    if (label.title) {
        const f = font(titleSize, 400, true);
        const upright = font(titleSize);
        const year = label.year ? ", " + label.year : "";
        const titleLines = wrap(label.title, maxWidth, (v) => measure(f, v), 3);
        titleLines.forEach((text, i) => {
            next(titleSize, i === 0 ? (label.artist ? 22 : 0) : 9);
            add(text, f, titleSize, PAD, y, INK);
            if (year && i === titleLines.length - 1) {
                const end = PAD + measure(f, text);
                if (end + measure(upright, year) <= width - PAD) {
                    // A hair of space so the italic overhang doesn't touch the comma.
                    add(
                        year,
                        upright,
                        titleSize,
                        end + titleSize * 0.06,
                        y,
                        INK
                    );
                } else {
                    next(titleSize, 9);
                    add(label.year!, upright, titleSize, PAD, y, INK);
                }
            }
        });
    } else if (label.year) {
        const f = font(titleSize);
        next(titleSize, 22);
        add(label.year, f, titleSize, PAD, y, INK);
    }

    const details = [label.medium, label.collection].filter(
        Boolean
    ) as string[];
    details.forEach((detail, i) => {
        const f = font(S.detail);
        next(S.detail, i === 0 ? 20 : 9);
        add(
            fit(detail, maxWidth, (v) => measure(f, v)),
            f,
            S.detail,
            PAD,
            y,
            SOFT
        );
    });

    if (label.description) {
        const f = font(S.description);
        wrap(label.description, maxWidth, (v) => measure(f, v), 4).forEach(
            (text, i) => {
                next(S.description, i === 0 ? 24 : 8);
                add(text, f, S.description, PAD, y, SOFT);
            }
        );
    }

    const links: { icon: LabelIcon; text: string }[] = [];
    if (label.links?.x) links.push({ icon: "x", text: "@" + label.links.x });
    if (label.links?.instagram)
        links.push({ icon: "instagram", text: "@" + label.links.instagram });
    if (label.links?.website)
        links.push({ icon: "website", text: label.links.website });
    if (links.length) {
        const f = font(S.link);
        const iconSize = S.link;
        const item = (link: (typeof links)[number]) =>
            iconSize + 9 + measure(f, link.text);
        // One row when they fit, else one per line.
        const together =
            links.reduce((sum, link) => sum + item(link), 0) +
                (links.length - 1) * 26 <=
            maxWidth;
        let x = PAD;
        links.forEach((link, i) => {
            if (i === 0 || !together) {
                next(S.link, i === 0 ? 26 : 10);
                x = PAD;
            }
            icons.push({ icon: link.icon, x, y: y - 16, size: iconSize });
            const room = width - PAD - (x + iconSize + 9);
            add(
                fit(link.text, room, (v) => measure(f, v)),
                f,
                S.link,
                x + iconSize + 9,
                y,
                SOFT
            );
            x += item(link) + 26;
        });
    }

    const height = Math.max(
        Math.round(width * 0.34),
        Math.ceil(y + last + PAD - 4)
    );
    return { width, height, background: PLAIN_PLATE_COLOR, lines, icons };
}

/**
 * Match the face to the measured lines, keeping the card's bottom edge
 * (level with the frame's) and its wall plane.
 */
export function fitPlacardRect<
    T extends {
        x: number;
        y: number;
        z: number;
        w: number;
        h: number;
        bottom?: number;
    }
>(rect: T, layout: Pick<LabelLayout, "width" | "height">): T {
    const h = (rect.w * layout.height) / layout.width;
    // The card grows or shrinks upward: its bottom edge stays put.
    const bottom = rect.bottom ?? rect.y - rect.h / 2;
    const y = bottom + h / 2;
    return {
        ...rect,
        h,
        y,
        z: rect.z + (h - rect.h) * LABEL_DEPTH,
    };
}

function fit(text: string, max: number, measure: (value: string) => number) {
    if (measure(text) <= max) return text;
    const chars = Array.from(text.normalize("NFC"));
    while (chars.length > 1 && measure(chars.join("") + "…") > max) chars.pop();
    return chars.join("").trimEnd() + "…";
}

function wrap(
    text: string,
    max: number,
    measure: (value: string) => number,
    count = 2
) {
    const lines: string[] = [];
    let line = "";
    for (const word of text.split(" ")) {
        const candidate = line ? line + " " + word : word;
        if (measure(candidate) <= max || !line) line = candidate;
        else {
            lines.push(line);
            line = word;
        }
    }
    if (line) lines.push(line);
    if (lines.length > count)
        return [
            ...lines.slice(0, count - 1),
            lines.slice(count - 1).join(" "),
        ].map((value) => fit(value, max, measure));
    return lines.map((value) => fit(value, max, measure));
}
