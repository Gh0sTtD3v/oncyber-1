import styled from "styled-components";
import { tx, useCyberTranslation } from "@components/context/I18nContext";
import Avatar from "@ui/components/Avatar";
import {
    requestAiDirect,
    useAiDirectMessages,
} from "@features/ai-avatar/aiDirectMessages";
import { baseTokens as base, lobbyTokens as lobby } from "@styles/tokens";

/**
 * The people list's AI section: the space's AI avatars, each opening a
 * direct message with it in the chat. Hidden when the space has none.
 */
export default function AiCharacters({
    search,
    onOpen,
}: {
    search: string;
    /** Called after a conversation is opened (closes the panel). */
    onOpen?: () => void;
}) {
    const { t } = useCyberTranslation();
    const { contacts } = useAiDirectMessages();
    if (contacts.length === 0) return null;
    const query = search.trim().toLowerCase();
    const shown = query
        ? contacts.filter((c) => c.name.toLowerCase().includes(query))
        : contacts;
    if (shown.length === 0) return null;

    return (
        <Section aria-label={t`AI_CHARACTERS`}>
            <Title>{t`AI_CHARACTERS`}</Title>
            <div>
                {shown.map((contact) => (
                    <Row
                        key={contact.avatarId}
                        type="button"
                        aria-label={tx("Message {name}", {
                            name: contact.name,
                        })}
                        onClick={() => {
                            requestAiDirect(contact.avatarId);
                            onOpen?.();
                        }}
                    >
                        <span className="photo">
                            <Avatar
                                size="small"
                                style={{ border: "none" }}
                                src={contact.picture}
                            />
                        </span>
                        <span className="name">{contact.name}</span>
                        <span className="action">{tx("Message")}</span>
                    </Row>
                ))}
            </div>
        </Section>
    );
}

const Section = styled.section`
    margin-top: 8px;
    border-top: 1px solid ${base.color.line.subtle};
`;

const Title = styled.p`
    margin: 8px 0 0;
    color: ${lobby.color.secondary};
    font: 500 11px/20px var(--oc-font, sans-serif);
`;

/* The same row as a player's: a 26 px photo, a 13 px name, quiet action. */
const Row = styled.button`
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 40px;
    padding: 4px 2px;
    box-sizing: border-box;
    border: 0;
    border-radius: ${lobby.panel.iconRadius}px;
    background: transparent;
    color: ${lobby.color.ink};
    font: inherit;
    text-align: left;
    cursor: pointer;

    & + & {
        border-top: 1px solid ${base.color.line.faint};
    }

    &:hover {
        background: ${base.color.line.faint};
    }

    &:focus-visible {
        outline: ${base.focus.width}px solid ${base.color.accent};
        outline-offset: ${base.focus.offset}px;
    }

    .photo {
        display: flex;
        flex: none;
        border-radius: 50%;
        background: ${base.color.line.faint};
    }

    .photo .ds-avatar {
        width: 26px !important;
        height: 26px !important;
        min-width: 26px !important;
        min-height: 26px !important;
    }

    .name {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: 13px;
    }

    .action {
        flex: none;
        color: ${lobby.color.secondary};
        font-size: 12px;
    }
`;
