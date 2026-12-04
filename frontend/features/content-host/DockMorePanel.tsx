import React from "react";
import styled from "styled-components";
import { lobbyTokens } from "@styles/tokens";
import {
    mobileDockPanelLayout,
    mobileDockPanelMotion,
    lobbyPanelIconButton,
} from "@features/lobby/lobbyPanelStyles";
import { nativeUtilitySurface } from "./NativeVisitorPanel";
import { ExperienceIcon, ExperiencePanel } from "./ExperienceShell";

/** One row of the dock's More menu. */
export function DockMoreAction({
    icon,
    label,
    onClick,
    disabled = false,
}: {
    icon: string | React.ReactNode;
    label: string;
    onClick(): void;
    disabled?: boolean;
}) {
    return (
        <button
            type="button"
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
        >
            {typeof icon === "string" ? (
                <ExperienceIcon name={icon} size={20} />
            ) : (
                icon
            )}
            <span>{label}</span>
        </button>
    );
}

/**
 * The dock's More menu: what doesn't fit on the dock, in rows. Over the
 * dock on phones, placed by the host elsewhere.
 */
export const DockMorePanel = styled(ExperiencePanel)`
    ${nativeUtilitySurface}
    position: absolute;
    width: 296px;
    padding: 12px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    .more-panel-body {
        min-height: 0;
        overflow-y: auto;
        overscroll-behavior: contain;
        scrollbar-width: thin;
    }
    .experience-panel-heading > button {
        ${lobbyPanelIconButton}
    }
    @media (max-width: 680px) {
        ${mobileDockPanelLayout}
        ${mobileDockPanelMotion}
        .experience-panel-heading {
            min-height: 44px;
        }
        .experience-panel-heading > button {
            width: 40px;
            height: 40px;
        }
        .more-actions > button {
            min-height: 44px;
        }
    }
    .experience-panel-heading {
        flex-shrink: 0;
        margin: 0 0 6px;
        padding-left: 10px;
    }
    .experience-panel-heading h2 {
        font-size: 14px;
        color: #a8a9ae;
    }
    .more-actions {
        display: grid;
        gap: 2px;
    }
    .more-actions > h3 {
        margin: 6px 0 4px;
        padding-left: 10px;
        font-size: 11px;
        font-weight: 500;
        color: ${lobbyTokens.color.meta};
    }
    .more-actions + .more-actions {
        margin-top: 6px;
        padding-top: 6px;
        border-top: 1px solid #ffffff0e;
    }
    .more-actions > button {
        display: flex;
        align-items: center;
        gap: 12px;
        width: 100%;
        min-height: 42px;
        padding: 10px;
        border: 0;
        border-radius: 12px;
        background: transparent;
        color: #e8e9ec;
        font: inherit;
        font-size: 13px;
        text-align: left;
        cursor: pointer;
        transition: background 140ms ease;
        &:hover:not(:disabled),
        &:focus-visible {
            background: #ffffff0b;
        }
        &:focus-visible {
            outline: 1px solid #ffffff38;
            outline-offset: -1px;
        }
        &:disabled {
            opacity: 0.4;
            cursor: default;
        }
    }
    .more-actions img.experience-icon {
        opacity: 0.8;
    }
    @media (prefers-reduced-motion: reduce) {
        .more-actions > button {
            transition: none;
        }
    }
`;
