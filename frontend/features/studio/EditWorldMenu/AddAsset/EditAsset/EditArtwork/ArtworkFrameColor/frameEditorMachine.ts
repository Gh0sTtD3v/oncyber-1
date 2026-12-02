import {
    ArtworkFrame,
    BARE_FRAME,
    FRAME_STYLE_DEFAULTS,
    FrameStyle,
    GALLERY_FRAME_DEFAULTS,
    GALLERY_FRAME_LIMITS,
    GalleryCredit,
    GalleryFrame,
    isFrameStyle,
    normalizeFrame,
    storedFrame,
} from "@components/_3DExhibit-v2/three/factory/border/galleryFrame";

/**
 * The Studio frame editor: which frame an artwork has, and what a drag is
 * showing before it is saved. Pure; `ArtworkFramePicker.tsx` applies the
 * effects (save, preview, recolour). See docs/state-machines.md.
 *
 * - `none`: no frame (a borderless artwork).
 * - `classic`: the flat border every artwork had before frame styles; shown
 *   as Flat, and becomes a Flat frame the first time a setting moves.
 * - `framed`: a frame style with its settings. The `bare` style is no
 *   frame with settings kept (a wall label), and is shown as None.
 * - `dragging`: a framed artwork while a slider is held; the value shows on
 *   the artwork and is saved on release, as one undo step.
 */
export type FrameEditorState =
    | { name: "none"; color: string }
    | { name: "classic"; color: string }
    | { name: "framed"; frame: GalleryFrame; color: string }
    | {
          name: "dragging";
          frame: GalleryFrame;
          color: string;
          key: SliderKey;
          value: number;
      };

export type FrameEditorStateName = FrameEditorState["name"];

export type SliderKey = "width" | "depth" | "padding";

/** The style shown as picked: classic reads as Flat, bare as none. */
export type PickedStyle = Exclude<FrameStyle, typeof BARE_FRAME> | "none";

export type FrameEditorEvent =
    /** The saved artwork changed (selection, undo, another editor). */
    | { type: "sync"; frame: ArtworkFrame | null; color: string }
    | { type: "style"; style: PickedStyle }
    | { type: "color"; color: string }
    | { type: "slide"; key: SliderKey; value: number }
    | { type: "release"; key: SliderKey; value: number }
    /** Any other setting: padding colour, fit, label, credit. */
    | { type: "set"; patch: FramePatch }
    /** Credit being typed: shown on the label, saved by a later `set`. */
    | { type: "previewCredit"; credit: GalleryCredit | null };

export type FramePatch = Partial<
    Pick<
        GalleryFrame,
        "paddingColor" | "fit" | "label" | "labelRounded" | "credit"
    >
>;

export type FrameEditorEffect =
    /** Save the artwork's frame (null: no frame style) and colour. */
    | { type: "save"; frame: ArtworkFrame | null; color: string }
    /** Show a frame without saving it. */
    | { type: "preview"; frame: ArtworkFrame }
    /** Only the classic border's colour changed. */
    | { type: "border"; color: string };

export interface FrameEditorStep {
    state: FrameEditorState;
    effect: FrameEditorEffect | null;
}

export const NO_FRAME_COLOR = "transparent-borderless";

const HEX = /^#[0-9a-f]{6}$/i;

function isBorderless(color: string) {
    return color === "transparent-borderless" || color === "black-borderless";
}

/** The editor state for an artwork's saved frame and colour. */
export function frameEditorState(
    frame: ArtworkFrame | null | undefined,
    color: string | undefined
): FrameEditorState {
    const value = color || "#141414"; // tokens-ok: frame paint
    const normal = normalizeFrame(frame);
    if (normal) return { name: "framed", frame: normal, color: value };
    if (isBorderless(value)) return { name: "none", color: value };
    return { name: "classic", color: value };
}

/** The frame shown in the editor, a drag included; null without a style. */
export function shownFrame(state: FrameEditorState): GalleryFrame | null {
    if (state.name === "dragging")
        return { ...state.frame, [state.key]: state.value };
    if (state.name === "framed") return state.frame;
    return null;
}

export function pickedStyle(state: FrameEditorState): PickedStyle {
    if (state.name === "none") return "none";
    if (state.name === "classic") return "flat";
    if (state.frame.style === BARE_FRAME) return "none";
    return state.frame.style;
}

function clampKey(key: SliderKey, value: number) {
    const [min, max] = GALLERY_FRAME_LIMITS[key];
    return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
}

/**
 * A new frame of `style`. Width and depth are the style's own (they mean
 * something different per profile); padding and colour carry over when the
 * user changed them from the old style's defaults, and follow the new
 * style when they didn't. Label, fit and credit always carry over.
 */
export function switchStyle(
    from: GalleryFrame | null,
    fromColor: string,
    style: FrameStyle
): { frame: GalleryFrame; color: string } {
    const own = FRAME_STYLE_DEFAULTS[style];
    const before = from ? FRAME_STYLE_DEFAULTS[from.style] : null;
    const base = from ?? { ...GALLERY_FRAME_DEFAULTS };
    const padding =
        from && before && from.padding !== before.padding
            ? from.padding
            : own.padding;
    // From the classic border or no frame, the style brings its own colour.
    const keepColor =
        !!before &&
        HEX.test(fromColor) &&
        fromColor.toLowerCase() !== before.color.toLowerCase();
    return {
        frame: {
            ...base,
            style,
            width: own.width,
            depth: own.depth,
            padding,
        },
        color: keepColor ? fromColor : own.color,
    };
}

function saved(state: FrameEditorState, frame: GalleryFrame, color: string) {
    return {
        state: { name: "framed", frame, color } as FrameEditorState,
        effect: {
            type: "save",
            frame: storedFrame(frame),
            color,
        } as FrameEditorEffect,
    };
}

/** A Flat frame standing in for the classic border, once it is edited. */
function flatFromClassic(): GalleryFrame {
    return switchStyle(null, "", "flat").frame;
}

export function transition(
    state: FrameEditorState,
    event: FrameEditorEvent
): FrameEditorStep {
    const same = { state, effect: null };

    switch (event.type) {
        case "sync": {
            const next = frameEditorState(event.frame, event.color);
            // A drag keeps going over an echo of its own previews.
            if (
                state.name === "dragging" &&
                next.name === "framed" &&
                next.frame.style === state.frame.style
            )
                return { state: { ...state, frame: next.frame }, effect: null };
            if (JSON.stringify(next) === JSON.stringify(state)) return same;
            return { state: next, effect: null };
        }

        case "style": {
            const style = event.style;
            // The current style again changes nothing, even mid-drag (a
            // drag is saved on release).
            if (style === pickedStyle(state)) return same;
            if (style === "none") {
                // A wall label stays on the wall without its frame.
                const from = shownFrame(state);
                if (from?.label)
                    return saved(
                        state,
                        {
                            ...from,
                            style: BARE_FRAME,
                            width: FRAME_STYLE_DEFAULTS.bare.width,
                            depth: FRAME_STYLE_DEFAULTS.bare.depth,
                            padding: 0,
                        },
                        NO_FRAME_COLOR
                    );
                return {
                    state: { name: "none", color: NO_FRAME_COLOR },
                    effect: {
                        type: "save",
                        frame: null,
                        color: NO_FRAME_COLOR,
                    },
                };
            }
            if (!isFrameStyle(style)) return same;
            const { frame, color } = switchStyle(
                shownFrame(state),
                state.color,
                style
            );
            return saved(state, frame, color);
        }

        case "color": {
            if (!HEX.test(event.color) && !isBorderless(event.color))
                return same;
            if (event.color.toLowerCase() === state.color.toLowerCase())
                return same;
            if (state.name === "framed" || state.name === "dragging")
                return saved(state, state.frame, event.color);
            if (isBorderless(event.color))
                return {
                    state: { name: "none", color: event.color },
                    effect: { type: "border", color: event.color },
                };
            // A colour on a borderless artwork brings the classic border back.
            return {
                state: { name: "classic", color: event.color },
                effect: { type: "border", color: event.color },
            };
        }

        case "slide": {
            const value = clampKey(event.key, event.value);
            const frame =
                state.name === "classic"
                    ? flatFromClassic()
                    : state.name === "framed" || state.name === "dragging"
                    ? state.frame
                    : null;
            if (!frame) return same;
            const next: FrameEditorState = {
                name: "dragging",
                frame,
                color: state.color,
                key: event.key,
                value,
            };
            return {
                state: next,
                effect: {
                    type: "preview",
                    frame: storedFrame(shownFrame(next)),
                },
            };
        }

        case "release": {
            const frame =
                state.name === "classic"
                    ? flatFromClassic()
                    : state.name === "framed" || state.name === "dragging"
                    ? state.frame
                    : null;
            if (!frame) return same;
            const color = HEX.test(state.color)
                ? state.color
                : FRAME_STYLE_DEFAULTS[frame.style].color;
            return saved(
                state,
                { ...frame, [event.key]: clampKey(event.key, event.value) },
                color
            );
        }

        case "set": {
            // No frame yet: a label (or other setting) makes a bare one.
            if (state.name === "none") {
                const frame: GalleryFrame = {
                    ...GALLERY_FRAME_DEFAULTS,
                    style: BARE_FRAME,
                    width: FRAME_STYLE_DEFAULTS.bare.width,
                    depth: FRAME_STYLE_DEFAULTS.bare.depth,
                    padding: 0,
                    ...event.patch,
                };
                return saved(state, frame, state.color);
            }
            // The classic border becomes a Flat frame, as a slider does.
            if (state.name === "classic")
                return saved(
                    state,
                    { ...flatFromClassic(), ...event.patch },
                    HEX.test(state.color)
                        ? state.color
                        : FRAME_STYLE_DEFAULTS.flat.color
                );
            if (state.name !== "framed" && state.name !== "dragging")
                return same;
            const frame = { ...state.frame, ...event.patch };
            if (JSON.stringify(frame) === JSON.stringify(state.frame))
                return same;
            return saved(state, frame, state.color);
        }

        case "previewCredit": {
            if (state.name !== "framed") return same;
            return {
                state,
                effect: {
                    type: "preview",
                    frame: storedFrame({
                        ...state.frame,
                        credit: event.credit,
                    }),
                },
            };
        }
    }
    return same;
}
