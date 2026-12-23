/**
 * A space's world script, where the world is: runs it once the native world
 * is showing and draws what it shows on screen (HUD lines, toasts, a
 * banner). In the space's own page it also runs the AI sidebar's requests
 * (./controller). In a framed world the sidebar and the account are the
 * page's (./PageWorldScripts), and this layer does what the page asks
 * (./runtimeRelay). Renders nothing and runs nothing unless
 * NEXT_PUBLIC_WORLD_SCRIPTS is on.
 */
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import styled from "styled-components";
import { worldDocument } from "@features/worlds/worldDocument";
import { baseTokens, gameTokens, lobbyTokens } from "@styles/tokens";
import type { HudCorner, WorldScriptRecord } from "./protocol";
import { createController } from "./controller";
import { createLocalRuntime, type WorldScriptRuntime } from "./runtime";
import { followSavedScript, type FollowStop } from "./liveScript";
import { shouldAskAccess } from "./access";
import { serveRuntime } from "./runtimeRelay";
import type { WorldStyle } from "./style";
import {
    getWorldScripts,
    offersAiSidebar,
    pageEvents,
    rememberSaved,
    resetWorldScripts,
    savedScript,
    setWorldScripts,
    setWorldScriptsController,
    useWorldScripts,
    useWorldScriptScreen,
    WORLD_SCRIPTS_ENABLED,
} from "./store";
import { useScriptAccess } from "./useScriptAccess";
import { followSafeArea } from "./safeArea";
import { hudPieces } from "./hudText";
import { gameGlass, gameKey } from "@styles/brand/game";

const AiSidebar = dynamic(() => import("./AiSidebar"), { ssr: false });

type LayerExperience = {
    id: string;
    worldScripts?: WorldScriptRecord[];
    worldStyle?: WorldStyle;
    info?: { headline?: string };
    exhibitId?: string;
    /** Who may change its scripts: nobody else is asked about (./access). */
    owner?: string;
    editors?: string[];
};

export default function WorldScriptLayer({
    experience,
    drawn = true,
}: {
    experience: LayerExperience | null;
    /**
     * The world has drawn its first frame. Until then the saved script is
     * not followed (nothing asked, no feed opened). Where nobody says, it
     * is followed at once.
     */
    drawn?: boolean;
}) {
    if (!WORLD_SCRIPTS_ENABLED || !experience?.id) return null;
    return <Layer key={experience.id} experience={experience} drawn={drawn} />;
}

/**
 * Whether this visitor may change the space's script, as far as the world
 * can tell: the server's answer in the space's own page (./useScriptAccess).
 * A framed world has no session, so there it is the owner or an editor by
 * the account the page names; the page's feed carries the session.
 */
function useMayEdit(experience: LayerExperience, canEdit: boolean) {
    const [framedEditor, setFramedEditor] = useState(false);
    useEffect(() => {
        const page = worldDocument();
        if (!page) return;
        let cancelled = false;
        void page
            .visitor()
            .then((visitor) => {
                const id = visitor?.guest ? "" : visitor?.account?.id;
                if (
                    !cancelled &&
                    shouldAskAccess(experience, id, window.location.search)
                )
                    setFramedEditor(true);
            })
            .catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, [experience.id]);
    return canEdit || framedEditor;
}

function Layer({
    experience,
    drawn,
}: {
    experience: LayerExperience;
    drawn: boolean;
}) {
    const state = useWorldScripts();
    const shown = useWorldScriptScreen();
    // In a frame, who may change the script is the page's to ask: the
    // session is there.
    useScriptAccess(worldDocument() ? null : experience);
    const mayEdit = useMayEdit(experience, state.canEdit);
    /** Starts following the saved script; set by the effect below. */
    const startFollowing = useRef<() => FollowStop | null>(() => null);

    useEffect(() => {
        const saved = savedScript(experience);
        setWorldScripts({
            experienceId: experience.id,
            script: saved.script,
            source: saved.source,
            style: saved.style,
        });
        const page = worldDocument();
        let runtime: WorldScriptRuntime | null = null;
        // What runs here now, whoever started it (this layer, the sidebar,
        // the page around a framed world): a save is followed from it.
        const ran = { source: saved.source };
        const tracked = (made: WorldScriptRuntime): WorldScriptRuntime => ({
            ...made,
            async run(source, mode, style) {
                const result = await made.run(source, mode, style);
                if (result.ok) ran.source = source;
                return result;
            },
            stop() {
                made.stop();
                ran.source = "";
            },
        });
        // While the space is open it follows its saved script: a push from
        // a terminal, or another editor's change, lands without a reload
        // (./liveScript.ts). By asking now and then; the live feed, which
        // loads Firebase and refuses everyone else, is opened for an
        // editor alone (below).
        let following: FollowStop | null = null;
        const unfollow = () => following?.();
        startFollowing.current = () =>
            (following ||= followSavedScript(
                experience.id,
                {
                    source: saved.source,
                    style: saved.style,
                    savedAt: Number(saved.script?.updatedAt) || 0,
                },
                runtime,
                (landed) => {
                    const script = landed.source
                        ? {
                              id: "script",
                              name: "World script",
                              enabled: true,
                              ...(getWorldScripts().script || {}),
                              source: landed.source,
                              updatedAt: landed.savedAt,
                          }
                        : null;
                    rememberSaved(
                        experience.id,
                        script ? [script] : [],
                        landed.style
                    );
                    setWorldScripts({
                        script,
                        source: landed.source,
                        ...(landed.style ? { style: landed.style } : {}),
                    });
                },
                undefined,
                () => ran.source,
                { live: false }
            ));
        if (page) {
            // The page drives this world's runtime and hears what it says.
            const served = serveRuntime(
                experience.id,
                page,
                () => runtime,
                (open) => setWorldScripts({ panelOpen: open })
            );
            // The world's frame has no account in it, so a script runs
            // here, beside the scene (./inWorld.ts).
            runtime = tracked(
                createLocalRuntime(
                    saved,
                    {
                        ...served.events,
                        onStatus(status) {
                            setWorldScripts({ status });
                            served.events.onStatus(status);
                        },
                    },
                    { inWorld: true }
                )
            );
            return () => {
                startFollowing.current = () => null;
                unfollow();
                served.dispose();
                runtime?.dispose();
                resetWorldScripts();
            };
        }
        runtime = tracked(createLocalRuntime(saved, pageEvents()));
        const controller = createController(experience, runtime);
        setWorldScriptsController(controller);
        // For trying scripts from the console while developing.
        if (process.env.NODE_ENV === "development")
            (window as any).oncyberWorldScripts = controller;
        return () => {
            startFollowing.current = () => null;
            unfollow();
            controller.dispose();
            setWorldScriptsController(null);
            runtime?.dispose();
            resetWorldScripts();
        };
    }, [experience.id]);

    // Once the world shows; and its live feed once this is an editor.
    useEffect(() => {
        if (!drawn) return;
        const following = startFollowing.current();
        if (mayEdit) following?.listen();
    }, [drawn, mayEdit]);

    const corners: HudCorner[] = ["top", "top-left", "top-right", "bottom"];
    const hud = Object.entries(shown.hud);
    const showing = !!(hud.length || shown.toasts.length || shown.banner);
    // The HUD stays clear of the site's interface as it comes and goes,
    // from the first time a script shows something: measuring it watches
    // the whole page, which no visitor without a script should pay for.
    const [placed, setPlaced] = useState(false);
    useEffect(() => {
        if (showing) setPlaced(true);
    }, [showing]);
    useEffect(
        () => (placed ? followSafeArea(worldDocument()) : undefined),
        [placed]
    );

    const sidebar =
        state.panelOpen && offersAiSidebar(state) && !worldDocument() ? (
            <AiSidebar />
        ) : null;
    if (!hud.length && !shown.toasts.length && !shown.banner) return sidebar;
    return (
        <>
            {sidebar}
            <Overlay aria-live="polite">
                {corners.map((corner) => {
                    const lines = hud.filter(
                        ([, line]) => line.corner === corner
                    );
                    if (!lines.length) return null;
                    return (
                        <Corner key={corner} data-corner={corner}>
                            {lines.map(([key, line]) => (
                                <HudLine key={key}>
                                    <HudText text={line.text} />
                                </HudLine>
                            ))}
                        </Corner>
                    );
                })}
                {shown.banner && (
                    <Banner key={shown.banner.text}>
                        <HudText text={shown.banner.text} />
                    </Banner>
                )}
                {shown.toasts.length > 0 && (
                    <Toasts>
                        {shown.toasts.map((toast) => (
                            <Toast key={toast.id}>
                                <HudText text={toast.text} />
                            </Toast>
                        ))}
                    </Toasts>
                )}
            </Overlay>
        </>
    );
}

/*
 * The game interface: small soft-glass pills in play, white key glyphs,
 * one bold banner for big moments, in the brand's own type (gameTokens.font).
 */

const Overlay = styled.div`
    position: fixed;
    inset: 0;
    pointer-events: none;
    z-index: 900;
    font-family: ${gameTokens.font.sans};
    color: ${gameTokens.color.ink};
    -webkit-font-smoothing: antialiased;
    transition: opacity 160ms ease;
    /* Oncyber's own panels (animations, avatars, people, ...) are glass and
       sit in a lower layer: the game steps out while one is open. */
    html[data-space-panel] & {
        opacity: 0;
        visibility: hidden;
        transition: opacity 120ms ease, visibility 0s 120ms;
    }
    /* The dock's labels appear just where the bottom line sits. */
    html:has(.experience-dock-item:hover) & [data-corner="bottom"],
    html:has(.experience-dock-item :focus-visible) & [data-corner="bottom"] {
        opacity: 0;
    }
    @media (prefers-reduced-motion: reduce) {
        & * {
            animation: none !important;
        }
    }
`;

/** A line's words, with each [Key] drawn as a key glyph. */
function HudText({ text }: { text: string }) {
    return (
        <>
            {hudPieces(text).map((piece, i) =>
                piece.kind === "key" ? (
                    <Key key={i} data-wide={piece.key.length > 1 || undefined}>
                        {piece.key}
                    </Key>
                ) : (
                    <span key={i}>{piece.text}</span>
                )
            )}
        </>
    );
}

/*
 * Each corner sits just inside the space the site's interface leaves
 * (./safeArea): under the header while it shows, near the top while the
 * visitor looks around. Without word from the page, where the header and
 * the dock usually are.
 */
const Corner = styled.div`
    --hud-top: calc(var(--oncyber-safe-top, 64px) + 12px);
    --hud-bottom: calc(var(--oncyber-safe-bottom, 92px) + 12px);
    position: absolute;
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-width: min(420px, calc(100vw - 32px));
    transition: top 180ms ease, bottom 180ms ease, opacity 120ms ease;
    @media (prefers-reduced-motion: reduce) {
        transition: none;
    }
    &[data-corner="top"] {
        top: var(--hud-top);
        left: 50%;
        transform: translateX(-50%);
        align-items: center;
        text-align: center;
    }
    /* The movement hint sits where the top line does until it is dismissed. */
    body:has(.interaction-helper) &[data-corner="top"] {
        top: calc(var(--hud-top) + 52px);
    }
    &[data-corner="top-left"] {
        top: var(--hud-top);
        left: calc(var(--oncyber-safe-left, 0px) + ${gameTokens.edge}px);
    }
    &[data-corner="top-right"] {
        top: var(--hud-top);
        right: calc(var(--oncyber-safe-right, 0px) + ${gameTokens.edge}px);
        align-items: flex-end;
        text-align: right;
    }
    &[data-corner="bottom"] {
        bottom: var(--hud-bottom);
        left: 50%;
        transform: translateX(-50%);
        align-items: center;
        text-align: center;
    }
`;

const HudLine = styled.div`
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0 2px;
    padding: 7px 12px;
    border-radius: ${gameTokens.radius.line}px;
    ${gameGlass}
    font-size: ${gameTokens.font.size.line}px;
    font-weight: ${gameTokens.font.weight.line};
    line-height: 20px;
    font-variant-numeric: tabular-nums;
    text-shadow: ${gameTokens.glass.textShadow};
    white-space: pre-wrap;
    animation: hud-in ${gameTokens.motion.lineIn} both;
    @keyframes hud-in {
        from {
            opacity: 0;
            transform: translateY(4px) scale(0.97);
        }
    }
`;

/* A key, as the visitor sees it on a pad or keyboard: a white disc. */
const Key = styled.span`
    ${gameKey}
    margin: 0 3px;
    vertical-align: middle;
    &:first-child {
        margin-left: -3px;
    }
`;

const Banner = styled.div`
    position: absolute;
    top: 36%;
    left: 50%;
    transform: translate(-50%, -50%);
    max-width: calc(100vw - 32px);
    display: flex;
    align-items: center;
    gap: 0.15em;
    font-size: ${gameTokens.banner.size};
    font-weight: ${gameTokens.font.weight.banner};
    letter-spacing: -0.015em;
    line-height: 1.05;
    text-align: center;
    white-space: nowrap;
    text-shadow: ${gameTokens.banner.textShadow};
    animation: banner-in ${gameTokens.motion.bannerIn} both;
    ${Key} {
        min-width: 0.9em;
        height: 0.9em;
        border-radius: 0.45em;
        font-size: 0.55em;
        margin: 0 0.15em;
    }
    @keyframes banner-in {
        from {
            opacity: 0;
            transform: translate(-50%, -40%) scale(0.92);
        }
    }
`;

const Toasts = styled.div`
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, 48px);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
`;

const Toast = styled(HudLine)``;
