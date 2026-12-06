import React, { useEffect, useId, useRef, useState } from "react";
import styled from "styled-components";
import { baseTokens as base, lobbyTokens as lobby } from "@styles/tokens";
import {
    DEEPEST_SKIN,
    EYE_COLOURS,
    FAIREST_SKIN,
    HAIR_COLOURS,
    MADE_BASES,
    MADE_SLIDERS,
    SUIT_COLOURS,
    madeDefault,
    type MadeBase,
    type MadeFigure,
} from "@features/procedural-avatar/made";
import {
    madeAvatarOf,
    madeAvatarUrl,
} from "@features/procedural-avatar/catalogue";

/** How long the sliders rest before the avatar in the lobby is rebuilt. */
const SETTLE_MS = 250;

type Slider = (typeof MADE_SLIDERS)[number];

/** A stepped strip of the colours a slider runs through. */
const swatches = (colours: string[]) => {
    const share = 100 / colours.length;
    return `linear-gradient(to right, ${colours
        .map(
            (colour, i) =>
                `${colour} ${(i * share).toFixed(2)}% ${(
                    (i + 1) *
                    share
                ).toFixed(2)}%`
        )
        .join(", ")})`;
};

function trackOf(key: Slider["key"], made: MadeFigure) {
    switch (key) {
        case "skin": {
            const own =
                MADE_BASES.find((entry) => entry.id === made.base)?.tone ??
                MADE_BASES[0].tone;
            return `linear-gradient(to right, ${FAIREST_SKIN}, ${own}, ${DEEPEST_SKIN})`;
        }
        case "hair":
            return swatches(HAIR_COLOURS.map((entry) => entry.colour));
        case "eyes":
            return swatches(EYE_COLOURS.map((entry) => entry.light));
        case "suit":
            return swatches(SUIT_COLOURS.map((entry) => entry.colour));
        default:
            return undefined;
    }
}

/** What a slider's value reads as beside its label. */
function valueOf(key: Slider["key"], made: MadeFigure) {
    const value = made[key];
    switch (key) {
        case "hair":
            return HAIR_COLOURS[value]?.name;
        case "eyes":
            return EYE_COLOURS[value]?.name;
        case "suit":
            return SUIT_COLOURS[value]?.name;
        default:
            return value === 0
                ? "As drawn"
                : `${value > 0 ? "+" : "−"}${Math.abs(value)}`;
    }
}

type Props = {
    /** The avatar worn now; its sliders are where the panel starts. */
    selectedId?: string;
    /** Wear this address, made with the sliders. */
    onMake: (url: string) => void;
};

/**
 * The Custom tab of the avatar picker: a figure avatar made with sliders.
 * Each change is worn in the lobby once the sliders rest, and saved as
 * any choice is; the address holds the whole avatar (made.ts), so
 * everyone sees the same person.
 */
export default function MadeAvatarPanel({ selectedId, onMake }: Props) {
    const [made, setMade] = useState<MadeFigure>(
        () => madeAvatarOf(selectedId) ?? madeDefault()
    );
    const ids = useId();
    const timer = useRef<ReturnType<typeof setTimeout>>();
    const worn = useRef(selectedId);
    worn.current = selectedId;
    const make = useRef(onMake);
    make.current = onMake;

    const wear = (next: MadeFigure, now = false) => {
        clearTimeout(timer.current);
        const url = madeAvatarUrl(next);
        const go = () => {
            if (url !== worn.current) make.current(url);
        };
        if (now) go();
        else timer.current = setTimeout(go, SETTLE_MS);
    };
    useEffect(() => () => clearTimeout(timer.current), []);

    const change = (next: MadeFigure, now = false) => {
        setMade(next);
        wear(next, now);
    };
    const chooseBase = (id: MadeBase) => {
        if (id === made.base) return;
        // The other character's own colours, with the body kept.
        const own = madeDefault(id);
        const was = madeDefault(made.base);
        change(
            {
                ...made,
                base: id,
                hair: made.hair === was.hair ? own.hair : made.hair,
                eyes: made.eyes === was.eyes ? own.eyes : made.eyes,
            },
            true
        );
    };
    /** The world behind the picker listens for keys too. */
    const keepKeys = (event: React.KeyboardEvent) => {
        if (event.key !== "Escape" && event.key !== "Tab")
            event.stopPropagation();
    };

    return (
        <Panel aria-label="Make your avatar">
            <div
                className="made-bases"
                role="radiogroup"
                aria-label="Start from"
                onKeyDown={(event) => {
                    keepKeys(event);
                    const at = MADE_BASES.findIndex(
                        (entry) => entry.id === made.base
                    );
                    const step =
                        event.key === "ArrowRight" || event.key === "ArrowDown"
                            ? 1
                            : event.key === "ArrowLeft" ||
                              event.key === "ArrowUp"
                            ? -1
                            : 0;
                    if (!step) return;
                    event.preventDefault();
                    const next =
                        MADE_BASES[
                            (at + step + MADE_BASES.length) % MADE_BASES.length
                        ];
                    chooseBase(next.id);
                    (
                        event.currentTarget.querySelector(
                            `[data-base="${next.id}"]`
                        ) as HTMLElement
                    )?.focus();
                }}
            >
                <span className="made-label">Start from</span>
                {MADE_BASES.map((entry) => (
                    <button
                        key={entry.id}
                        type="button"
                        role="radio"
                        data-base={entry.id}
                        aria-checked={made.base === entry.id}
                        tabIndex={made.base === entry.id ? 0 : -1}
                        onClick={() => chooseBase(entry.id)}
                    >
                        {entry.name}
                    </button>
                ))}
                <button
                    type="button"
                    className="made-reset"
                    onClick={() => change(madeDefault(made.base), true)}
                >
                    Reset
                </button>
            </div>
            <div className="made-sliders">
                {MADE_SLIDERS.map((slider) => {
                    const track = trackOf(slider.key, made);
                    const id = `${ids}${slider.key}`;
                    const value = made[slider.key];
                    const reads = valueOf(slider.key, made);
                    return (
                        <div className="made-slider" key={slider.key}>
                            <label htmlFor={id}>
                                <span>{slider.label}</span>
                                <span className="made-value">{reads}</span>
                            </label>
                            <input
                                id={id}
                                type="range"
                                min={slider.min}
                                max={slider.max}
                                step={1}
                                value={value}
                                aria-valuetext={`${reads}, ${slider.ends[0]} to ${slider.ends[1]}`}
                                data-coloured={track ? "" : undefined}
                                style={
                                    {
                                        "--track": track,
                                        "--at": `${
                                            ((value - slider.min) /
                                                (slider.max - slider.min)) *
                                            100
                                        }%`,
                                    } as React.CSSProperties
                                }
                                onKeyDown={keepKeys}
                                onChange={(event) =>
                                    change({
                                        ...made,
                                        [slider.key]: Number(
                                            event.target.value
                                        ),
                                    })
                                }
                            />
                        </div>
                    );
                })}
            </div>
        </Panel>
    );
}

const Panel = styled.div`
    box-sizing: border-box;
    min-height: var(--strip-height, 210px);
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 14px 24px 16px;
    pointer-events: auto;
    text-shadow: ${lobby.glass.textShadow};
    .made-bases {
        display: flex;
        align-items: center;
        gap: 4px;
    }
    .made-label {
        margin-right: 6px;
        color: ${lobby.color.secondary};
        font-size: 12px;
    }
    .made-bases button {
        height: 28px;
        padding: 0 12px;
        border: 1px solid ${base.color.line.faint};
        border-radius: 999px;
        background: transparent;
        color: ${lobby.color.secondary};
        font-size: 12px;
        line-height: 20px;
        transition: border-color ${base.motion.fast}ms ease,
            color ${base.motion.fast}ms ease;
    }
    .made-bases button:hover {
        color: ${lobby.color.ink};
    }
    .made-bases [aria-checked="true"] {
        border-color: #ffffff99;
        color: ${lobby.color.ink};
    }
    .made-bases .made-reset {
        margin-left: auto;
        border-color: transparent;
    }
    .made-sliders {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px 28px;
    }
    @media (max-width: 560px) {
        .made-sliders {
            grid-template-columns: minmax(0, 1fr);
        }
    }
    .made-slider label {
        display: flex;
        justify-content: space-between;
        gap: 8px;
        font-size: 12px;
        line-height: 18px;
    }
    .made-value {
        color: ${lobby.color.secondary};
        font-family: var(--oc-mono, "SFMono-Regular", monospace);
        font-size: 11px;
        letter-spacing: -0.02em;
    }
    input[type="range"] {
        --rail: 4px;
        display: block;
        width: 100%;
        height: 20px;
        margin: 2px 0 0;
        background: transparent;
        appearance: none;
        -webkit-appearance: none;
        cursor: pointer;
    }
    input[type="range"]:focus-visible {
        outline: 2px solid var(--oc-accent, #2567ff);
        outline-offset: 2px;
        border-radius: 6px;
    }
    /* The rail: the colours it runs through, or a plain line filled to
       the value. */
    input[type="range"]::-webkit-slider-runnable-track {
        height: var(--rail);
        border-radius: 999px;
        background: linear-gradient(
                to right,
                ${lobby.color.ink} var(--at),
                ${base.color.line.faint} var(--at)
            )
            center / 100% 100%;
    }
    input[type="range"]::-moz-range-track {
        height: var(--rail);
        border-radius: 999px;
        background: linear-gradient(
            to right,
            ${lobby.color.ink} var(--at),
            ${base.color.line.faint} var(--at)
        );
    }
    input[type="range"][data-coloured] {
        --rail: 8px;
    }
    input[type="range"][data-coloured]::-webkit-slider-runnable-track {
        background: var(--track);
        box-shadow: inset 0 0 0 1px #ffffff26;
    }
    input[type="range"][data-coloured]::-moz-range-track {
        background: var(--track);
        box-shadow: inset 0 0 0 1px #ffffff26;
    }
    input[type="range"]::-webkit-slider-thumb {
        -webkit-appearance: none;
        width: 16px;
        height: 16px;
        margin-top: calc((var(--rail) - 16px) / 2);
        border: 2px solid #15171c;
        border-radius: 50%;
        background: ${lobby.color.ink};
        box-shadow: 0 1px 4px #0006;
    }
    input[type="range"]::-moz-range-thumb {
        width: 12px;
        height: 12px;
        border: 2px solid #15171c;
        border-radius: 50%;
        background: ${lobby.color.ink};
        box-shadow: 0 1px 4px #0006;
    }
`;
