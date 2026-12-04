import { useEffect, useId, useRef, useState } from "react";
import { Toggle } from "@features/studio/components/Toggle";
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

/** The fields a wall label prints (the rest only show when pressing E). */
export const LABEL_CREDIT_KEYS: (keyof GalleryCredit)[] = [
    "artist",
    "location",
    "title",
    "year",
    "medium",
    "x",
    "instagram",
];

const ALL_KEYS = CREDIT_INPUTS.map(({ key }) => key);

function isUpload(data: any) {
    return data?.source?.api === "oncyber";
}

/**
 * Saves an artwork's credit, shown at once on its label. `detailsHidden`
 * (Artwork details switched off) is saved with it when given: the label
 * can still print its fields while visitors can't open the details.
 */
function useSaveCredit(mesh: any) {
    const { handleUpdateArtworkData } = useEditWorld();
    return (credit: GalleryCredit | null, detailsHidden?: boolean) => {
        mesh.setCredit?.(credit);
        const data: any = { credit };
        if (detailsHidden !== undefined) {
            data.detailsHidden = detailsHidden;
            if (mesh.artworkData)
                mesh.artworkData.detailsHidden = detailsHidden;
            if (mesh.userData)
                mesh.userData = { ...mesh.userData, detailsHidden };
        }
        handleUpdateArtworkData({
            targetMesh: mesh,
            data,
            analytics: { edited: ["credit"] },
        });
    };
}

/**
 * Artwork details: the artist's credit, a technique, a description and a
 * website link. Visitors see them when they press E on the artwork (the
 * link becomes its "Open Website" button) and on its wall label.
 */
export function ArtworkDetails() {
    const mesh = useSelectedArtwork();
    const data = mesh?.userData as any;
    if (!mesh) return null;
    return <ArtworkDetailsSwitch key={data?.id} mesh={mesh} />;
}

/**
 * On while the artwork has details. Turning it off removes them from the
 * artwork (but keeps what its wall label prints while the label is on);
 * the fields are kept here, so turning it back on restores them.
 */
function ArtworkDetailsSwitch({ mesh }: { mesh: any }) {
    const save = useSaveCredit(mesh);
    const data = mesh.userData as any;
    const credit = artworkCredit(data);
    const [enabled, setEnabled] = useState(
        !!credit && data?.detailsHidden !== true
    );
    const kept = useRef<GalleryCredit | null>(credit);

    return (
        <Grid>
            <Row>
                <Label className="component-label">
                    {tx("Show artwork details")}
                </Label>
                <Toggle
                    label={tx("Show artwork details")}
                    value={enabled}
                    onChange={(on) => {
                        setEnabled(on);
                        const current = artworkCredit(mesh.userData);
                        if (on) {
                            save(
                                kept.current
                                    ? normalizeCredit({
                                          ...kept.current,
                                          ...(current || {}),
                                      })
                                    : current,
                                false
                            );
                            return;
                        }
                        kept.current = current;
                        if (!current) return;
                        const labelled = mesh.userData?.frame?.label === true;
                        save(
                            labelled
                                ? normalizeCredit(
                                      pick(current, LABEL_CREDIT_KEYS)
                                  )
                                : null,
                            true
                        );
                    }}
                />
            </Row>
            {enabled ? (
                <CreditFields
                    credit={credit}
                    // Uploads have their own Title section.
                    hide={isUpload(data) ? ["title"] : []}
                    current={() => artworkCredit(mesh.userData)}
                    onPreview={(next) => mesh.previewCredit?.(next)}
                    onSave={(next) => {
                        kept.current = next;
                        save(next);
                    }}
                />
            ) : null}
        </Grid>
    );
}

/**
 * What the wall label says: shown under the Wall label switch. The same
 * credit as Artwork details, so either place edits it.
 */
export function LabelCreditFields() {
    const mesh = useSelectedArtwork();
    const save = useSaveCredit(mesh);
    if (!mesh) return null;
    const data = mesh.userData as any;
    return (
        <CreditFields
            key={data?.id}
            credit={artworkCredit(data)}
            hide={ALL_KEYS.filter(
                (key) =>
                    !LABEL_CREDIT_KEYS.includes(key) ||
                    (key === "title" && isUpload(data))
            )}
            current={() => artworkCredit(mesh.userData)}
            onPreview={(next) => mesh.previewCredit?.(next)}
            onSave={save}
        />
    );
}

function pick(credit: GalleryCredit, keys: (keyof GalleryCredit)[]) {
    const out: GalleryCredit = {};
    for (const key of keys) if (credit[key]) (out as any)[key] = credit[key];
    return out;
}

function formValues(credit: GalleryCredit | null): GalleryCredit {
    return {
        ...(credit || {}),
        x: credit?.x ? "@" + credit.x : "",
        instagram: credit?.instagram ? "@" + credit.instagram : "",
    };
}

/**
 * The credit form. Typing previews on the label; a field is saved when it
 * loses focus or on Enter. Only the shown fields are written: the others
 * keep what the artwork has (`current`), so two forms can share a credit.
 */
export function CreditFields({
    credit,
    disabled = false,
    hide = [],
    current,
    onPreview,
    onSave,
}: {
    credit: GalleryCredit | null;
    disabled?: boolean;
    hide?: (keyof GalleryCredit)[];
    /** The artwork's credit as it is now; defaults to `credit`. */
    current?: () => GalleryCredit | null;
    /** Shows typed values on the label; `undefined` ends the preview. */
    onPreview: (credit: GalleryCredit | null | undefined) => void;
    onSave: (credit: GalleryCredit | null) => void;
}) {
    const inputs = CREDIT_INPUTS.filter(({ key }) => !hide.includes(key));
    const shown = inputs.map(({ key }) => key);
    const [values, setValues] = useState<GalleryCredit>(() =>
        formValues(credit)
    );
    const grid = useRef<HTMLDivElement>(null);
    // Two forms can be open at once (Wall label and Artwork details).
    const idPrefix = useId();

    // Another form (or an undo) changed the credit: follow it, unless the
    // visitor is typing here.
    const creditKey = JSON.stringify(credit ?? null);
    useEffect(() => {
        if (grid.current?.contains(document.activeElement)) return;
        setValues(formValues(credit));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [creditKey]);

    const merged = (next: GalleryCredit) => {
        const out: GalleryCredit = { ...((current ?? (() => credit))() || {}) };
        for (const key of shown) (out as any)[key] = next[key];
        return normalizeCredit(out);
    };

    // The preview never writes the artwork's data, so `current` is what
    // was saved and the comparison below sees every typed change.
    // Typed since the last save.
    const dirty = useRef(false);
    const save = () => {
        dirty.current = false;
        const next = merged(values);
        const before = normalizeCredit((current ?? (() => credit))() || {});
        if (JSON.stringify(next) !== JSON.stringify(before)) onSave(next);
        else onPreview(undefined);
    };

    // Closing the panel (or picking another artwork) while a field still
    // has focus doesn't blur it: save what was typed on the way out.
    const saveRef = useRef(save);
    saveRef.current = save;
    useEffect(
        () => () => {
            if (dirty.current) saveRef.current();
        },
        []
    );

    const website = values.website?.trim();
    const badLink =
        !!website && !creditWebsiteUrl(normalizeCredit({ website }));

    return (
        <Grid ref={grid}>
            {inputs.map(({ key, label, placeholder }) => (
                <Field key={key} style={{ gap: 4 }}>
                    <Label
                        className="component-label"
                        id={`${idPrefix}credit-${key}`}
                    >
                        {tx(label)}
                    </Label>
                    <TextInput
                        aria-labelledby={`${idPrefix}credit-${key}`}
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
                            dirty.current = true;
                            onPreview(merged(next));
                        }}
                        onBlur={save}
                        onKeyDown={(event) => {
                            if (!event.repeat && event.key === "Enter") save();
                        }}
                    />
                    {key === "website" && badLink ? (
                        <Hint>{tx("Enter a web address, like site.com")}</Hint>
                    ) : null}
                </Field>
            ))}
        </Grid>
    );
}

const Grid = styled.div`
    display: flex;
    flex-direction: column;
    gap: 8px;
`;

const Row = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 32px;
`;

const Hint = styled.div`
    font: ${studio.font.label} var(--studio-font, ${studio.font.sans});
    color: var(--studio-muted, ${studio.color.muted});
`;
