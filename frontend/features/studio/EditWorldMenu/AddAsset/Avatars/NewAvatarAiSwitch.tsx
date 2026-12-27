import { useState } from "react";
import styled from "styled-components";
import { Toggle } from "@features/studio/components/Toggle";
import { Label } from "@features/studio/styles/Label";
import { studioTokens as studio } from "@styles/tokens";
import { tx } from "@components/context/I18nContext";

/** Remembered per browser, so the choice holds while placing several. */
export const NEW_AVATAR_AI_KEY = "studio:new-avatar-ai";

function readStored() {
    try {
        return localStorage.getItem(NEW_AVATAR_AI_KEY) === "1";
    } catch {
        return false;
    }
}

/** Whether avatars placed from the picker get AI switched on. */
export function useNewAvatarAi(): [boolean, (on: boolean) => void] {
    const [on, setOn] = useState(readStored);
    return [
        on,
        (next) => {
            setOn(next);
            try {
                localStorage.setItem(NEW_AVATAR_AI_KEY, next ? "1" : "0");
            } catch {
                // Private mode: kept for this visit only.
            }
        },
    ];
}

/** "AI for new avatars": the picker's switch above the avatar grid. */
export function NewAvatarAiSwitch({
    value,
    onChange,
}: {
    value: boolean;
    onChange: (on: boolean) => void;
}) {
    return (
        <Box>
            <Row>
                <Label className="component-label">
                    {tx("AI for new avatars")}
                </Label>
                <Toggle
                    label={tx("AI for new avatars")}
                    value={value}
                    onChange={onChange}
                />
            </Row>
            <Hint>
                {value
                    ? tx(
                          "Avatars you place can talk with visitors and guide them to artworks. Change it per avatar after adding."
                      )
                    : tx("Avatars you place just stand and animate.")}
            </Hint>
        </Box>
    );
}

const Box = styled.div`
    display: flex;
    flex-direction: column;
    gap: 2px;
    /* Clear of the panel's edges, in line with the cards below. */
    padding: 0 ${studio.space.gridGap}px;
`;

const Row = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 32px;
`;

const Hint = styled.p`
    margin: 0;
    font: ${studio.font.label} var(--studio-font, ${studio.font.sans});
    color: var(--studio-muted, ${studio.color.muted});
`;
