import styled from "styled-components";
import { studioTokens as studio } from "@styles/tokens";
import { tx } from "@components/context/I18nContext";
import { CustomDropdown } from "@features/studio/components/CustomDropdown";
import {
    brandMenuPanel,
    brandMenuRow,
} from "@features/studio/styles/brandMenu";
import { AI_VOICES, AiVoice } from "@features/ai-avatar/aiBot";

const title = (voice: string) => voice[0].toUpperCase() + voice.slice(1);

const Chevron = () => (
    <svg
        width="12"
        height="12"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
    >
        <path d="m6 9 6 6 6-6" />
    </svg>
);

const Check = () => (
    <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
    >
        <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
);

/** A bot's voice: a brand menu, not the browser's select. */
export function VoiceMenu({
    value,
    onChange,
    labelledBy,
}: {
    value: AiVoice;
    onChange: (voice: AiVoice) => void;
    labelledBy?: string;
}) {
    return (
        <CustomDropdown
            align="right"
            padding={6}
            caption={({ toggled }) => (
                <Caption
                    type="button"
                    aria-haspopup="menu"
                    aria-expanded={toggled}
                    aria-labelledby={labelledBy}
                >
                    {title(value)}
                    <Chevron />
                </Caption>
            )}
        >
            {({ toggle }) => (
                <Menu
                    role="menu"
                    aria-label={tx("Voice")}
                    onKeyDown={(e) => {
                        if (e.key !== "ArrowDown" && e.key !== "ArrowUp")
                            return;
                        e.preventDefault();
                        const rows = Array.from(
                            e.currentTarget.querySelectorAll<HTMLElement>(
                                "button"
                            )
                        );
                        const i = rows.indexOf(
                            document.activeElement as HTMLElement
                        );
                        const next =
                            e.key === "ArrowDown"
                                ? (i + 1) % rows.length
                                : (i - 1 + rows.length) % rows.length;
                        rows[next]?.focus();
                    }}
                >
                    {AI_VOICES.map((voice) => (
                        <button
                            key={voice}
                            type="button"
                            role="menuitemradio"
                            aria-checked={voice === value}
                            autoFocus={voice === value}
                            onClick={() => {
                                toggle(false);
                                onChange(voice);
                            }}
                        >
                            {title(voice)}
                            {voice === value && <Check />}
                        </button>
                    ))}
                </Menu>
            )}
        </CustomDropdown>
    );
}

const Caption = styled.button`
    display: inline-flex;
    align-items: center;
    gap: 6px;
    box-sizing: border-box;
    min-height: 32px;
    padding: 0 10px 0 12px;
    border: 1px solid var(--studio-line);
    border-radius: var(--studio-radius-control);
    background: var(--studio-surface, ${studio.color.surface});
    color: var(--studio-secondary);
    font: 13px/1 var(--studio-font, sans-serif);
    white-space: nowrap;
    cursor: pointer;
    > svg {
        color: var(--studio-muted);
        transition: transform 0.15s ease;
    }
    &[aria-expanded="true"] > svg {
        transform: rotate(180deg);
    }
    &:focus-visible {
        outline: 2px solid var(--studio-muted);
        outline-offset: -2px;
    }
`;

const Menu = styled.div`
    ${brandMenuPanel}
    min-width: 140px;
    max-height: 280px;
    overflow-y: auto;
    & > button {
        ${brandMenuRow}
    }
`;
