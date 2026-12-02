import { useState } from "react";
import styled from "styled-components";
import { Field } from "@features/studio/styles/Field";
import { Label } from "@features/studio/styles/Label";
import { TextInput } from "@features/studio/styles/Input";
import { studioTokens as studio } from "@styles/tokens";
import { tx } from "@components/context/I18nContext";
import { useSelectedArtwork } from "@features/studio/EditWorldMenu/hooks/worldHooks";
import { useEditWorld } from "@features/studio/EditWorldMenu/context/WorldEditContext";
import {
    GALLERY_CREDIT_MAX,
    GalleryCredit,
    artworkCredit,
    creditWebsiteUrl,
    normalizeCredit,
} from "@components/_3DExhibit-v2/three/factory/border/galleryFrame";

export const CREDIT_INPUTS: {
    key: keyof GalleryCredit;
    label: string;
    placeholder: string;
}[] = [
    {
        key: "website",
        label: "Website link",
        placeholder: "eg. jarlanperez.com/onward",
    },
    { key: "artist", label: "Artist name", placeholder: "eg. Jarlan Perez" },
    { key: "location", label: "Location", placeholder: "eg. New York" },
    { key: "title", label: "Artwork title", placeholder: "eg. Onward" },
    { key: "year", label: "Year", placeholder: "eg. 2024" },
    { key: "medium", label: "Technique", placeholder: "eg. Oil on canvas" },
    {
        key: "description",
        label: "Description",
        placeholder: "eg. Painted over one winter in the studio",
    },
    { key: "x", label: "X handle", placeholder: "eg. @jarlanperez" },
    {
        key: "instagram",
        label: "Instagram handle",
        placeholder: "eg. @jarlanperez",
    },
];

/**
 * Artwork details: the artist's credit, a technique, a description and a
 * website link. Visitors see them when they press E on the artwork (the
 * link becomes its "Open Website" button) and on its wall label.
 */
export function ArtworkDetails() {
    const mesh = useSelectedArtwork();
    const { handleUpdateArtworkData } = useEditWorld();
    const data = mesh?.userData as any;
    if (!mesh) return null;
    return (
        <CreditFields
            key={data?.id}
            credit={artworkCredit(data)}
            // Uploads have their own Title section.
            hide={data?.source?.api === "oncyber" ? ["title"] : []}
            onPreview={(credit) => mesh.setCredit?.(credit)}
            onSave={(credit) => {
                mesh.setCredit?.(credit);
                handleUpdateArtworkData({
                    targetMesh: mesh,
                    data: { credit } as any,
                    analytics: { edited: ["credit"] },
                });
            }}
        />
    );
}

/**
 * The credit form. Typing previews on the label; a field is saved when it
 * loses focus or on Enter.
 */
export function CreditFields({
    credit,
    disabled = false,
    hide = [],
    onPreview,
    onSave,
}: {
    credit: GalleryCredit | null;
    disabled?: boolean;
    hide?: (keyof GalleryCredit)[];
    onPreview: (credit: GalleryCredit | null) => void;
    onSave: (credit: GalleryCredit | null) => void;
}) {
    const [saved, setSaved] = useState(credit);
    const [values, setValues] = useState<GalleryCredit>(() => ({
        ...(credit || {}),
        x: credit?.x ? "@" + credit.x : "",
        instagram: credit?.instagram ? "@" + credit.instagram : "",
    }));

    const save = () => {
        const next = normalizeCredit(values);
        if (JSON.stringify(next) !== JSON.stringify(saved ?? null)) {
            setSaved(next);
            onSave(next);
        }
    };

    const website = values.website?.trim();
    const badLink =
        !!website && !creditWebsiteUrl(normalizeCredit({ website }));

    return (
        <Grid>
            {CREDIT_INPUTS.filter(({ key }) => !hide.includes(key)).map(
                ({ key, label, placeholder }) => (
                    <Field key={key} style={{ gap: 4 }}>
                        <Label className="component-label" id={`credit-${key}`}>
                            {tx(label)}
                        </Label>
                        <TextInput
                            aria-labelledby={`credit-${key}`}
                            aria-invalid={key === "website" && badLink}
                            value={values[key] || ""}
                            maxLength={
                                GALLERY_CREDIT_MAX[key] +
                                (key === "x" || key === "instagram" ? 1 : 0)
                            }
                            placeholder={placeholder}
                            disabled={disabled}
                            autoComplete="off"
                            inputMode={key === "website" ? "url" : undefined}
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
                                if (!event.repeat && event.key === "Enter")
                                    save();
                            }}
                        />
                        {key === "website" && badLink ? (
                            <Hint>
                                {tx("Enter a web address, like site.com")}
                            </Hint>
                        ) : null}
                    </Field>
                )
            )}
        </Grid>
    );
}

const Grid = styled.div`
    display: flex;
    flex-direction: column;
    gap: 8px;
`;

const Hint = styled.div`
    font: ${studio.font.label} var(--studio-font, ${studio.font.sans});
    color: var(--studio-muted, ${studio.color.muted});
`;
