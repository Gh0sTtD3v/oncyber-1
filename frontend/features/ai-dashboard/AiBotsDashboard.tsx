import { useContext, useEffect, useState } from "react";
import { useRouter } from "next/router";
import styled from "styled-components";
import { UserContext } from "@components/context/UserContext";
import { useSignInSheet } from "@ui/components/ConnectWallet/SignInSheetHost";
import { NButton } from "@features/studio/components/StudioButton";
import { StudioTheme } from "@features/studio/styles/StudioTheme";
import { studioTokens as studio } from "@styles/tokens";
import { tx } from "@components/context/I18nContext";
import AIApi from "@api/ai/_api";
import {
    AI_BOT_LIMITS,
    AiBot,
    AiBotFields,
    botLabel,
    normalizeBotFields,
} from "@features/ai-avatar/aiBot";
import { OpenAiKeyField } from "./OpenAiKeyField";
import { BotFields } from "./BotFields";
import { BotPicture } from "./BotPicture";
import { KnowledgeFiles } from "./KnowledgeFiles";

/**
 * The AI bots dashboard (/ai): anyone signed in makes bots here, with
 * a name, instructions, voice and knowledge files, and sets the OpenAI key
 * they talk with. In Studio, any AI avatar can then speak as one of them.
 */
export function AiBotsDashboard() {
    const { isSignedIn, isAnonInitialized } = useContext(UserContext);
    const signIn = useSignInSheet();
    const signedIn = !!isSignedIn;

    return (
        <Page data-studio-surface>
            <StudioTheme />
            <Header>
                <div>
                    <Title>{tx("AI bots")}</Title>
                    <Hint>
                        {tx(
                            "Make characters visitors talk to out loud. In Studio, switch AI on for an avatar and pick one of your bots."
                        )}
                    </Hint>
                </div>
                <NButton
                    size="small"
                    outline
                    overrideTheme="dark"
                    onClick={() => window.location.assign("/studio")}
                >
                    {tx("Open Studio")}
                </NButton>
            </Header>
            {!isAnonInitialized ? (
                <Hint>{tx("Loading…")}</Hint>
            ) : signedIn ? (
                <Bots />
            ) : (
                <Card
                    style={{
                        maxWidth: 1100,
                        width: "100%",
                        margin: "0 auto",
                        boxSizing: "border-box",
                    }}
                >
                    <Hint>{tx("Sign in to make bots and set your key.")}</Hint>
                    <div>
                        <NButton size="small" onClick={() => signIn?.open({})}>
                            {tx("Sign in")}
                        </NButton>
                    </div>
                </Card>
            )}
        </Page>
    );
}

function Bots() {
    const router = useRouter();
    const [bots, setBots] = useState<AiBot[] | null>(null);
    const [hasKey, setHasKey] = useState<boolean | null>(null);
    const [message, setMessage] = useState("");
    const [busy, setBusy] = useState(false);
    // The open bot, kept here (so it changes with the list) and in the
    // address (so a reload or link opens it again).
    const [selectedId, setSelectedId] = useState(() =>
        typeof router.query.bot === "string" ? router.query.bot : ""
    );
    const selected = bots?.find((b) => b.id === selectedId) ?? null;

    const select = (id: string) => {
        setSelectedId(id);
        router
            .replace(
                { pathname: router.pathname, query: id ? { bot: id } : {} },
                undefined,
                { shallow: true }
            )
            .catch(() => {});
    };

    useEffect(() => {
        AIApi.myBots({})
            .then((res: any) => setBots(res?.bots ?? []))
            .catch(() => {
                setBots([]);
                setMessage(tx("Couldn't load your bots. Reload to try again."));
            });
    }, []);

    // Open the first bot when none is chosen.
    useEffect(() => {
        if (bots?.length && !selected) select(bots[0].id);
    }, [bots, selectedId]);

    const create = async () => {
        if (busy) return;
        setBusy(true);
        setMessage("");
        try {
            const res: any = await AIApi.saveBot({
                fields: { name: tx("New bot") },
            });
            if (res?.type !== "ok") {
                setMessage(
                    tx("You can have {max} bots at most.", {
                        max: AI_BOT_LIMITS.bots,
                    })
                );
                return;
            }
            setBots((list) => [res.bot, ...(list ?? [])]);
            select(res.bot.id);
        } catch {
            setMessage(tx("Couldn't make a bot. Try again."));
        } finally {
            setBusy(false);
        }
    };

    const save = async (botId: string, patch: Partial<AiBotFields>) => {
        const before = bots?.find((b) => b.id === botId);
        if (!before) return;
        const next = normalizeBotFields({ ...before, ...patch });
        if (JSON.stringify(next) === JSON.stringify(normalizeBotFields(before)))
            return;
        setBots((list) =>
            list?.map((b) => (b.id === botId ? { ...b, ...next } : b))
        );
        try {
            const res: any = await AIApi.saveBot({ botId, fields: next });
            if (res?.bot)
                setBots((list) =>
                    list?.map((b) => (b.id === botId ? res.bot : b))
                );
        } catch {
            setMessage(tx("Couldn't save the bot. Try again."));
        }
    };

    const remove = async (botId: string) => {
        setMessage("");
        try {
            await AIApi.deleteBot({ botId });
            const rest = (bots ?? []).filter((b) => b.id !== botId);
            setBots(rest);
            select(rest[0]?.id ?? "");
        } catch {
            setMessage(tx("Couldn't delete the bot. Try again."));
        }
    };

    return (
        <Columns>
            <Side>
                <Card>
                    <OpenAiKeyField onChange={setHasKey} />
                </Card>
                <Card>
                    <Row>
                        <SectionTitle>{tx("Your bots")}</SectionTitle>
                        <NButton size="small" disabled={busy} onClick={create}>
                            {tx("New bot")}
                        </NButton>
                    </Row>
                    {bots === null ? (
                        <Hint>{tx("Loading…")}</Hint>
                    ) : bots.length ? (
                        <List role="listbox" aria-label={tx("Your bots")}>
                            {bots.map((bot) => (
                                <li key={bot.id}>
                                    <BotRow
                                        type="button"
                                        role="option"
                                        aria-selected={bot.id === selectedId}
                                        onClick={() => select(bot.id)}
                                    >
                                        <span>{botLabel(bot)}</span>
                                        <Id>{bot.id}</Id>
                                    </BotRow>
                                </li>
                            ))}
                        </List>
                    ) : (
                        <Hint>{tx("No bots yet. Make your first one.")}</Hint>
                    )}
                    {message ? <Problem role="alert">{message}</Problem> : null}
                </Card>
            </Side>
            <Main>
                {selected ? (
                    <BotEditor
                        key={selected.id}
                        bot={selected}
                        hasKey={hasKey}
                        onSave={(patch) => save(selected.id, patch)}
                        onDelete={() => remove(selected.id)}
                    />
                ) : bots?.length === 0 ? (
                    <Card>
                        <Hint>
                            {tx(
                                "A bot is a character: a name, instructions, a voice and files it knows. Make one, then pick it for an avatar in Studio."
                            )}
                        </Hint>
                    </Card>
                ) : null}
            </Main>
        </Columns>
    );
}

function BotEditor({
    bot,
    hasKey,
    onSave,
    onDelete,
}: {
    bot: AiBot;
    hasKey: boolean | null;
    onSave: (patch: Partial<AiBotFields>) => void;
    onDelete: () => void;
}) {
    const [copied, setCopied] = useState(false);
    const [confirming, setConfirming] = useState(false);

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(bot.id);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        } catch {
            // The ID is shown; it can be selected by hand.
        }
    };

    return (
        <Card>
            <Row>
                <SectionTitle>{botLabel(bot)}</SectionTitle>
                <Row>
                    <Id title={tx("Bot ID")}>{bot.id}</Id>
                    <NButton
                        size="small"
                        outline
                        overrideTheme="dark"
                        onClick={copy}
                    >
                        {copied ? tx("Copied") : tx("Copy ID")}
                    </NButton>
                </Row>
            </Row>
            {hasKey === false ? (
                <Problem role="status">
                    {tx(
                        "Add your OpenAI API key first: without it, your bots can't talk."
                    )}
                </Problem>
            ) : null}
            <BotPicture
                picture={bot.picture}
                onSave={(picture) => onSave({ picture })}
            />
            <BotFields settings={bot} onSave={onSave} />
            <Divider />
            <KnowledgeFiles botId={bot.id} />
            <Divider />
            <Row>
                <Hint>
                    {confirming
                        ? tx(
                              "Delete this bot and its files? Avatars using it stop talking."
                          )
                        : tx(
                              "Avatars using this bot stop talking if it's deleted."
                          )}
                </Hint>
                {confirming ? (
                    <Row>
                        <NButton
                            size="small"
                            outline
                            overrideTheme="dark"
                            onClick={() => setConfirming(false)}
                        >
                            {tx("Cancel")}
                        </NButton>
                        <NButton size="small" onClick={onDelete}>
                            {tx("Delete bot")}
                        </NButton>
                    </Row>
                ) : (
                    <NButton
                        size="small"
                        outline
                        overrideTheme="dark"
                        onClick={() => setConfirming(true)}
                    >
                        {tx("Delete")}
                    </NButton>
                )}
            </Row>
        </Card>
    );
}

const Page = styled.main`
    box-sizing: border-box;
    min-height: 100dvh;
    padding: 32px clamp(16px, 4vw, 48px) 64px;
    background: var(--studio-bg, ${studio.color.bg});
    color: var(--studio-ink, ${studio.color.ink});
    display: flex;
    flex-direction: column;
    gap: 24px;
`;

const Header = styled.header`
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    max-width: 1100px;
    width: 100%;
    margin: 0 auto;
`;

const Title = styled.h1`
    margin: 0 0 4px;
    font: 600 24px/1.2 var(--studio-font, ${studio.font.sans});
`;

const Columns = styled.div`
    display: grid;
    grid-template-columns: minmax(260px, 360px) minmax(0, 1fr);
    gap: 16px;
    max-width: 1100px;
    width: 100%;
    margin: 0 auto;
    align-items: start;
    @media (max-width: 760px) {
        grid-template-columns: 1fr;
    }
`;

const Side = styled.div`
    display: flex;
    flex-direction: column;
    gap: 16px;
`;

const Main = styled.div`
    min-width: 0;
`;

const Card = styled.section`
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px;
    border: 1px solid var(--studio-line, ${studio.color.line});
    border-radius: 12px;
    background: var(--studio-panel, ${studio.color.panel});
`;

const Row = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
`;

const SectionTitle = styled.h2`
    margin: 0;
    font: 600 15px/1.3 var(--studio-font, ${studio.font.sans});
`;

const List = styled.ul`
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 4px;
`;

const BotRow = styled.button`
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    padding: 8px 10px;
    border: 1px solid transparent;
    border-radius: var(--studio-radius-control);
    background: transparent;
    color: var(--studio-ink, ${studio.color.ink});
    text-align: left;
    cursor: pointer;
    &:hover {
        background: var(--studio-inset);
    }
    &[aria-selected="true"] {
        background: var(--studio-inset);
        border-color: var(--studio-line, ${studio.color.line});
    }
    &:focus-visible {
        outline: 2px solid var(--studio-muted);
        outline-offset: -2px;
    }
`;

const Id = styled.code`
    font: 12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace;
    color: var(--studio-muted, ${studio.color.muted});
`;

const Divider = styled.hr`
    width: 100%;
    margin: 4px 0;
    border: 0;
    border-top: 1px solid var(--studio-line, ${studio.color.line});
`;

const Hint = styled.p`
    margin: 0;
    font: ${studio.font.label} var(--studio-font, ${studio.font.sans});
    color: var(--studio-muted, ${studio.color.muted});
`;

const Problem = styled(Hint)`
    color: ${studio.color.danger};
`;
