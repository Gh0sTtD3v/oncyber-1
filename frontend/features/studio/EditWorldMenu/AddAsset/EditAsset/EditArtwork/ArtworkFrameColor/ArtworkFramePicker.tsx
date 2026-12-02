import { useEffect, useReducer, useRef, useState } from "react";
import styled, { css } from "styled-components";
import { Field } from "@features/studio/styles/Field";
import { Label } from "@features/studio/styles/Label";
import Slider from "@features/studio/styles/Slider";
import { TextInput } from "@features/studio/styles/Input";
import { Toggle } from "@features/studio/components/Toggle";
import { studioAction } from "@features/studio/styles/primitives";
import { studioTokens as studio } from "@styles/tokens";
import { tx } from "@components/context/I18nContext";
import {
    ArtworkFrame,
    FRAME_STYLES,
    GALLERY_CREDIT_MAX,
    GalleryCredit,
    GALLERY_FRAME_COLORS,
    GALLERY_FRAME_LIMITS,
    GALLERY_PADDING_COLORS,
    normalizeCredit,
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

/** Colours for media that only take the classic border (no frame styles). */
const colors = ["#020202", "#5D4E43", "#CBA781"];

const HEX = /^#[a-f0-9]{6}$/i;

const STYLE_TITLES: Record<PickedStyle, string> = {
    none: "None",
    flat: "Flat",
    gallery: "Gallery",
    lobby: "Lobby",
    shadowbox: "Shadow box",
    metal: "Metal",
};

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

    // Artist details are opt-in: the switch only opens the fields, and the
    // credit is saved once a field is filled in.
    const shown = shownFrame(state);
    const [creditOpen, setCreditOpen] = useState(() => !!shown?.credit);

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
            <Segmented
                role="group"
                aria-labelledby="frame-style-label"
                style={{ ["--columns" as string]: 3 }}
            >
                {(["none", ...FRAME_STYLES] as PickedStyle[]).map((style) => {
                    const selected = picked === style;
                    return (
                        <SegmentButton
                            key={style}
                            type="button"
                            aria-pressed={selected}
                            disabled={disabled}
                            $selected={selected}
                            onClick={() => dispatch({ type: "style", style })}
                        >
                            {tx(STYLE_TITLES[style])}
                        </SegmentButton>
                    );
                })}
            </Segmented>

            {picked !== "none" ? (
                <GalleryControls data-testid="gallery-frame-controls">
                    <Label className="component-label">
                        {tx("Frame color")}
                    </Label>
                    <Swatches
                        disabled={disabled}
                        value={color}
                        options={GALLERY_FRAME_COLORS.map((it) => [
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

                    {shown ? (
                        <Row>
                            <Label className="component-label">
                                {tx("Wall label")}
                            </Label>
                            <Toggle
                                label={tx("Wall label")}
                                value={shown.label}
                                disabled={disabled}
                                onChange={(label) =>
                                    dispatch({ type: "set", patch: { label } })
                                }
                            />
                        </Row>
                    ) : null}
                    {shown?.label ? (
                        <>
                            <Row>
                                <Label className="component-label">
                                    {tx("Rounded corners")}
                                </Label>
                                <Toggle
                                    label={tx("Rounded corners")}
                                    value={shown.labelRounded}
                                    disabled={disabled}
                                    onChange={(labelRounded) =>
                                        dispatch({
                                            type: "set",
                                            patch: { labelRounded },
                                        })
                                    }
                                />
                            </Row>
                            <Row>
                                <Label className="component-label">
                                    {tx("Artist details")}
                                </Label>
                                <Toggle
                                    label={tx("Artist details")}
                                    value={creditOpen}
                                    disabled={disabled}
                                    onChange={(open) => {
                                        setCreditOpen(open);
                                        if (!open && shown.credit)
                                            dispatch({
                                                type: "set",
                                                patch: { credit: null },
                                            });
                                    }}
                                />
                            </Row>
                            {creditOpen ? (
                                <CreditFields
                                    key={JSON.stringify(shown.credit ?? null)}
                                    credit={shown.credit ?? null}
                                    disabled={disabled}
                                    onPreview={(credit) =>
                                        dispatch({
                                            type: "previewCredit",
                                            credit,
                                        })
                                    }
                                    onSave={(credit) =>
                                        dispatch({
                                            type: "set",
                                            patch: { credit },
                                        })
                                    }
                                />
                            ) : !hasLabelText ? (
                                <Hint>
                                    {tx(
                                        "Give the artwork a title or add artist details to show a label."
                                    )}
                                </Hint>
                            ) : null}
                        </>
                    ) : null}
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
}: {
    value: string;
    options: string[][];
    disabled: boolean;
    customLabel: string;
    onPick: (color: string) => void;
}) {
    const same = (a: string, b: string) =>
        a?.toLowerCase() === b?.toLowerCase();
    const isSwatch = options.some(([it]) => same(it, value));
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
                        value={HEX.test(value) ? value : "#ffffff"}
                        onChange={(event) => onPick(event.target.value)}
                    />
                </ColorCircle>
            </Colors>
        </BorderWrapper>
    );
}

const CREDIT_INPUTS: {
    key: keyof GalleryCredit;
    label: string;
    placeholder: string;
}[] = [
    { key: "artist", label: "Artist name", placeholder: "eg. Jarlan Perez" },
    { key: "location", label: "Location", placeholder: "eg. New York" },
    { key: "title", label: "Artwork title", placeholder: "eg. Onward" },
    { key: "year", label: "Year", placeholder: "eg. 2024" },
    { key: "medium", label: "Medium", placeholder: "eg. Oil on canvas" },
    {
        key: "description",
        label: "Label description",
        placeholder: "eg. Painted over one winter in the studio",
    },
    { key: "x", label: "X handle", placeholder: "eg. @jarlanperez" },
    {
        key: "instagram",
        label: "Instagram handle",
        placeholder: "eg. @jarlanperez",
    },
    { key: "website", label: "Website", placeholder: "eg. jarlanperez.com" },
];

/**
 * The artist's own gallery credit. Typing previews on the label; a field is
 * saved when it loses focus or on Enter, so each edit is one undo step.
 * `credit` is the saved credit, not the preview, so a save sees the change.
 */
function CreditFields({
    credit,
    disabled,
    onPreview,
    onSave,
}: {
    credit: GalleryCredit | null;
    disabled: boolean;
    onPreview: (credit: GalleryCredit | null) => void;
    onSave: (credit: GalleryCredit | null) => void;
}) {
    const [values, setValues] = useState<GalleryCredit>(() => ({
        ...(credit || {}),
        x: credit?.x ? "@" + credit.x : "",
        instagram: credit?.instagram ? "@" + credit.instagram : "",
    }));

    const save = () => {
        const next = normalizeCredit(values);
        if (JSON.stringify(next) !== JSON.stringify(credit ?? null)) {
            onSave(next);
        }
    };

    return (
        <CreditGrid>
            {CREDIT_INPUTS.map(({ key, label, placeholder }) => (
                <CreditField key={key}>
                    <Label className="component-label" id={`credit-${key}`}>
                        {tx(label)}
                    </Label>
                    <TextInput
                        aria-labelledby={`credit-${key}`}
                        value={values[key] || ""}
                        maxLength={
                            GALLERY_CREDIT_MAX[key] +
                            (key === "x" || key === "instagram" ? 1 : 0)
                        }
                        placeholder={placeholder}
                        disabled={disabled}
                        autoComplete="off"
                        spellCheck={
                            key === "artist" ||
                            key === "title" ||
                            key === "description"
                        }
                        onChange={(event) => {
                            const next = {
                                ...values,
                                [key]: event.target.value,
                            };
                            setValues(next);
                            onPreview(normalizeCredit(next));
                        }}
                        onBlur={save}
                        onKeyDown={(event) => {
                            if (!event.repeat && event.key === "Enter") save();
                        }}
                    />
                </CreditField>
            ))}
        </CreditGrid>
    );
}

const CreditGrid = styled.div`
    display: flex;
    flex-direction: column;
    gap: 8px;
`;

const CreditField = styled.div`
    display: flex;
    flex-direction: column;
    gap: 4px;
`;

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

const GalleryControls = styled.div`
    display: flex;
    flex-direction: column;
    gap: ${studio.space.fieldGap}px;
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
    margin-top: -6px;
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
