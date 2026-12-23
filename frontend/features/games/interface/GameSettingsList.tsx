import React from "react";
import styled from "styled-components";
import { baseTokens as base, lobbyTokens as lobby } from "@styles/tokens";
import {
    rangeText,
    type GameSetting,
    type GameSettingValue,
} from "../contract/gameSettings";
import { moveMenuFocus } from "./gameControls";

/**
 * A game's own settings, drawn by the page: rows with a check for what is
 * on or chosen, a slider for an amount. The game only names them
 * (contract/gameSettings.ts); every control here is the site's.
 */
export default function GameSettingsList({
    settings,
    onChange,
}: {
    settings: GameSetting[];
    onChange(id: string, value: GameSettingValue): void;
}) {
    return (
        <List
            onKeyDown={(event) => {
                // Arrows walk the rows; on a slider they move the slider.
                if ((event.target as HTMLElement).tagName === "BUTTON")
                    moveMenuFocus(event);
            }}
        >
            {settings.map((setting) =>
                setting.kind === "toggle" ? (
                    <button
                        key={setting.id}
                        type="button"
                        role="switch"
                        aria-checked={setting.value}
                        className="setting-row"
                        onClick={() => onChange(setting.id, !setting.value)}
                    >
                        <span>{setting.label}</span>
                        <Check on={setting.value} />
                    </button>
                ) : setting.kind === "choice" ? (
                    <section
                        key={setting.id}
                        role="radiogroup"
                        aria-label={setting.label}
                    >
                        <h3>{setting.label}</h3>
                        {setting.options.map((option) => (
                            <button
                                key={option.id}
                                type="button"
                                role="radio"
                                aria-checked={setting.value === option.id}
                                className="setting-row"
                                onClick={() => onChange(setting.id, option.id)}
                            >
                                <span>{option.label}</span>
                                <Check on={setting.value === option.id} />
                            </button>
                        ))}
                    </section>
                ) : (
                    <section key={setting.id}>
                        <label htmlFor={`game-setting-${setting.id}`}>
                            <span>{setting.label}</span>
                            <output>{rangeText(setting)}</output>
                        </label>
                        <input
                            id={`game-setting-${setting.id}`}
                            type="range"
                            min={setting.min}
                            max={setting.max}
                            step={setting.step}
                            value={setting.value}
                            aria-valuetext={rangeText(setting)}
                            onChange={(event) =>
                                onChange(
                                    setting.id,
                                    Number(event.currentTarget.value)
                                )
                            }
                        />
                    </section>
                )
            )}
        </List>
    );
}

function Check({ on }: { on: boolean }) {
    return (
        <span className="setting-check" aria-hidden="true">
            {on ? "✓" : ""}
        </span>
    );
}

const thumb = `
    width: 16px;
    height: 16px;
    border: 0;
    border-radius: 50%;
    background: ${base.color.ink};
    cursor: pointer;
`;
const track = `
    height: 4px;
    border-radius: 2px;
    background: ${base.color.line.default};
`;

const List = styled.div`
    display: grid;
    gap: 8px;
    section {
        display: grid;
        gap: 6px;
        margin: 8px 0 4px;
    }
    h3,
    label {
        margin: 0 0 2px;
        color: ${lobby.color.secondary};
        font-size: ${base.font.size.sm}px;
        line-height: 20px;
        font-weight: ${base.font.weight.medium};
    }
    label {
        display: flex;
        justify-content: space-between;
        gap: 12px;
    }
    output {
        color: ${lobby.color.meta};
        font-variant-numeric: tabular-nums;
    }
    .setting-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        width: 100%;
        min-height: 44px;
        padding: 10px 12px;
        border: 1px solid ${base.color.line.subtle};
        border-radius: ${base.radius.control}px;
        background: transparent;
        color: ${lobby.color.ink};
        font-size: ${base.font.size.md}px;
        line-height: 20px;
        text-align: left;
        transition: background ${base.motion.fast}ms ease;
    }
    .setting-row > span:first-child {
        min-width: 0;
        overflow-wrap: anywhere;
        unicode-bidi: isolate;
    }
    .setting-row:hover,
    .setting-row[aria-checked="true"] {
        background: ${base.color.line.faint};
    }
    .setting-check {
        display: grid;
        place-items: center;
        flex-shrink: 0;
        width: 18px;
        height: 18px;
        border: 1px solid ${base.color.line.default};
        border-radius: 50%;
        font-size: ${base.font.size.xs}px;
    }
    [aria-checked="true"] > .setting-check {
        border-color: ${base.color.ink};
        background: ${base.color.ink};
        color: ${base.color.paperInk};
    }
    input[type="range"] {
        appearance: none;
        width: 100%;
        height: 24px;
        margin: 0;
        background: transparent;
        cursor: pointer;
    }
    input[type="range"]::-webkit-slider-runnable-track {
        ${track}
    }
    input[type="range"]::-moz-range-track {
        ${track}
    }
    input[type="range"]::-webkit-slider-thumb {
        appearance: none;
        margin-top: -6px;
        ${thumb}
    }
    input[type="range"]::-moz-range-thumb {
        ${thumb}
    }
    @media (prefers-reduced-motion: reduce) {
        .setting-row {
            transition: none;
        }
    }
`;
