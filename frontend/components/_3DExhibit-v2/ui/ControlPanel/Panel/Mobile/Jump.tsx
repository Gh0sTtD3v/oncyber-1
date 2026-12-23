import React from "react";
import styled from "styled-components";
import { useWorld } from "@components/_3DExhibit-v2/hooks/useWorld";
import { experienceDockControl } from "@features/content-host/experienceChrome";
import IconImg from "@ui/components/IconImg";
import { lobbyTokens as lobby } from "@styles/tokens";

/** Hold to jump, in the dock's own material just above it. */
export default function Jump({ className = "" }) {
    const world = useWorld();

    const release = () => {
        world.current.setJump(false);
    };

    const press = () => {
        world.current.setJump(true);
    };

    return (
        <Button
            type="button"
            aria-label="Jump"
            className={className}
            onPointerUp={release}
            onPointerDown={press}
            onPointerLeave={release}
            onPointerCancel={release}
        >
            <IconImg
                name="arrow-up"
                mode="light"
                size={lobby.control.jumpIcon}
            />
        </Button>
    );
}

const Button = styled.button`
    ${experienceDockControl}
    && {
        width: ${lobby.control.jumpSize}px;
        height: ${lobby.control.jumpSize}px;
    }
    padding: 0;
    touch-action: none;
    -webkit-tap-highlight-color: transparent;
`;
