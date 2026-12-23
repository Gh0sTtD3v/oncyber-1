import { useEffect, useReducer, useRef } from "react";
import styled, { css } from "styled-components";
import { Field } from "@features/studio/styles/Field";
import { Label } from "@features/studio/styles/Label";
import Slider from "@features/studio/styles/Slider";
import { Toggle } from "@features/studio/components/Toggle";
import { studioAction } from "@features/studio/styles/primitives";
import { studioTokens as studio } from "@styles/tokens";
import { tx } from "@components/context/I18nContext";
import {
    ArtworkFrame,
    FRAME_STYLES,
    FRAME_STYLE_COLORS,
    METALLIC_STYLES,
    GALLERY_FRAME_LIMITS,
    GALLERY_PADDING_COLORS,
} from "@components/_3DExhibit-v2/three/factory/border/galleryFrame";
import {
    FrameEditorEffect,
    FrameEditorEvent,
    FrameEditorState,
    PickedStyle,
    SliderKey,
    frameEditorState,
    pickedStyle,
    shownFrame,
    transition,
} from "./frameEditorMachine";
import { FrameStyleIcon } from "./FrameStyleIcon";

/** Colours for media that only take the classic border (no frame styles). */
const colors = ["#020202", "#5D4E43", "#CBA781"];

const HEX = /^#[a-f0-9]{6}$/i;

/** What each style is called in Studio, and what it looks like. */
const STYLE_TITLES: Record<PickedStyle, string> = {
    none: "No frame",
    flat: "Simple",
    gallery: "Museum",
    lobby: "Renaissance",
    shadowbox: "Shadow box",
    metal: "Metal",
};

const STYLE_DESCRIPTIONS: Record<PickedStyle, string> = {
    none: "Just the artwork, edge to edge, with nothing or a black backing behind it.",
    flat: "A thin flat border right against the art.",
    gallery: "A slim moulding and a wide mat, like a museum wall.",
    lobby: "Carved gilded wood, like an old master painting.",
    shadowbox: "A deep box that sets the art back behind a mat.",
    metal: "A fine polished metal edge, for photos and prints.",
};

/**
 * What sits behind a frameless artwork, as the old frame swatches offered:
 * nothing (a PNG shows the wall through it and can't be seen from behind)
 * or a black backing.
 */
const BACKINGS = [
    ["transparent-borderless", "Transparent"],
    ["black-borderless", "Black"],
] as const;

type Backing = (typeof BACKINGS)[number][0];

const BACKING_HINTS: Record<Backing, string> = {
    "transparent-borderless":
        "Nothing behind the art: transparent images show what's behind them, and the back can't be seen.",
    "black-borderless": "A black backing behind the art, seen from behind too.",
};

function backingOf(color: string): Backing {
    return color === "black-borderless"
        ? "black-borderless"
        : "transparent-borderless";
}

/** Slider steps: width in 0.1 %, depth in % of the style's own relief. */
const SLIDER_FACTOR: Record<SliderKey, number> = {
    width: 10,
    depth: 100,
    padding: 1,
};

export interface ArtworkFramePickerProps {
    /** The artwork's `borderColor`. */
    value?: string;
    /** The artwork's frame; null or absent for the classic border. */
    frame?: ArtworkFrame | null;
    disabled?: boolean;
    /** Frame styles only fit flat media (images, videos, panoramas). */
    allowGallery?: boolean;
    /** The artwork has a title a wall label can show. */
    hasLabelText?: boolean;
    /** The art can be cropped into a square frame (not panoramas). */
    allowSquare?: boolean;
    /** Recolour the classic border (or make the artwork borderless). */
    onChange: (color: string) => void;
    /** Save a frame (null: no frame style) with its colour. */
    onFrameChange?: (frame: ArtworkFrame | null, color: string) => void;
    /** Show a frame while a slider is dragged, without saving it. */
    onFramePreview?: (frame: ArtworkFrame | undefined) => void;
    /** What the label says, edited under the Wall label switch. */
    labelFields?: React.ReactNode;
}

type Reduced = { state: FrameEditorState; effect: FrameEditorEffect | null };

export function ArtworkFramePicker({
    value = "black-borderless",
    frame = null,
    disabled = false,
    allowGallery = false,
    hasLabelText = false,
    allowSquare = false,
    onChange,
    onFrameChange,
    onFramePreview,
    labelFields = null,
}: ArtworkFramePickerProps) {
    const [{ state, effect }, dispatch] = useReducer(
        (current: Reduced, event: FrameEditorEvent): Reduced =>
            transition(current.state, event),
        null,
        (): Reduced => ({
            state: frameEditorState(allowGallery ? frame : null, value),
            effect: null,
        })
    );

    // The saved artwork moved on (undo, another selection): follow it.
    useEffect(() => {
        dispatch({
            type: "sync",
            frame: allowGallery ? frame : null,
            color: value,
        });
    }, [frame, value, allowGallery]);

    // Effects run once each, after the render that produced them.
    const applied = useRef<FrameEditorEffect | null>(null);
    useEffect(() => {
        if (!effect || applied.current === effect) return;
        applied.current = effect;
        if (effect.type === "preview") onFramePreview?.(effect.frame);
        else if (effect.type === "border") onChange(effect.color);
        else onFrameChange?.(effect.frame, effect.color);
    }, [effect, onChange, onFrameChange, onFramePreview]);

    const shown = shownFrame(state);

    const picked = pickedStyle(state);
    const color = state.color;

    const slider = (key: SliderKey) => {
        const factor = SLIDER_FACTOR[key];
        const [min, max] = GALLERY_FRAME_LIMITS[key];
        const current =
            shown?.[key] ?? (key === "padding" ? 0 : key === "depth" ? 1 : 2.5);
        return {
            min: Math.round(min * factor),
            max: Math.round(max * factor),
            value: Math.round(current * factor),
            onChange: (raw: number, isDragging: boolean) =>
                dispatch({
                    type: isDragging ? "slide" : "release",
                    key,
                    value: raw / factor,
                }),
        };
    };

    const labelOn = shown?.label ?? false;
    // Every style has a wall label, no frame included.
    const labelControls = (
        <LabelSection>
            <Row>
                <Label className="component-label">{tx("Wall label")}</Label>
                <Toggle
                    label={tx("Wall label")}
                    value={labelOn}
                    disabled={disabled}
                    onChange={(label) =>
                        dispatch({ type: "set", patch: { label } })
                    }
                />
            </Row>
            {labelOn ? (
                <>
                    <Row>
                        <Label className="component-label">
                            {tx("Rounded corners")}
                        </Label>
                        <Toggle
                            label={tx("Rounded corners")}
                            value={shown?.labelRounded ?? true}
                            disabled={disabled}
                            onChange={(labelRounded) =>
                                dispatch({
                                    type: "set",
                                    patch: { labelRounded },
                                })
                            }
                        />
                    </Row>
                    {labelFields}
                    {!hasLabelText ? (
                        <Hint>
                            {tx("Fill in the label to show it on the wall.")}
                        </Hint>
                    ) : null}
                </>
            ) : null}
        </LabelSection>
    );

    if (!allowGallery) {
        return (
            <Field>
                <Label className="component-label">{tx("Select Frame")}</Label>
                <Swatches
                    disabled={disabled}
                    value={value}
                    options={[
                        ["black-borderless", "Black backing, no frame"],
                        ["transparent-borderless", "Transparent, no frame"],
                        ...colors.map((it) => [it, `Frame ${it}`]),
                    ]}
                    customLabel={tx("Custom frame color")}
                    onPick={onChange}
                />
            </Field>
        );
    }

    return (
        <Field data-machine="frame-editor" data-state={state.name}>
            <Label className="component-label" id="frame-style-label">
                {tx("Frame style")}
            </Label>
            <StyleGrid role="group" aria-labelledby="frame-style-label">
                {(["none", ...FRAME_STYLES] as PickedStyle[]).map((style) => {
                    const selected = picked === style;
                    return (
                        <StyleTile
                            key={style}
                            type="button"
                            aria-pressed={selected}
                            aria-describedby={
                                selected ? "frame-style-description" : undefined
                            }
                            title={tx(STYLE_DESCRIPTIONS[style])}
                            disabled={disabled}
                            $selected={selected}
                            data-style={style}
                            onClick={() => dispatch({ type: "style", style })}
                        >
                            <FrameStyleIcon style={style} />
                            <span>{tx(STYLE_TITLES[style])}</span>
                        </StyleTile>
                    );
                })}
            </StyleGrid>
            <Hint id="frame-style-description" as="p">
                {tx(STYLE_DESCRIPTIONS[picked])}
            </Hint>

            {picked === "none" ? (
                <GalleryControls>
                    <Label className="component-label" id="frame-backing-label">
                        {tx("Behind the art")}
                    </Label>
                    <Segmented
                        role="group"
                        aria-labelledby="frame-backing-label"
                        data-testid="frame-backing"
                    >
                        {BACKINGS.map(([backing, title]) => {
                            const selected =
                                backing === "black-borderless"
                                    ? color === backing
                                    : color !== "black-borderless";
                            return (
                                <SegmentButton
                                    key={backing}
                                    type="button"
                                    aria-pressed={selected}
                                    disabled={disabled}
                                    $selected={selected}
                                    data-backing={backing}
                                    onClick={() =>
                                        dispatch({
                                            type: "color",
                                            color: backing,
                                        })
                                    }
                                >
                                    <BackingSwatch $backing={backing} />
                                    {tx(title)}
                                </SegmentButton>
                            );
                        })}
                    </Segmented>
                    <Hint as="p">{tx(BACKING_HINTS[backingOf(color)])}</Hint>
                    {labelControls}
                </GalleryControls>
            ) : null}
            {picked !== "none" ? (
                <GalleryControls data-testid="gallery-frame-controls">
                    <Label className="component-label">
                        {tx("Frame color")}
                    </Label>
                    <Swatches
                        disabled={disabled}
                        value={color}
                        metal={METALLIC_STYLES.includes(picked)}
                        options={FRAME_STYLE_COLORS[picked].map((it) => [
                            it,
                            `Frame ${it}`,
                        ])}
                        customLabel={tx("Custom frame color")}
                        onPick={(next) =>
                            dispatch({ type: "color", color: next })
                        }
                    />

                    <Label className="component-label">
                        {tx("Frame width")}
                    </Label>
                    <Slider
                        {...slider("width")}
                        disabled={disabled}
                        mode="dark"
                    />

                    <Label className="component-label">
                        {tx("Frame depth")}
                    </Label>
                    <Slider
                        {...slider("depth")}
                        disabled={disabled}
                        mode="dark"
                    />

                    <Label className="component-label">{tx("Padding")}</Label>
                    <Slider
                        {...slider("padding")}
                        disabled={disabled}
                        mode="dark"
                    />

                    {shown && shown.padding > 0 ? (
                        <>
                            <Label className="component-label">
                                {tx("Padding color")}
                            </Label>
                            <Swatches
                                disabled={disabled}
                                value={shown.paddingColor}
                                options={GALLERY_PADDING_COLORS.map((it) => [
                                    it,
                                    `Padding ${it}`,
                                ])}
                                customLabel={tx("Custom padding color")}
                                onPick={(paddingColor) =>
                                    dispatch({
                                        type: "set",
                                        patch: { paddingColor },
                                    })
                                }
                            />
                        </>
                    ) : null}

                    {shown && allowSquare ? (
                        <>
                            <Label
                                className="component-label"
                                id="frame-fit-label"
                            >
                                {tx("Frame shape")}
                            </Label>
                            <Segmented
                                role="group"
                                aria-labelledby="frame-fit-label"
                            >
                                {(
                                    [
                                        ["image", tx("Image ratio")],
                                        ["square", tx("Square fill")],
                                    ] as const
                                ).map(([fit, title]) => {
                                    const selected = shown.fit === fit;
                                    return (
                                        <SegmentButton
                                            key={fit}
                                            type="button"
                                            aria-pressed={selected}
                                            disabled={disabled}
                                            $selected={selected}
                                            onClick={() =>
                                                dispatch({
                                                    type: "set",
                                                    patch: { fit },
                                                })
                                            }
                                        >
                                            {title}
                                        </SegmentButton>
                                    );
                                })}
                            </Segmented>
                        </>
                    ) : null}

                    {labelControls}
                </GalleryControls>
            ) : null}
        </Field>
    );
}

/** A row of colour swatches plus a custom colour wheel. */
function Swatches({
    value,
    options,
    disabled,
    customLabel,
    onPick,
    metal = false,
}: {
    value: string;
    options: string[][];
    /** Draw the swatches as polished metal. */
    metal?: boolean;
    disabled: boolean;
    customLabel: string;
    onPick: (color: string) => void;
}) {
    const same = (a: string, b: string) =>
        a?.toLowerCase() === b?.toLowerCase();
    const isSwatch = options.some(([it]) => same(it, value));
    // The colour wheel fires on every step of a drag: save once it rests,
    // not once per step (each save is an undo step and a scene update).
    const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
    const latest = useRef(onPick);
    latest.current = onPick;
    useEffect(() => () => clearTimeout(pending.current ?? undefined), []);
    const pickCustom = (color: string) => {
        clearTimeout(pending.current ?? undefined);
        pending.current = setTimeout(() => latest.current(color), 150);
    };
    return (
        <BorderWrapper>
            <Colors style={{ padding: 0 }}>
                {options.map(([color, label]) => (
                    <ColorCircle
                        key={color}
                        type="button"
                        aria-label={label}
                        aria-pressed={same(value, color)}
                        disabled={disabled}
                        selected={same(value, color)}
                        color={color}
                        $metal={metal}
                        onClick={() => onPick(color)}
                    />
                ))}
                <ColorCircle
                    as="label"
                    selected={!isSwatch && HEX.test(value)}
                    color="wheel"
                >
                    <input
                        aria-label={customLabel}
                        style={{
                            opacity: 0,
                            width: "100%",
                            height: "100%",
                            cursor: disabled ? "default" : "pointer",
                        }}
                        type="color"
                        disabled={disabled}
                        value={
                            HEX.test(value)
                                ? value
                                : "#ffffff" /* tokens-ok: colour input default */
                        }
                        onChange={(event) => pickCustom(event.target.value)}
                    />
                </ColorCircle>
            </Colors>
        </BorderWrapper>
    );
}

const Segmented = styled.div`
    display: grid;
    grid-template-columns: repeat(var(--columns, 2), 1fr);
    gap: 4px;
    padding: 3px;
    border: 1px solid var(--studio-line, ${studio.color.line});
    border-radius: var(--studio-radius-control, ${studio.radius.control}px);
    background: var(--studio-inset, ${studio.color.inset});
`;

const SegmentButton = styled.button<{ $selected: boolean }>`
    ${studioAction}
    min-height: 32px;
    padding: 4px ${studio.action.paddingX}px;
    border-radius: ${studio.radius.compact}px;
    color: ${({ $selected }) =>
        $selected
            ? `var(--studio-ink, ${studio.color.ink})`
            : `var(--studio-muted, ${studio.color.muted})`};
    background: ${({ $selected }) =>
        $selected
            ? `var(--studio-selected, ${studio.color.selected})`
            : "transparent"};
`;

const BackingSwatch = styled.span<{ $backing: Backing }>`
    display: inline-block;
    width: 12px;
    height: 12px;
    margin-right: 6px;
    vertical-align: -2px;
    border-radius: 3px;
    border: 1px solid var(--studio-line, ${studio.color.line});
    ${({ $backing }) =>
        $backing === "black-borderless"
            ? css`
                  background: black; /* tokens-ok: the backing's own paint */
              `
            : css`
                  background: url(/images/checker.png);
                  background-size: 12px;
              `}
`;

const StyleGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 4px;
`;

const StyleTile = styled.button<{ $selected: boolean }>`
    ${studioAction}
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-height: 64px;
    padding: 10px 4px 8px;
    border-radius: var(--studio-radius-control, ${studio.radius.control}px);
    border: 1px solid
        ${({ $selected }) =>
            $selected
                ? `var(--studio-ink, ${studio.color.ink})`
                : `var(--studio-line, ${studio.color.line})`};
    color: ${({ $selected }) =>
        $selected
            ? `var(--studio-ink, ${studio.color.ink})`
            : `var(--studio-muted, ${studio.color.muted})`};
    background: ${({ $selected }) =>
        $selected
            ? `var(--studio-selected, ${studio.color.selected})`
            : `var(--studio-inset, ${studio.color.inset})`};

    & > span {
        font: ${studio.font.label} var(--studio-font, ${studio.font.sans});
        white-space: nowrap;
    }

    &:hover:not(:disabled) {
        color: var(--studio-ink, ${studio.color.ink});
    }
`;

const GalleryControls = styled.div`
    display: flex;
    flex-direction: column;
    gap: ${studio.space.fieldGap}px;
`;

/* The wall label is its own group: set apart from the frame settings
   above it by a rule and some air. */
const LabelSection = styled.div`
    display: flex;
    flex-direction: column;
    gap: ${studio.space.fieldGap}px;
    margin-top: 8px;
    padding-top: 16px;
    border-top: 1px solid var(--studio-line, ${studio.color.line});
`;

const Row = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 32px;
`;

const Hint = styled.div`
    font: ${studio.font.label} var(--studio-font, ${studio.font.sans});
    color: var(--studio-muted, ${studio.color.muted});
    margin: -6px 0 0;
`;

const BorderWrapper = styled.div`
    padding: 4px 5px;
    & > div {
        display: flex;
        align-items: center;
        justify-content: flex-start;
        gap: 6px;
    }

    @media (max-width: 600px) {
        padding: 0;
        padding-left: 4px;
    }
`;

const Colors = styled.div`
    @media (max-width: 600px) {
        display: flex;
    }
`;

const ColorCircle = styled.button<{
    selected: boolean;
    color: string;
    $metal?: boolean;
}>`
    width: 35px;
    height: 35px;
    min-width: 35px;
    min-height: 35px;
    cursor: pointer;

    ${({ color }) => {
        if (color === "black-borderless") {
            return css`
                background: linear-gradient(
                        to top left,
                        rgba(0, 0, 0, 0) 0%,
                        rgba(0, 0, 0, 0) calc(50% - 0.8px),
                        rgba(0, 0, 0, 1) 50%,
                        rgba(0, 0, 0, 0) calc(50% + 0.8px),
                        rgba(0, 0, 0, 0) 100%
                    ),
                    linear-gradient(
                        to top right,
                        rgba(0, 0, 0, 0) 0%,
                        rgba(0, 0, 0, 0) calc(50% - 0.8px),
                        rgba(0, 0, 0, 1) 50%,
                        rgba(0, 0, 0, 0) calc(50% + 0.8px),
                        rgba(0, 0, 0, 0) 100%
                    );
            `;
        } else if (color === "wheel") {
            return css`
                background: url(/images/color_wheel.png);
                background-size: 118%;
                background-position: center;
            `;
        } else if (color === "transparent-borderless") {
            return css`
                background: url(/images/checker.png);
                background-size: contain;
            `;
        } else {
            return css`
                background: ${color};
            `;
        }
    }}
    ${({ $metal }) =>
        $metal &&
        css`
            background-image: linear-gradient(
                135deg,
                color-mix(in srgb, white 55%, transparent) 0%,
                transparent 38% 58%,
                color-mix(in srgb, black 45%, transparent) 100%
            );
        `}
    border: ${(props) =>
        props.selected ? "2px solid #ffffff" : "1px solid #ececec"};

    transform: ${(props) => (props.selected ? "scale(1.1)" : "none")};

    padding: 1px;
    border-radius: 35px;
    margin-right: 2px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    @media (max-width: 600px) {
        width: 24px;
        height: 24px;
    }
`;
