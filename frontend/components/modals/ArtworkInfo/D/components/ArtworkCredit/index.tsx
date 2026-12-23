import styled from "styled-components";
import { blueAction, compactActionSizing } from "@styles/brand";
import { tx } from "@components/context/I18nContext";
import {
    GalleryCredit,
    creditSocialUrl,
    creditWebsiteUrl,
} from "@components/_3DExhibit-v2/three/factory/border/galleryFrame";

/**
 * What a curator wrote in Studio's Artwork details, set out like the NFT
 * view: the artist takes the "Made by" card (see Ownership/Creator), the
 * facts sit in the centre and the website button on the right.
 */
export function ArtworkCreditFacts({ credit }: { credit: GalleryCredit }) {
    const x = creditSocialUrl("x", credit.x);
    const instagram = creditSocialUrl("instagram", credit.instagram);
    const facts = [
        [tx("Year"), credit.year],
        [tx("Technique"), credit.medium],
        [tx("Location"), credit.location],
    ].filter(([, value]) => !!value);
    if (!facts.length && !x && !instagram) return null;
    return (
        <Container className="artwork-credit" data-artwork-credit>
            {facts.length ? (
                <dl>
                    {facts.map(([label, value]) => (
                        <div key={label}>
                            <dt>{label}</dt>
                            <dd>{value}</dd>
                        </div>
                    ))}
                </dl>
            ) : null}
            {x || instagram ? (
                <Links>
                    {x ? (
                        <a href={x} target="_blank" rel="noopener noreferrer">
                            X @{credit.x}
                        </a>
                    ) : null}
                    {instagram ? (
                        <a
                            href={instagram}
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            Instagram @{credit.instagram}
                        </a>
                    ) : null}
                </Links>
            ) : null}
        </Container>
    );
}

/** The credit's website as the panel's one call to action. */
export function ArtworkCreditAction({ credit }: { credit: GalleryCredit }) {
    const website = creditWebsiteUrl(credit);
    if (!website) return null;
    return (
        <Actions className="artwork-credit-action">
            <a
                className="primary"
                href={website}
                target="_blank"
                rel="noopener noreferrer"
            >
                {tx("Open Website")}
            </a>
        </Actions>
    );
}

const Container = styled.div`
    display: flex;
    flex-direction: column;
    gap: 16px;
    color: var(--oc-ink);

    align-items: center;
    text-align: center;

    dl {
        margin: 0;
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        gap: 10px 32px;
    }
    dt {
        font-size: 12px;
        line-height: 16px;
        color: var(--oc-muted);
    }
    dd {
        margin: 2px 0 0;
        font-size: 14px;
        line-height: 20px;
        overflow-wrap: anywhere;
    }
`;

const Links = styled.div`
    display: flex;
    justify-content: center;
    flex-wrap: wrap;
    gap: 6px 16px;
    font-size: 13px;
    line-height: 18px;

    a {
        color: var(--oc-secondary);
        text-decoration: none;
    }
    a:hover {
        color: var(--oc-ink);
        text-decoration: underline;
    }
    a:focus-visible {
        outline: 2px solid var(--oc-ink);
        outline-offset: 2px;
    }
`;

const Actions = styled.div`
    display: flex;
    justify-content: flex-end;

    a {
        ${compactActionSizing}
        height: 40px;
        padding: 10px 18px;
        text-decoration: none;
    }
    a:focus-visible {
        outline: 2px solid var(--oc-ink);
        outline-offset: 2px;
    }
    .primary {
        ${blueAction}
    }
`;
