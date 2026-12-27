import { useEffect, useState } from "react";
import styled from "styled-components";
import { tx } from "@components/context/I18nContext";
import { CustomDropdown } from "@features/studio/components/CustomDropdown";
import {
    brandMenuPanel,
    brandMenuRow,
} from "@features/studio/styles/brandMenu";
import { studioTokens as studio } from "@styles/tokens";
import AIApi from "@api/ai/_api";
import { AiBot, botLabel } from "@features/ai-avatar/aiBot";

export const AI_BOTS_DASHBOARD = "/ai";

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

type Bots =
    | { type: "loading" }
    | { type: "ok"; bots: AiBot[] }
    | { type: "error" };

/**
 * Which bot the avatar speaks as: the signed-in account's bots from the AI
 * bots dashboard, each shown by name and ID. A brand menu, not the
 * browser's select.
 */
export function BotPicker({
    value,
    onChange,
    labelledBy,
}: {
    value: string;
    onChange: (botId: string) => void;
    labelledBy?: string;
}) {
    const [bots, setBots] = useState<Bots>({ type: "loading" });

    const load = () =>
        AIApi.myBots({})
            .then((res: any) => setBots({ type: "ok", bots: res?.bots ?? [] }))
            .catch(() => setBots({ type: "error" }));

    useEffect(() => {
        load();
    }, []);

    const list = bots.type === "ok" ? bots.bots : [];
    const current = list.find((b) => b.id === value);
    const caption = !value
        ? tx("Choose a bot")
        : current
        ? botLabel(current)
        : value;

    return (
        <Wrap>
            <CustomDropdown
                align="right"
                padding={6}
                onOpen={load}
                caption={({ toggled }) => (
                    <Caption
                        type="button"
                        aria-haspopup="menu"
                        aria-expanded={toggled}
                        aria-labelledby={labelledBy}
                    >
                        <span>{caption}</span>
                        <Chevron />
                    </Caption>
                )}
            >
                {({ toggle }) => (
                    <Menu
                        role="menu"
                        aria-label={tx("Bot")}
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
                        {bots.type === "loading" ? (
                            <Note>{tx("Loading your bots…")}</Note>
                        ) : bots.type === "error" ? (
                            <Note>{tx("Couldn't load your bots.")}</Note>
                        ) : !list.length ? (
                            <Note>{tx("You have no bots yet.")}</Note>
                        ) : null}
                        {list.map((bot) => (
                            <button
                                key={bot.id}
                                type="button"
                                role="menuitemradio"
                                aria-checked={bot.id === value}
                                autoFocus={bot.id === value}
                                onClick={() => {
                                    toggle(false);
                                    onChange(bot.id);
                                }}
                            >
                                <Name>
                                    <span>{botLabel(bot)}</span>
                                    <Id>{bot.id}</Id>
                                </Name>
                                {bot.id === value && <Check />}
                            </button>
                        ))}
                        {value ? (
                            <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                    toggle(false);
                                    onChange("");
                                }}
                            >
                                {tx("No bot")}
                            </button>
                        ) : null}
                    </Menu>
                )}
            </CustomDropdown>
            {value && !current && bots.type === "ok" ? (
                <Hint>
                    {tx(
                        "This bot isn't one of yours. It talks only if its owner edits this world."
                    )}
                </Hint>
            ) : null}
            <Hint>
                <a href={AI_BOTS_DASHBOARD} target="_blank" rel="noopener">
                    {list.length
                        ? tx("Manage your bots and OpenAI key")
                        : tx("Make a bot and set your OpenAI key")}
                </a>
            </Hint>
        </Wrap>
    );
}

const Wrap = styled.div`
    display: flex;
    flex-direction: column;
    gap: 6px;
`;

const Caption = styled.button`
    display: inline-flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    box-sizing: border-box;
    width: 100%;
    min-height: 36px;
    padding: 0 10px 0 12px;
    border: 1px solid var(--studio-line);
    border-radius: var(--studio-radius-control);
    background: var(--studio-surface, ${studio.color.surface});
    color: var(--studio-secondary);
    font: 13px/1 var(--studio-font, sans-serif);
    cursor: pointer;
    > span {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    > svg {
        flex-shrink: 0;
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
    min-width: 240px;
    max-height: 320px;
    overflow-y: auto;
    & > button {
        ${brandMenuRow}
    }
`;

const Name = styled.span`
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    min-width: 0;
    text-align: left;
`;

const Id = styled.code`
    font: 11px/1.3 ui-monospace, SFMono-Regular, Menlo, monospace;
    color: var(--studio-muted);
`;

const Note = styled.p`
    margin: 0;
    padding: 8px 10px;
    font: ${studio.font.label} var(--studio-font, ${studio.font.sans});
    color: var(--studio-muted, ${studio.color.muted});
`;

const Hint = styled.p`
    margin: 0;
    font: ${studio.font.label} var(--studio-font, ${studio.font.sans});
    color: var(--studio-muted, ${studio.color.muted});
    a {
        color: var(--studio-ink, ${studio.color.ink});
        text-decoration: underline;
    }
`;
