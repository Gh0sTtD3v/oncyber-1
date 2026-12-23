/**
 * tokens-ok-file: frame and label paint drawn in the 3D scene.
 *
 * Artwork frames: one model for every style. A style is the moulding's
 * profile (flat, gallery, the lobby's carved gold, a shadow box, thin
 * metal); width, depth and padding (the passe-partout between frame and
 * art) work the same for all of them. Laid out from the artwork's own size
 * so portrait, square, landscape and very wide images all frame alike.
 *
 * Stored on the artwork as `data.frame`. The frame colour stays in
 * `data.borderColor`, so a client that doesn't know `frame` still draws its
 * flat border in that colour, recolouring works the same for every style,
 * and a space without `frame` renders exactly as before (the classic flat
 * border).
 *
 * Everything here is plain math so the engine and Studio share it.
 */

/** Frame styles, in the order Studio offers them. */
export const FRAME_STYLES = [
    "flat",
    "gallery",
    // Shown as "Renaissance": the lobby's carved gilt frame.
    "lobby",
    "shadowbox",
    "metal",
] as const;

/**
 * No frame at all (shown as "No frame"). Stored only so a frameless
 * artwork can keep its wall label and frame settings; a client that
 * doesn't know it draws the artwork borderless, as its colour says.
 */
export const BARE_FRAME = "bare";

export type FrameStyle = (typeof FRAME_STYLES)[number] | typeof BARE_FRAME;

export interface ArtworkFrame {
    style: FrameStyle;
    /** Frame width, % of the artwork's reference side. */
    width?: number;
    /** Relief: how far the frame stands proud, 1 is the style's own depth. */
    depth?: number;
    /** Padding between frame and art, % of the reference side; 0 is none. */
    padding?: number;
    /** Padding colour, "#rrggbb". */
    paddingColor?: string;
    /**
     * Frame shape: "image" follows the artwork's own proportions; "square"
     * hangs it in a 1:1 frame with the art cropped to fill it (images and
     * videos only).
     */
    fit?: GalleryFit;
    /** Show a wall label with the title and artist, when the art has a title. */
    label?: boolean;
    /** Round the wall label's corners. */
    labelRounded?: boolean;
    /**
     * Optional gallery credit typed by the artist, mostly for uploaded art
     * that has no on-chain metadata. Any field left empty falls back to the
     * artwork's own data (title) or is left off the label.
     */
    credit?: GalleryCredit | null;
    /** @deprecated the first gallery frames' padding; read as `padding`. */
    mat?: boolean;
    /** @deprecated read as `padding`. */
    matWidth?: number;
    /** @deprecated read as `paddingColor`. */
    matColor?: string;
}

export type GalleryFit = "image" | "square";
export interface GalleryCredit {
    /** Artist name, the label's headline. */
    artist?: string;
    /** Where the artist is based, e.g. "New York". */
    location?: string;
    /** Artwork title; the artwork's own title when empty. */
    title?: string;
    /** Year or date of the work, e.g. "2024" or "2021–23". */
    year?: string;
    /** Medium, e.g. "Oil on canvas" or "Generative code"; inferred when empty. */
    medium?: string;
    /** X handle, without the "@". */
    x?: string;
    /** Instagram handle, without the "@". */
    instagram?: string;
    /** Optional artwork description; shortened on the wall label. */
    description?: string;
    /** Website, without "https://". */
    website?: string;
}

export const GALLERY_CREDIT_FIELDS = [
    "artist",
    "location",
    "title",
    "year",
    "medium",
    "x",
    "instagram",
    "website",
    "description",
] as const;

/** Longest value kept per credit field. */
export const GALLERY_CREDIT_MAX: Record<keyof GalleryCredit, number> = {
    artist: 48,
    location: 48,
    title: 80,
    year: 16,
    medium: 60,
    x: 15,
    instagram: 30,
    website: 200,
    description: 240,
};

/** A frame with every setting filled in (see normalizeFrame). */
export type GalleryFrame = Required<
    Omit<ArtworkFrame, "credit" | "mat" | "matWidth" | "matColor">
> & {
    credit: GalleryCredit | null;
};

/** Each style's own width, depth, padding and colour. */
export const FRAME_STYLE_DEFAULTS: Record<
    FrameStyle,
    { width: number; depth: number; padding: number; color: string }
> = {
    bare: { width: 0.5, depth: 1, padding: 0, color: "#141414" },
    flat: { width: 3, depth: 1, padding: 0, color: "#141414" },
    gallery: { width: 5, depth: 1, padding: 12, color: "#141414" },
    lobby: { width: 16, depth: 1, padding: 0, color: "#b8832e" },
    shadowbox: { width: 2, depth: 1, padding: 10, color: "#2b2724" },
    metal: { width: 1.2, depth: 1, padding: 6, color: "#b9bcbf" },
};

export const GALLERY_FRAME_DEFAULTS: GalleryFrame = {
    style: "gallery",
    width: FRAME_STYLE_DEFAULTS.gallery.width,
    depth: FRAME_STYLE_DEFAULTS.gallery.depth,
    padding: FRAME_STYLE_DEFAULTS.gallery.padding,
    paddingColor: "#ece8e1",
    fit: "image",
    label: false,
    labelRounded: true,
    credit: null,
};

export const GALLERY_FRAME_LIMITS = {
    width: [0.5, 25],
    depth: [0.3, 3],
    padding: [0, 30],
} as const;

/** Frame colours offered in Studio, for every style. */
export const GALLERY_FRAME_COLORS = [
    "#141414",
    "#5d4e43",
    "#cba781",
    "#f2f0eb",
    "#b8832e",
    "#b9bcbf",
];

/** Colours each style offers first in Studio; the first is its default. */
export const FRAME_STYLE_COLORS: Record<FrameStyle, string[]> = {
    bare: [],
    flat: ["#141414", "#f2f0eb", "#5d4e43", "#cba781", "#8b1e24"],
    gallery: ["#141414", "#f2f0eb", "#5d4e43", "#cba781", "#3b2a20"],
    // Gilded: gold, old gold, silver leaf, bronze, ebony.
    lobby: ["#b8832e", "#8a6a2f", "#b9bcbf", "#8c5a35", "#2a2420"],
    shadowbox: ["#2b2724", "#141414", "#f2f0eb", "#cba781", "#5d4e43"],
    metal: ["#b9bcbf", "#c9a54e", "#8c5a35", "#2a2a2c", "#d8d4cc"],
};

/** Styles drawn as polished metal; Studio shows their swatches as metal. */
export const METALLIC_STYLES: readonly FrameStyle[] = ["lobby", "metal"];

/** The frame colour: the artwork's frame colour, or near-black. */
export function galleryMouldingColor(borderColor: unknown) {
    return hex(borderColor, GALLERY_FRAME_COLORS[0]);
}

/** Padding colours offered in Studio; the first is the default. */
export const GALLERY_PADDING_COLORS = [
    "#ece8e1",
    "#d9d4cc",
    "#fbfaf7",
    "#1c1c1c",
];

const HEX = /^#[0-9a-f]{6}$/i;

function clamp(value: number, [min, max]: readonly [number, number]) {
    return Math.min(max, Math.max(min, value));
}

function num(value: unknown, fallback: number) {
    return typeof value === "number" && Number.isFinite(value)
        ? value
        : fallback;
}

function hex(value: unknown, fallback: string) {
    return typeof value === "string" && HEX.test(value)
        ? value.toLowerCase()
        : fallback;
}

export function isFrameStyle(style: unknown): style is FrameStyle {
    return (
        style === BARE_FRAME ||
        (FRAME_STYLES as readonly unknown[]).includes(style)
    );
}

/**
 * The frame with defaults filled in and values clamped, or null when the
 * artwork uses the classic flat border (no `frame`, or a style this version
 * doesn't know). The first gallery frames' mat settings read as padding.
 */
export function normalizeFrame(frame: unknown): GalleryFrame | null {
    if (frame == null || typeof frame !== "object") return null;

    const it = frame as ArtworkFrame;

    if (!isFrameStyle(it.style)) return null;

    const style = it.style;
    const own = FRAME_STYLE_DEFAULTS[style];
    const limits = GALLERY_FRAME_LIMITS;

    const legacyPadding = it.mat === false ? 0 : num(it.matWidth, own.padding);

    return {
        style,
        width: clamp(num(it.width, own.width), limits.width),
        depth: clamp(num(it.depth, own.depth), limits.depth),
        padding: clamp(num(it.padding, legacyPadding), limits.padding),
        paddingColor: hex(
            it.paddingColor,
            hex(it.matColor, GALLERY_FRAME_DEFAULTS.paddingColor)
        ),
        fit: it.fit === "square" ? "square" : "image",
        label: it.label === true,
        labelRounded:
            typeof it.labelRounded === "boolean"
                ? it.labelRounded
                : GALLERY_FRAME_DEFAULTS.labelRounded,
        credit: normalizeCredit(it.credit),
    };
}

/** What a frame is stored as: no defaults, no legacy mat fields. */
export function storedFrame(frame: GalleryFrame): ArtworkFrame {
    const out: ArtworkFrame = {
        style: frame.style,
        width: frame.width,
        depth: frame.depth,
        padding: frame.padding,
        paddingColor: frame.paddingColor,
        fit: frame.fit,
        label: frame.label,
        labelRounded: frame.labelRounded,
    };
    if (frame.credit) out.credit = frame.credit;
    return out;
}

function cleanInstagram(value: string) {
    return value
        .replace(/^https?:\/\//i, "")
        .replace(/^(?:www\.)?instagram\.com\//i, "")
        .replace(/^@+/, "")
        .replace(/[/?#].*$/, "")
        .replace(/[^A-Za-z0-9_.]/g, "");
}

function cleanHandle(value: string) {
    return value
        .replace(/^https?:\/\//i, "")
        .replace(/^(www\.)?(x|twitter)\.com\//i, "")
        .replace(/^@+/, "")
        .replace(/[/?#].*$/, "")
        .replace(/[^A-Za-z0-9_]/g, "");
}

/** "https://www.jarlan.com/" → "jarlan.com"; keeps a path. */
function cleanWebsite(value: string) {
    return value
        .replace(/^https?:\/\//i, "")
        .replace(/^www\./i, "")
        .replace(/\/+$/, "")
        .replace(/\s+/g, "");
}

/**
 * The artwork's own details (`data.credit`, edited in Studio's Artwork
 * details), or the credit the first gallery frames kept on the frame.
 * A saved `credit: null` means the details were cleared.
 */
export function artworkCredit(data: any): GalleryCredit | null {
    if (data && data.credit !== undefined) return normalizeCredit(data.credit);
    return normalizeFrame(data?.frame)?.credit ?? null;
}

/** The credit's website as a link to open, or null when it isn't one. */
export function creditWebsiteUrl(credit: GalleryCredit | null): string | null {
    const website = credit?.website;
    if (!website) return null;
    try {
        const url = new URL("https://" + website);
        return url.hostname.includes(".") ? url.href : null;
    } catch {
        return null;
    }
}

/** A profile link for a credit handle. */
export function creditSocialUrl(
    network: "x" | "instagram",
    handle: string | undefined
): string | null {
    if (!handle) return null;
    return network === "x"
        ? `https://x.com/${encodeURIComponent(handle)}`
        : `https://www.instagram.com/${encodeURIComponent(handle)}/`;
}

/**
 * The credit fields trimmed, tidied and cut to length, or null when every
 * field is empty (so an untouched form stores nothing).
 */
export function normalizeCredit(credit: unknown): GalleryCredit | null {
    if (credit == null || typeof credit !== "object") return null;
    const it = credit as Record<string, unknown>;
    const out: GalleryCredit = {};
    for (const key of GALLERY_CREDIT_FIELDS) {
        const raw = it[key];
        if (typeof raw !== "string") continue;
        let value = raw.replace(/\s+/g, " ").trim();
        if (key === "x") value = cleanHandle(value);
        if (key === "instagram") value = cleanInstagram(value);
        if (key === "website") value = cleanWebsite(value);
        value = value.slice(0, GALLERY_CREDIT_MAX[key]).trim();
        if (value) out[key] = value;
    }
    return Object.keys(out).length ? out : null;
}

/**
 * The part of the art that fills a square frame, as a UV window: the
 * centre square of a landscape or portrait image (CSS `object-fit: cover`).
 */
export function coverCrop(width: number, height: number) {
    if (!(width > 0) || !(height > 0)) return { u0: 0, u1: 1, v0: 0, v1: 1 };
    const aspect = width / height;
    if (aspect >= 1) {
        const half = 0.5 / aspect;
        return { u0: 0.5 - half, u1: 0.5 + half, v0: 0, v1: 1 };
    }
    const half = 0.5 * aspect;
    return { u0: 0, u1: 1, v0: 0.5 - half, v1: 0.5 + half };
}

/** Side of the square frame's art: the same area as the image's own. */
export function squareSide(width: number, height: number) {
    return Math.sqrt(width * height);
}

/** Corner radius of a rounded label plate, a share of its width. */
export const LABEL_CORNER = 0.045;
/** Thickness of the mounted stock, as a share of label height. */
export const LABEL_DEPTH = 0.034;

/**
 * The length frame and mat widths are a share of: the shorter side, but at
 * least a quarter of the longer one. Very wide panoramas would otherwise get
 * a hairline frame, and very tall strips a hairline at the sides.
 */
export function referenceSide(width: number, height: number) {
    const short = Math.min(width, height);
    const long = Math.max(width, height);
    return Math.max(short, long * 0.25);
}

export type FramePart = "backing" | "padding" | "frame";

/** An axis-aligned box in the artwork's frame, centre and size. */
export interface FrameBox {
    part: FramePart;
    x: number;
    y: number;
    z: number;
    w: number;
    h: number;
    d: number;
}

export interface GalleryFrameLayout {
    boxes: FrameBox[];
    /** Soft shadows on the wall around the frame and the label card. */
    shadows: WallShadow[];
    /** The label's front face, for its text; null when there is no label. */
    label: {
        x: number;
        y: number;
        z: number;
        w: number;
        h: number;
        /** Where the card's bottom edge sits: level with the frame's. */
        bottom: number;
    } | null;
    /** Outer size of the moulding. */
    outer: { w: number; h: number };
    /**
     * The carved frame for the "lobby" style (see ornateFrame.ts), centred
     * on the artwork; null for the box styles, whose frame is in `boxes`.
     */
    ornate: {
        w: number;
        h: number;
        openingW: number;
        openingH: number;
        band: number;
        /** Depth scale of the relief. */
        unit: number;
        /** z of the relief's own 0, so its back meets the wall. */
        z: number;
    } | null;
}

export interface GalleryFrameLayoutOptions {
    /** Art size, before the artwork's scale. */
    width: number;
    height: number;
    /** The room's artwork depth: the art plane sits at +depth / 2. */
    depth: number;
    /** The artwork's scale; z only moves the wall and the art plane. */
    scale?: { x: number; y: number; z: number };
    frame: GalleryFrame;
    /** Draw the label (the caller checks the art has a title). */
    withLabel?: boolean;
}

/** Four boxes around a `w` × `h` opening, `t` wide, from z0 to z1. */
function ring(
    w: number,
    h: number,
    t: number,
    z0: number,
    z1: number,
    part: FramePart
): FrameBox[] {
    const z = (z0 + z1) / 2;
    const d = z1 - z0;
    const outerW = w + 2 * t;
    return [
        { part, x: 0, y: (h + t) / 2, z, w: outerW, h: t, d },
        { part, x: 0, y: -(h + t) / 2, z, w: outerW, h: t, d },
        { part, x: -(w + t) / 2, y: 0, z, w: t, h, d },
        { part, x: (w + t) / 2, y: 0, z, w: t, h, d },
    ];
}

/**
 * The frame's boxes, centred on the artwork and in its axes, in world units
 * (the artwork's scale is applied, its rotation and position are not).
 *
 * From the wall out: a backing behind the art, the art, the mat a little in
 * front of it (so the art sits in the mat's window), then a stepped
 * moulding whose outer ring stands proudest.
 */
export function galleryFrameLayout({
    width,
    height,
    depth,
    scale = { x: 1, y: 1, z: 1 },
    frame,
    withLabel = false,
}: GalleryFrameLayoutOptions): GalleryFrameLayout {
    const W = width * scale.x;
    const H = height * scale.y;
    const ref = referenceSide(W, H);

    const style = frame.style;
    const bare = style === BARE_FRAME;
    const frameWidth = bare ? 0 : (ref * frame.width) / 100;
    const padding = (ref * frame.padding) / 100;

    const zBack = (-depth / 2) * scale.z;
    const zArt = (depth / 2) * scale.z;
    // Each style's natural relief, scaled by the depth setting.
    const lip =
        frame.depth *
        (style === "shadowbox"
            ? ref * 0.07
            : style === "metal"
            ? frameWidth * 0.9
            : style === "flat"
            ? frameWidth * 0.3
            : frameWidth * 0.45);
    // A shadow box floats the art in front of a padding laid on the back;
    // the others lay the padding over the art's edge, like a print in a mat.
    const floats = style === "shadowbox";
    const zPad =
        padding > 0
            ? floats
                ? zBack + ref * 0.004
                : zArt + ref * 0.006
            : zArt;
    const zFace = floats ? zArt : zPad;
    const zFront = zFace + lip;

    const boxes: FrameBox[] = [];

    // Behind the art: shows through transparent images instead of the wall.
    const gap = ref * 0.001;
    // With no frame the wall shows through, as on a borderless artwork.
    if (!bare)
        boxes.push({
            part: "backing",
            x: 0,
            y: 0,
            z: (zBack + zArt - gap) / 2,
            w: W,
            h: H,
            d: zArt - gap - zBack,
        });

    if (padding > 0) boxes.push(...ring(W, H, padding, zBack, zPad, "padding"));

    const openW = W + 2 * padding;
    const openH = H + 2 * padding;

    let ornate: GalleryFrameLayout["ornate"] = null;

    if (style === "gallery") {
        // A stepped moulding: the outer ring stands proudest.
        const inner = frameWidth * 0.4;
        const outerRing = frameWidth - inner;
        boxes.push(
            ...ring(openW, openH, inner, zBack, zFace + lip * 0.55, "frame")
        );
        boxes.push(
            ...ring(
                openW + 2 * inner,
                openH + 2 * inner,
                outerRing,
                zBack,
                zFront,
                "frame"
            )
        );
    } else if (style === "metal") {
        // A thin metal section: a narrow face with a slight chamfer.
        const inner = frameWidth * 0.35;
        boxes.push(...ring(openW, openH, inner, zBack, zFront, "frame"));
        boxes.push(
            ...ring(
                openW + 2 * inner,
                openH + 2 * inner,
                frameWidth - inner,
                zBack,
                zFace + lip * 0.8,
                "frame"
            )
        );
    } else if (style === "lobby") {
        // The relief's own z runs from -0.036 (back) to +0.041 (leaf tips)
        // of `unit`, the opening edge at +0.003. Its outer edge (-0.012)
        // stays on the wall, the opening edge just in front of the art.
        const outerW = openW + 2 * frameWidth;
        const outerH = openH + 2 * frameWidth;
        // The lobby's proportions: the band is 0.135 of the outer size.
        const unit = (frameWidth / 0.135) * frame.depth;
        const z = Math.max(zFace - unit * 0.003, zBack + unit * 0.012);
        ornate = {
            w: outerW,
            h: outerH,
            openingW: openW,
            openingH: openH,
            band: frameWidth,
            unit,
            z,
        };
    } else if (!bare) {
        // flat and shadow box: one plain section.
        boxes.push(...ring(openW, openH, frameWidth, zBack, zFront, "frame"));
    }

    const outer = { w: openW + 2 * frameWidth, h: openH + 2 * frameWidth };

    let label: GalleryFrameLayout["label"] = null;

    // The plane through the middle of the art.
    const zLabelWall = 0;

    if (withLabel) {
        // A wall label has a printed size, not a share of the art: a small
        // drawing and a mural get the same card. Within reason, it grows a
        // little with very large work so it still reads from where people
        // stand to look at it.
        const w = Math.min(LABEL_WIDTH_MAX, Math.max(LABEL_WIDTH, ref * 0.36));
        const h = w * LABEL_ASPECT;
        const thick = h * LABEL_DEPTH;
        const x = outer.w / 2 + Math.max(w * 0.3, ref * 0.08) + w / 2;
        // Beside the frame, its bottom edge level with the frame's.
        const bottom = -outer.h / 2;
        // Mounted on the art's middle plane, not its back: Studio can leave
        // an artwork sunk halfway into its wall, and a card on the back
        // plane would then sit inside the wall.
        label = { x, y: bottom + h / 2, z: zLabelWall + thick, w, h, bottom };
    }

    // The light is above: the frame's shadow falls a little low on the wall.
    const reach = ornate
        ? ornate.z + ornate.unit * 0.041 - zBack
        : zFront - zBack;
    const frameSpread = Math.max(0.02, reach * 1.4 + ref * 0.012);
    // A bare print casts none, unless it sits in a padding.
    const shadows: WallShadow[] =
        bare && padding <= 0
            ? []
            : [
                  {
                      x: 0,
                      y: -frameSpread * 0.35,
                      z: zBack,
                      w: outer.w,
                      h: outer.h,
                      spread: frameSpread,
                      strength: 0.42,
                  },
              ];
    if (label) {
        // A thin card standing off the wall: a tight, faint shadow. Its height
        // is settled later by its lines, so the label batch sizes it.
        shadows.push({
            x: label.x,
            y: label.y,
            z: zLabelWall,
            w: label.w,
            h: label.h,
            spread: label.w * 0.035,
            strength: 0.3,
            label: true,
        });
    }

    return { boxes, shadows, label, outer, ornate };
}

/**
 * A soft shadow on the wall: dark (`strength`) under a `w` × `h` rectangle
 * and fading to nothing `spread` beyond it. Centred at x, y on the wall
 * plane z, in the artwork's axes.
 */
export interface WallShadow {
    x: number;
    y: number;
    z: number;
    w: number;
    h: number;
    spread: number;
    strength: number;
    /** Follows the label card's final height. */
    label?: boolean;
}

/**
 * The shadow as triangles of [x, y, opacity] corners: the inner rectangle
 * at full strength, then a band on each side and a fan at each corner that
 * fade to zero, so the GPU blends it smoothly between vertices.
 */
export function wallShadowTriangles(shadow: WallShadow): number[][][] {
    const { x, y, w, h, spread: s, strength: a } = shadow;
    const x0 = x - w / 2,
        x1 = x + w / 2,
        y0 = y - h / 2,
        y1 = y + h / 2;
    const quad = (p: number[][]) => [
        [p[0], p[1], p[2]],
        [p[0], p[2], p[3]],
    ];
    return [
        // inside
        ...quad([
            [x0, y0, a],
            [x1, y0, a],
            [x1, y1, a],
            [x0, y1, a],
        ]),
        // bands
        ...quad([
            [x0, y1, a],
            [x1, y1, a],
            [x1, y1 + s, 0],
            [x0, y1 + s, 0],
        ]),
        ...quad([
            [x0, y0 - s, 0],
            [x1, y0 - s, 0],
            [x1, y0, a],
            [x0, y0, a],
        ]),
        ...quad([
            [x0 - s, y0, 0],
            [x0, y0, a],
            [x0, y1, a],
            [x0 - s, y1, 0],
        ]),
        ...quad([
            [x1, y0, a],
            [x1 + s, y0, 0],
            [x1 + s, y1, 0],
            [x1, y1, a],
        ]),
        // corners: the inner point is dark, the three outer ones clear
        ...[
            [x0, y0, -1, -1],
            [x1, y0, 1, -1],
            [x1, y1, 1, 1],
            [x0, y1, -1, 1],
        ].flatMap(([cx, cy, dx, dy]) => {
            const corner = [
                [cx, cy, a],
                [cx + dx * s, cy, 0],
                [cx + dx * s, cy + dy * s, 0],
                [cx, cy + dy * s, 0],
            ];
            // Every triangle faces the room (counter-clockwise), or the
            // renderer culls it and the corner shows a hole.
            return quad(dx * dy > 0 ? corner : corner.reverse());
        }),
    ];
}

/** Width of a wall label in world units (a metre-scale room): ~ a printed card. */
export const LABEL_WIDTH = 0.56;
/** The widest a label grows beside very large work. */
export const LABEL_WIDTH_MAX = 0.85;
/** Starting height / width; the card's height then follows its lines. */
export const LABEL_ASPECT = 0.5;

const FILE_NAME = /\.[a-z0-9]{2,5}$/i;
const ACCOUNT_ID =
    /^(0x[0-9a-f]{6,}|tz[123][A-Za-z0-9]{20,}|[A-Za-z0-9]{24,})$/i;
const PLACEHOLDER =
    /^(untitled|null|undefined|no description provided\.?|nulladdress)$/i;

function text(value: unknown, max: number) {
    if (typeof value !== "string") return "";
    const clean = value.replace(/\s+/g, " ").trim();
    if (!clean || PLACEHOLDER.test(clean)) return "";
    return clean.length > max ? clean.slice(0, max - 1).trimEnd() + "…" : clean;
}

/** "SANCTUM_low2.jpg" → "SANCTUM low2". */
function fileTitle(name: string) {
    return name
        .replace(FILE_NAME, "")
        .replace(/[_\-.+]+/g, " ")
        .replace(/\(\d+\)/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

/**
 * The artwork's title as visitors read it, the same as its wall label:
 * the credited title, else its own name with a file name tidied
 * ("ANZA_5.png" → "ANZA 5"). Empty when it has neither.
 */
export function artworkTitle(data: any, credit?: GalleryCredit | null) {
    const c = credit === undefined ? artworkCredit(data) : credit;
    if (c?.title) return c.title;
    const raw = text(data?.name, 80);
    return FILE_NAME.test(raw) ? fileTitle(raw) : raw;
}

/** The artwork's own description, or "" for an upload's placeholder. */
export function artworkDescription(data: any, credit?: GalleryCredit | null) {
    const c = credit === undefined ? artworkCredit(data) : credit;
    if (c?.description) return c.description;
    const raw = typeof data?.description === "string" ? data.description : "";
    return PLACEHOLDER.test(raw.trim()) ? "" : raw;
}

export interface GalleryLabelText {
    /** The artwork's title, set in italic. */
    title: string;
    /** The artist, the label's headline; empty when unknown. */
    artist: string;
    /** A note under the artist, e.g. where they are based. */
    artistNote?: string;
    /** Set after the title, upright: "Title, 2024". */
    year?: string;
    /** "Oil on canvas", "Digital image on Ethereum". */
    medium?: string;
    /** The collection or contract the work belongs to, with its number. */
    collection?: string;
    /** The artist's own note, a few lines at most. */
    description?: string;
    /** Handles and website, printed small at the foot. */
    links?: { x?: string; instagram?: string; website?: string };
}

const CHAINS: Record<string, string> = {
    ethereum: "Ethereum",
    eth: "Ethereum",
    polygon: "Polygon",
    matic: "Polygon",
    tezos: "Tezos",
    solana: "Solana",
    base: "Base",
    arbitrum: "Arbitrum",
    optimism: "Optimism",
    zora: "Zora",
    xdai: "Gnosis",
    gnosis: "Gnosis",
    bitcoin: "Bitcoin",
    avalanche: "Avalanche",
    flow: "Flow",
};

/** What the work is, from its file type: "Digital image", "Video", ... */
export function mediumOf(mime: unknown): string {
    const type = typeof mime === "string" ? mime.toLowerCase() : "";
    if (!type) return "";
    if (type === "image/gif") return "Animated GIF";
    if (type.startsWith("image/svg")) return "Vector image";
    if (type.startsWith("image/")) return "Digital image";
    if (type.startsWith("video/")) return "Video";
    if (type.startsWith("audio/")) return "Sound";
    if (type.startsWith("model/") || /gltf|glb|vrm|fbx|obj/.test(type))
        return "3D model";
    if (type.includes("html")) return "Interactive work";
    return "";
}

/** "Digital image on Ethereum": the medium and, for a token, its chain. */
function mediumLine(data: any): string {
    const medium = mediumOf(data?.original_mime_type || data?.mime_type);
    const tokenized =
        !!text(String(data?.token_id ?? ""), 80) ||
        !!text(data?.contract_address || data?.token_address, 80);
    const raw = typeof data?.blockchain === "string" ? data.blockchain : "";
    const chain = tokenized
        ? CHAINS[raw.toLowerCase()] ||
          (raw ? raw[0].toUpperCase() + raw.slice(1) : "")
        : "";
    if (medium && chain) return `${medium} on ${chain}`;
    if (chain) return `Token on ${chain}`;
    return medium;
}

const YEAR = /\b(19[5-9]\d|20\d\d)\b/;

/** A plausible year the work was made or minted, when the data has one. */
function yearOf(data: any): string {
    for (const value of [
        data?.year,
        data?.created_date,
        data?.createdAt,
        data?.minted_at,
        data?.mint?.timestamp,
        data?.raw_asset?.created_date,
        data?.raw_asset?.mint?.timestamp,
    ]) {
        const match =
            // A plain number from 1000 to 9999 is already a year.
            typeof value === "number" &&
            Number.isInteger(value) &&
            value >= 1000 &&
            value <= 9999
                ? String(value).match(YEAR)
                : typeof value === "number"
                ? String(
                      new Date(
                          value > 1e12 ? value : value * 1000
                      ).getUTCFullYear()
                  ).match(YEAR)
                : typeof value === "string"
                ? value.match(YEAR)
                : null;
        if (match) return match[1];
    }
    return "";
}

/** "Collection name, No. 42"; nothing that repeats the title or artist. */
function collectionLine(data: any, title: string, artist: string): string {
    const name =
        text(data?.collection?.name, 60) ||
        text(typeof data?.collection === "string" ? data.collection : "", 60) ||
        text(data?.contract?.name, 60);
    const same = (a: string, b: string) =>
        !!a && !!b && a.toLowerCase() === b.toLowerCase();
    const usable =
        name &&
        !ACCOUNT_ID.test(name) &&
        !same(name, title) &&
        !same(name, artist)
            ? name
            : "";
    const token =
        typeof data?.token_id === "string" || typeof data?.token_id === "number"
            ? String(data.token_id)
            : "";
    const number =
        /^\d{1,6}$/.test(token) &&
        !title.includes("#" + token) &&
        !title.endsWith(" " + token)
            ? token
            : "";
    if (usable && number) return `${usable}, No. ${number}`;
    return usable;
}

/**
 * The label's words, like a museum wall label: artist, then the title in
 * italic with its year, the medium, and the collection. The artist's own
 * gallery credit wins field by field; anything else comes from the
 * artwork's data (a file name is tidied, an account id is never printed).
 * Null when there is nothing to show, so no label is drawn.
 */
export function galleryLabelText(
    data: any,
    credit?: GalleryCredit | null
): GalleryLabelText | null {
    const raw = text(data?.name, 80);
    const own = FILE_NAME.test(raw) ? fileTitle(raw) : raw;
    const c = normalizeCredit(credit) || {};

    const person = text(
        data?.creator?.user?.username || data?.creator?.username,
        48
    );
    const artist =
        c.artist || (person && !ACCOUNT_ID.test(person) ? person : "");
    const title = c.title || own;
    if (!title && !c.artist) return null;

    const out: GalleryLabelText = { title, artist };
    if (c.location) out.artistNote = c.location;
    const year = c.year || yearOf(data);
    if (year) out.year = year;
    const medium = c.medium || mediumLine(data);
    if (medium) out.medium = medium;
    const collection = collectionLine(data, title, artist);
    if (collection) out.collection = collection;
    if (c.description) out.description = c.description;
    if (c.x || c.instagram || c.website) {
        out.links = {};
        if (c.x) out.links.x = c.x;
        if (c.instagram) out.links.instagram = c.instagram;
        if (c.website) out.links.website = c.website.split(/[/?#]/)[0];
    }
    return out;
}
