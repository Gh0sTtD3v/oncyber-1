import { useEffect, useRef, useState } from "react";
import styled from "styled-components";
import { NButton } from "@features/studio/components/StudioButton";
import { Label } from "@features/studio/styles/Label";
import { studioTokens as studio } from "@styles/tokens";
import { tx } from "@components/context/I18nContext";
import AIApi from "@api/ai/_api";
import { KNOWLEDGE_LIMITS } from "@features/ai-avatar/knowledge";
import {
    KNOWLEDGE_ACCEPT,
    readKnowledgeFile,
} from "@features/ai-avatar/readKnowledgeFile";

interface ListedFile {
    id: string;
    name: string;
    chars: number;
}

const READ_PROBLEMS: Record<string, string> = {
    unsupported: "{name}: use a .txt, .md, .csv, .json, .html or .pdf file.",
    "too-big": "{name} is too large (15 MB at most).",
    empty: "{name} has no text to read (a scanned PDF has none).",
    unreadable: "Couldn't read {name}.",
    full: "{name}: a bot holds {max} files at most.",
};

const fmt = (n: number) => n.toLocaleString();

/**
 * What a bot knows: files added here are read in the browser and only their
 * text goes to the server, which keeps it for this bot. The first 12,000
 * characters, across all files, go into its instructions.
 */
export function KnowledgeFiles({ botId }: { botId: string }) {
    const input = useRef<HTMLInputElement>(null);
    const [files, setFiles] = useState<ListedFile[] | null>(null);
    const [message, setMessage] = useState("");
    const [busy, setBusy] = useState(false);
    const [over, setOver] = useState(false);

    useEffect(() => {
        let live = true;
        AIApi.botKnowledge({ botId, action: "list" })
            .then((res: any) => live && setFiles(res?.files ?? []))
            .catch(() => {
                if (!live) return;
                setFiles([]);
                setMessage(tx("Couldn't load its files."));
            });
        return () => {
            live = false;
        };
    }, [botId]);

    const add = async (picked: File[]) => {
        if (busy || !picked.length) return;
        setBusy(true);
        setMessage("");
        const problems: string[] = [];
        try {
            for (const file of picked) {
                const read = await readKnowledgeFile(file);
                if (read.type !== "ok") {
                    problems.push(
                        tx(READ_PROBLEMS[read.type], { name: file.name })
                    );
                    continue;
                }
                try {
                    const res: any = await AIApi.opts({
                        timeout: 30_000,
                    }).botKnowledge({
                        botId,
                        action: "add",
                        name: file.name,
                        text: read.text,
                    });
                    if (res?.type === "ok") setFiles(res.files);
                    else
                        problems.push(
                            tx(
                                READ_PROBLEMS[res?.type] ??
                                    READ_PROBLEMS.unreadable,
                                {
                                    name: file.name,
                                    max: KNOWLEDGE_LIMITS.files,
                                }
                            )
                        );
                } catch {
                    problems.push(
                        tx("Couldn't save {name}. Try again.", {
                            name: file.name,
                        })
                    );
                }
            }
        } finally {
            setBusy(false);
            setMessage(problems.join(" "));
        }
    };

    const remove = async (fileId: string) => {
        if (busy) return;
        setBusy(true);
        setMessage("");
        try {
            const res: any = await AIApi.botKnowledge({
                botId,
                action: "remove",
                fileId,
            });
            setFiles(res?.files ?? []);
        } catch {
            setMessage(tx("Couldn't remove the file. Try again."));
        } finally {
            setBusy(false);
        }
    };

    const total = (files ?? []).reduce((sum, f) => sum + f.chars, 0);
    const limit = KNOWLEDGE_LIMITS.promptChars;

    return (
        <Group aria-label={tx("Knowledge")}>
            <Label className="component-label">{tx("Knowledge")}</Label>
            <Hint>
                {tx(
                    "Files it can answer from. Only their text is kept, on the server."
                )}
            </Hint>
            {files === null ? (
                <Hint>{tx("Loading…")}</Hint>
            ) : files.length ? (
                <List>
                    {files.map((f) => (
                        <li key={f.id}>
                            <FileName title={f.name}>{f.name}</FileName>
                            <Size>{tx("{n} chars", { n: fmt(f.chars) })}</Size>
                            <NButton
                                size="small"
                                outline
                                overrideTheme="dark"
                                disabled={busy}
                                aria-label={tx("Remove {name}", {
                                    name: f.name,
                                })}
                                onClick={() => remove(f.id)}
                            >
                                {tx("Remove")}
                            </NButton>
                        </li>
                    ))}
                </List>
            ) : null}
            <Drop
                type="button"
                data-over={over || undefined}
                disabled={
                    busy || (files?.length ?? 0) >= KNOWLEDGE_LIMITS.files
                }
                onClick={() => input.current?.click()}
                onDragOver={(e) => {
                    e.preventDefault();
                    setOver(true);
                }}
                onDragLeave={() => setOver(false)}
                onDrop={(e) => {
                    e.preventDefault();
                    setOver(false);
                    add(Array.from(e.dataTransfer.files ?? []));
                }}
            >
                {busy
                    ? tx("Reading…")
                    : tx("Add files: drop them here or click to choose")}
            </Drop>
            <input
                ref={input}
                type="file"
                multiple
                hidden
                accept={KNOWLEDGE_ACCEPT}
                onChange={(e) => {
                    const picked = Array.from(e.target.files ?? []);
                    e.target.value = "";
                    add(picked);
                }}
            />
            {message ? <Problem role="alert">{message}</Problem> : null}
            {files?.length ? (
                <Hint>
                    {total > limit
                        ? tx(
                              "It uses the first {limit} of {total} characters; the rest is left out.",
                              { limit: fmt(limit), total: fmt(total) }
                          )
                        : tx("{total} of {limit} characters used.", {
                              total: fmt(total),
                              limit: fmt(limit),
                          })}
                </Hint>
            ) : null}
        </Group>
    );
}

const Group = styled.section`
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-top: 8px;
    border-top: 1px solid var(--studio-line, ${studio.color.line});
`;

const List = styled.ul`
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 6px;
    > li {
        display: flex;
        align-items: center;
        gap: 8px;
    }
`;

const FileName = styled.span`
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font: ${studio.font.label} var(--studio-font, ${studio.font.sans});
    color: var(--studio-ink, ${studio.color.ink});
`;

const Size = styled.span`
    font: ${studio.font.label} var(--studio-font, ${studio.font.sans});
    color: var(--studio-muted, ${studio.color.muted});
    white-space: nowrap;
`;

const Drop = styled.button`
    box-sizing: border-box;
    width: 100%;
    min-height: 56px;
    padding: 12px;
    border: 1px dashed var(--studio-line, ${studio.color.line});
    border-radius: var(--studio-radius-control);
    background: transparent;
    color: var(--studio-secondary);
    font: ${studio.font.label} var(--studio-font, ${studio.font.sans});
    cursor: pointer;
    &[data-over],
    &:hover:not(:disabled) {
        border-color: var(--studio-muted);
        color: var(--studio-ink, ${studio.color.ink});
    }
    &:disabled {
        cursor: default;
        opacity: 0.5;
    }
    &:focus-visible {
        outline: 2px solid var(--studio-muted);
        outline-offset: -2px;
    }
`;

const Hint = styled.p`
    margin: 0;
    font: ${studio.font.label} var(--studio-font, ${studio.font.sans});
    color: var(--studio-muted, ${studio.color.muted});
`;

const Problem = styled(Hint)`
    color: ${studio.color.danger};
`;
