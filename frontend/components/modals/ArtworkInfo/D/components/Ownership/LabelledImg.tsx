import React from "react";
import { ArtworkThumbnail } from "../../../ArtworkThumbnail";
import styled from "styled-components";
import { baseTokens as base, lobbyTokens as lobby } from "@styles/tokens";

export interface LabelledImgProps {
    label?: string;
    img: string;
    fallbackImages?: string[];
    description: string;
    url: string;
    className?: string;
    style?: React.CSSProperties;
}

export const LabelledImg = React.forwardRef<HTMLDivElement, LabelledImgProps>(
    (
        {
            label,
            img,
            fallbackImages = [],
            description,
            url,
            className = "",
            style = {},
        },
        ref
    ) => {
        return (
            <Container
                ref={ref}
                className={`li-card ${className}`}
                style={style}
            >
                <ArtworkThumbnail
                    className="li-img"
                    sources={[img, ...fallbackImages]}
                    alt={description || label || "Profile"}
                />

                <div className="li-desc">
                    {label && <div className="li-label">{label}</div>}
                    <a
                        target="_blank"
                        className="li-link truncated"
                        href={url}
                        rel="noopener noreferrer"
                    >
                        {description}
                    </a>
                </div>
            </Container>
        );
    }
);

// The same glass as the chat input and the dock: one 40 px row.
const Container = styled.div`
    display: flex;
    flex-direction: row;
    cursor: pointer;
    align-items: center;
    height: ${lobby.control.size}px;
    padding: 4px 12px 4px 5px;
    min-width: var(--min-item-width);
    max-width: var(--max-item-width);
    box-sizing: border-box;

    color: ${lobby.color.controlInk};
    background: ${lobby.control.background};
    border: 1px solid ${lobby.control.border};
    border-radius: ${base.radius.control}px;
    -webkit-backdrop-filter: blur(${lobby.glass.blur}px);
    backdrop-filter: blur(${lobby.glass.blur}px);
    box-shadow: ${lobby.glass.shadow};
    transition: border-color ${base.motion.standard}ms ease;

    &:hover {
        border-color: ${lobby.control.hoverBorder};
    }

    & > .li-img {
        width: 28px;
        height: 28px;
        flex-shrink: 0;
        border-radius: 50%;
        object-fit: cover;
        margin-right: 8px;
    }

    & > .li-desc {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        min-width: 0;

        font-weight: ${base.font.weight.medium};
        font-size: ${base.font.size.sm}px;
        line-height: 15px;

        & > .li-label {
            color: ${lobby.color.meta};
            font-size: ${base.font.size.micro}px;
            font-weight: ${base.font.weight.regular};
            line-height: 12px;
            max-width: calc(var(--max-item-width) - 80px);
        }

        & > .li-link {
            display: inline-block;
            max-width: 100%;
            color: inherit;
        }

        & .truncated {
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
    }
`;
