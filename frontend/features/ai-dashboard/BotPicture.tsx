import { useId, useRef, useState } from "react";
import styled from "styled-components";
import { NButton } from "@features/studio/components/StudioButton";
import { Label } from "@features/studio/styles/Label";
import { studioTokens as studio } from "@styles/tokens";
import { tx } from "@components/context/I18nContext";
import { uploadFile } from "@utils/factory/httpPinata";
import { PICTURE_GATEWAY } from "@features/ai-avatar/aiBot";

/**
 * The bot's picture on name tags: uploaded to IPFS through Pinata (the
 * Pinata key stays on the server), or none, for the picture of the avatar
 * it speaks through.
 */
export function BotPicture({
    picture,
    onSave,
}: {
    picture: string;
    onSave: (picture: string) => void;
}) {
    const ids = useId();
    const input = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState("");

    const upload = async (file: File | undefined) => {
        if (!file) return;
        if (!file.type.startsWith("image/")) {
            setProblem(tx("Choose an image file."));
            return;
        }
        setBusy(true);
        setProblem("");
        try {
            const { IpfsHash } = await uploadFile(file);
            onSave(PICTURE_GATEWAY + IpfsHash);
        } catch (error: any) {
            setProblem(
                error?.message?.includes("too large")
                    ? error.message
                    : tx("Couldn't upload the picture. Try again.")
            );
        } finally {
            setBusy(false);
            if (input.current) input.current.value = "";
        }
    };

    return (
        <Column>
            <Label className="component-label" id={`${ids}picture`}>
                {tx("Picture")}
            </Label>
            <Row>
                <Preview aria-labelledby={`${ids}picture`}>
                    {picture ? <img src={picture} alt="" /> : null}
                </Preview>
                <Buttons>
                    <NButton
                        size="small"
                        outline
                        overrideTheme="dark"
                        disabled={busy}
                        onClick={() => input.current?.click()}
                    >
                        {busy
                            ? tx("Uploading…")
                            : picture
                            ? tx("Change")
                            : tx("Upload")}
                    </NButton>
                    {picture && !busy ? (
                        <NButton
                            size="small"
                            outline
                            overrideTheme="dark"
                            onClick={() => onSave("")}
                        >
                            {tx("Remove")}
                        </NButton>
                    ) : null}
                </Buttons>
                <input
                    ref={input}
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(e) => upload(e.target.files?.[0])}
                />
            </Row>
            <Hint role="status">
                {problem ||
                    tx(
                        "Shown beside its name over the avatar. Without one, the avatar's own picture is used."
                    )}
            </Hint>
        </Column>
    );
}

const Column = styled.div`
    display: flex;
    flex-direction: column;
    gap: 6px;
`;

const Row = styled.div`
    display: flex;
    align-items: center;
    gap: 12px;
`;

const Buttons = styled.div`
    display: flex;
    gap: 8px;
`;

const Preview = styled.div`
    width: 48px;
    height: 48px;
    border-radius: 50%;
    overflow: hidden;
    flex: none;
    background: var(--studio-inset, ${studio.color.inset});
    border: 1px solid var(--studio-line, ${studio.color.line});

    img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
    }
`;

const Hint = styled.p`
    margin: 0;
    font: ${studio.font.label} var(--studio-font, ${studio.font.sans});
    color: var(--studio-muted, ${studio.color.muted});
`;
