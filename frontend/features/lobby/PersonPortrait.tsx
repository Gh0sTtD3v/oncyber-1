import React from "react";
import styled from "styled-components";
import { baseTokens as base, lobbyTokens as lobby } from "@styles/tokens";
import { LOBBY_GUEST_PORTRAIT, lobbyPortraitUrl } from "./lobbyIdentity";

function portrait(avatar?: string) {
    const src = lobbyPortraitUrl(avatar);
    if (src === LOBBY_GUEST_PORTRAIT) return src;
    if (
        src.length > 2048 ||
        /[\\\t\r\n]/.test(src) ||
        !/^(https?:\/\/|\/(?!\/))/i.test(src)
    )
        return LOBBY_GUEST_PORTRAIT;
    try {
        const url = new URL(src, "https://oncyber.io");
        if (
            url.username ||
            url.password ||
            url.pathname === "/favicon.ico" ||
            /\.(vrm|glb|gltf)$/i.test(url.pathname)
        )
            return LOBBY_GUEST_PORTRAIT;
        return src;
    } catch {
        return LOBBY_GUEST_PORTRAIT;
    }
}

/** Keep a face-sized slot while loading. As in chat, fall back once to
 * Summer, then leave the initial visible even if the local image fails. */
export default React.memo(function PersonPortrait({
    name,
    avatar,
    size,
}: {
    name: string;
    avatar?: string;
    size: number;
}) {
    const src = portrait(avatar);
    const [initial = "?"] = name.trim();
    return (
        <Face aria-hidden="true" style={{ width: size, height: size }}>
            {initial.toUpperCase()}
            <img
                key={src}
                src={src}
                alt=""
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                onLoad={({ currentTarget: image }) => {
                    image.style.opacity = "1";
                }}
                onError={({ currentTarget: image }) => {
                    if (image.getAttribute("src") !== LOBBY_GUEST_PORTRAIT)
                        image.src = LOBBY_GUEST_PORTRAIT;
                    else image.style.display = "none";
                }}
            />
        </Face>
    );
});

const Face = styled.span`
    flex: none;
    position: relative;
    display: grid;
    place-items: center;
    overflow: hidden;
    border-radius: 50%;
    background: ${base.color.line.faint};
    color: ${base.color.ink};
    font: 500 11px/1 var(--oc-font, sans-serif);
    img {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: cover;
        background: ${lobby.glass.fallback};
        opacity: 0;
    }
`;
