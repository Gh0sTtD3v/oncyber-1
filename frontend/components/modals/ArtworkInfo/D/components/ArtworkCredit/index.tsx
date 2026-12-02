import styled from "styled-components";
import { blueAction, compactActionSizing } from "@styles/brand";
import { tx } from "@components/context/I18nContext";
import {
    GalleryCredit,
    creditSocialUrl,
    creditWebsiteUrl,
} from "@components/_3DExhibit-v2/three/factory/border/galleryFrame";

/**
 * What a curator wrote about an artwork in Studio's Artwork details: the
 * artist, year and technique, and an "Open Website" button for its link.
 */
export function ArtworkCredit({ credit }: { credit: GalleryCredit }) {
    const website = creditWebsiteUrl(credit);
    const x = creditSocialUrl("x", credit.x);
    const instagram = creditSocialUrl("instagram", credit.instagram);
    const facts = [
        [
            tx("Artist"),
            [credit.artist, credit.location].filter(Boolean).join(", "),
        ],
        [tx("Year"), credit.year],
        [tx("Technique"), credit.medium],
    ].filter(([, value]) => !!value);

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
            {website || x || instagram ? (
                <Actions>
                    {website ? (
                        <a
                            className="primary"
                            href={website}
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            {tx("Open Website")}
                        </a>
                    ) : null}
                    {x ? (
                        <a
                            className="secondary"
                            href={x}
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            @{credit.x}
                        </a>
                    ) : null}
                    {instagram ? (
                        <a
                            className="secondary"
                            href={instagram}
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            @{credit.instagram}
                        </a>
                    ) : null}
                </Actions>
            ) : null}
        </Container>
    );
}

const Container = styled.div`
    display: flex;
    flex-direction: column;
    gap: 16px;
    color: var(--oc-ink, #f3f3f1);

    dl {
        margin: 0;
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
        gap: 10px 20px;
    }
    dt {
        font-size: 12px;
        line-height: 16px;
        color: #93938e;
    }
    dd {
        margin: 2px 0 0;
        font-size: 14px;
        line-height: 20px;
        overflow-wrap: anywhere;
    }
`;

const Actions = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 10px;

    a {
        ${compactActionSizing}
        height: 40px;
        padding: 10px 18px;
        text-decoration: none;
    }
    a:focus-visible {
        outline: 2px solid #ffffff;
        outline-offset: 2px;
    }
    .primary {
        ${blueAction}
    }
    .secondary {
        color: #f3f3f1;
        background: #14161bcc;
        box-shadow: inset 0 0 0 1px #ffffff2e;
        transition: background 180ms ease;
        &:hover {
            color: #f3f3f1;
            background: #22252de6;
        }
    }
`;
