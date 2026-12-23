import { dockControl } from "../../../frontend/styles/tokens/dock.ts";
import {
    TOUCH,
    stickVector,
    touchFollowTurn,
} from "../../../frontend/features/lobby/touchPad.ts";
import {
    gamepadMap,
    readGamepad,
    stickValues,
    touchLayout,
    type DeviceInput,
    type InputSink,
    type PadState,
} from "./devices.ts";

/**
 * The browser half of devices: an on-screen stick and buttons on touch
 * screens, and gamepad polling, both built from the manifest's `input`
 * bindings. `bindBrowserInput` calls this, so a game on the runtime gets
 * them without device code of its own. See docs/games/devices.md.
 *
 * The controls are plain elements a game may restyle or hide from CSS
 * (`.oncyber-controls`, `[data-oncyber-stick]`, `[data-oncyber-action="jump"]`); every rule
 * here has zero specificity.
 *
 * The controls are HUD: each is marked `data-hud` and stays inside the
 * page's safe-area insets (`--oncyber-safe-*`, safe-area.ts). While the
 * page has paused input (`sink.inputPaused`, keys.ts) nothing is sent, and
 * what is still held when input resumes counts as pressed again.
 */

// Vite embeds both icons, including in games with assetsInlineLimit: 0.
// Use the original SVGs so a released game never needs the site's /icons.
const jumpIcon = new URL(
    "../../../frontend/public/icons/arrow-up.svg?inline",
    import.meta.url
).href;
const runIcon = new URL(
    "../../../frontend/public/icons/run.svg?inline",
    import.meta.url
).href;

// Reserve room for chat and the dock. Short screens put the pad just
// above the reserved area to leave the middle free for dragging the view.
const STYLE = `
:where(.oncyber-controls){position:fixed;inset:0;z-index:2147483000;pointer-events:none;
  --oncyber-controls-bottom:max(${TOUCH.bottom}px,env(safe-area-inset-bottom),calc(var(--oncyber-safe-bottom,0px) + 8px));
  font:600 14px/1 system-ui,sans-serif;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
@media(max-height:600px){
  :where(.oncyber-controls){--oncyber-controls-bottom:max(22px,env(safe-area-inset-bottom),calc(var(--oncyber-safe-bottom,0px) + 8px))}
}
:where(.oncyber-controls *){box-sizing:border-box;touch-action:none;-webkit-tap-highlight-color:transparent}
:where(.oncyber-controls [data-oncyber-stick]){position:absolute;pointer-events:auto;width:${TOUCH.diameter}px;height:${TOUCH.diameter}px;
  left:max(${TOUCH.left}px,env(safe-area-inset-left),calc(var(--oncyber-safe-left,0px) + 8px));
  bottom:var(--oncyber-controls-bottom);display:grid;place-items:center}
:where(.oncyber-controls [data-oncyber-stick-base]){width:100%;height:100%;border-radius:50%;display:grid;place-items:center;
  border:1px solid ${TOUCH.border};background:${TOUCH.background}}
:where(.oncyber-controls [data-oncyber-stick-knob]){width:${TOUCH.thumb}px;height:${TOUCH.thumb}px;border-radius:50%;background:${TOUCH.knob};
  pointer-events:none;will-change:transform}
:where(.oncyber-controls [data-oncyber-buttons]){position:absolute;
  right:max(22px,env(safe-area-inset-right),calc(var(--oncyber-safe-right,0px) + 8px));
  bottom:var(--oncyber-controls-bottom);display:flex;flex-flow:row-reverse wrap-reverse;align-items:center;
  justify-content:flex-start;gap:10px;max-width:min(240px,calc(100vw - 154px - var(--oncyber-safe-left,0px) - var(--oncyber-safe-right,0px)))}
:where(.oncyber-controls [data-oncyber-action]){pointer-events:auto;appearance:none;margin:0;padding:3px;width:56px;height:56px;
  border-radius:50%;border:1px solid ${TOUCH.border};background:${TOUCH.background};color:#fff;font:inherit;
  font-size:13px;overflow-wrap:anywhere;overflow:hidden}
:where(.oncyber-controls [data-oncyber-action]:first-child){width:72px;height:72px;font-size:15px}
:where(.oncyber-controls [data-oncyber-action][data-oncyber-down]){background:rgba(255,255,255,.85);color:#14161e;transform:scale(.94)}
:where(.oncyber-controls [data-oncyber-movement-row]){
  gap:${dockControl.dockPhoneGap}px;
  right:max(24px,env(safe-area-inset-right),calc(var(--oncyber-safe-right,0px) + 8px));
  bottom:max(90px,calc(env(safe-area-inset-bottom) + 78px),calc(var(--oncyber-safe-bottom,0px) + 20px))}
:where(.oncyber-controls [data-oncyber-movement="jump"]){--oncyber-symbol:url("${jumpIcon}")}
:where(.oncyber-controls [data-oncyber-movement="run"]){--oncyber-symbol:url("${runIcon}")}
:where(.oncyber-controls [data-oncyber-movement]){
  width:${dockControl.jumpSize}px;height:${dockControl.jumpSize}px;padding:0;display:grid;place-content:center;
  border-radius:${dockControl.dockRadius};border:1px solid #ffffff18;background:${dockControl.background};color:#fff;
  transition:background 180ms ease,border-color 180ms ease;cursor:pointer;transform:none}
@supports (mask-image:none) or (-webkit-mask-image:none){
  :where(.oncyber-controls [data-oncyber-movement]){font-size:0}
  :where(.oncyber-controls [data-oncyber-movement])::before{
    content:"";width:${dockControl.jumpIcon}px;height:${dockControl.jumpIcon}px;pointer-events:none;background:currentColor;
    -webkit-mask:var(--oncyber-symbol) center / contain no-repeat;mask:var(--oncyber-symbol) center / contain no-repeat}
}
@media (hover:hover){
  :where(.oncyber-controls [data-oncyber-movement]:hover){background:${dockControl.hover}}
}
:where(.oncyber-controls [data-oncyber-movement][data-oncyber-down]){
  background:${dockControl.pressed};border-color:${dockControl.pressedBorder}}
:where(.oncyber-controls [data-oncyber-movement]:focus-visible){outline:2px solid currentColor;outline-offset:3px}
@media (prefers-reduced-motion:reduce){
  :where(.oncyber-controls [data-oncyber-movement]){transition:none}
}
`;

export interface DeviceControls {
    /** Lobby yaw in radians. Manual camera drags take priority over the pad. */
    touchTurn(seconds: number, dragging?: boolean): number;
    dispose(): void;
    /** Builds the touch controls now, without waiting for a first touch. */
    showTouch(): void;
}

export function bindDeviceControls(
    sink: InputSink,
    input: DeviceInput,
    options: { root?: HTMLElement; deadZone?: number } = {}
): DeviceControls {
    const layout = touchLayout(input);
    const pads = gamepadMap(input);
    const active = () =>
        (sink.phase === undefined || sink.phase === "entered") &&
        !sink.inputPaused;
    // What each device last sent, so a still gamepad never overrides the keyboard.
    const sent = {
        touch: {} as Record<string, number>,
        gamepad: {} as Record<string, number>,
    };
    const log: Record<
        string,
        { device: string; value: number; count: number }
    > = Object.create(null);
    const send = (
        device: "touch" | "gamepad",
        values: Record<string, number>
    ) => {
        for (const [action, value] of Object.entries(values)) {
            // Not taking input: forget what was held, so a control still down
            // when input comes back is a new press.
            if (!active() && value !== 0) {
                sent[device][action] = 0;
                continue;
            }
            if ((sent[device][action] ?? 0) === value) continue;
            sent[device][action] = value;
            try {
                sink.action(action, value);
            } catch {
                continue;
            }
            log[action] = {
                device,
                value,
                count: (log[action]?.count ?? 0) + 1,
            };
        }
    };
    const release = (device: "touch" | "gamepad") =>
        send(
            device,
            Object.fromEntries(
                Object.keys(sent[device]).map((action) => [action, 0])
            )
        );

    // ---------------------------------------------------------------- touch
    let container: HTMLElement | undefined, style: HTMLStyleElement | undefined;
    let tilt = { strafe: 0, forward: 0 };
    const resetTouch: Array<() => void> = [];
    const cleanups: Array<() => void> = [];
    const on = (
        target: EventTarget,
        type: string,
        handler: (event: any) => void,
        opts?: AddEventListenerOptions
    ) => {
        target.addEventListener(type, handler, opts);
        cleanups.push(() => target.removeEventListener(type, handler, opts));
    };
    const showTouch = () => {
        if (container || (!layout.stick.length && !layout.buttons.length))
            return;
        style = document.createElement("style");
        style.textContent = STYLE;
        // First in <head>, so any rule of the game's wins.
        document.head.prepend(style);
        container = document.createElement("div");
        container.className = "oncyber-controls";
        container.setAttribute("data-oncyber-controls", "");
        // No compatibility mouse events, text selection or long-press menu.
        on(container, "touchstart", (event) => event.preventDefault(), {
            passive: false,
        });
        on(container, "contextmenu", (event) => event.preventDefault());

        if (layout.stick.length) {
            const zone = document.createElement("div"),
                base = document.createElement("div"),
                knob = document.createElement("div");
            zone.setAttribute(
                "data-oncyber-stick",
                layout.stick.map((part) => part.action).join(" ")
            );
            zone.setAttribute("data-hud", "control-stick");
            base.setAttribute("data-oncyber-stick-base", "");
            knob.setAttribute("data-oncyber-stick-knob", "");
            base.append(knob);
            zone.append(base);
            container.append(zone);
            let pointer: number | null = null;
            const move = (event: PointerEvent) => {
                const box = base.getBoundingClientRect();
                tilt = stickVector(
                    event.clientX - box.left - box.width / 2,
                    event.clientY - box.top - box.height / 2
                );
                const { strafe, forward } = tilt;
                knob.style.transform = `translate(${strafe * TOUCH.travel}px,${
                    forward * TOUCH.travel
                }px)`;
                // Lobby Y points down, manifest stick Y points up.
                send("touch", stickValues(layout.stick, strafe, -forward));
            };
            const reset = () => {
                pointer = null;
                tilt = { strafe: 0, forward: 0 };
                knob.style.transform = "";
                zone.removeAttribute("data-oncyber-down");
                send("touch", stickValues(layout.stick, 0, 0));
            };
            resetTouch.push(reset);
            const end = (event: PointerEvent) => {
                if (event.pointerId === pointer) reset();
            };
            on(zone, "pointerdown", (event: PointerEvent) => {
                if (pointer !== null || !active()) return;
                pointer = event.pointerId;
                zone.setAttribute("data-oncyber-down", "");
                try {
                    zone.setPointerCapture(event.pointerId);
                } catch {
                    /* already gone */
                }
                move(event);
            });
            on(zone, "pointermove", (event: PointerEvent) => {
                if (event.pointerId === pointer) move(event);
            });
            for (const type of [
                "pointerup",
                "pointercancel",
                "lostpointercapture",
            ])
                on(zone, type, end);
        }
        if (layout.buttons.length) {
            const group = document.createElement("div");
            group.setAttribute("data-oncyber-buttons", "");
            // A mixed row (e.g. Go, Jump, Run) keeps the original layout.
            let movementOnly = true;
            for (const { action, label } of layout.buttons) {
                const button = document.createElement("button");
                button.type = "button";
                button.tabIndex = -1;
                button.setAttribute("data-oncyber-action", action);
                button.setAttribute("data-hud", `control-${action}`);
                button.setAttribute("aria-label", label);
                button.textContent = label;
                // Preserve a game-specific caption like "Vault" on jump.
                if (
                    (action === "jump" || action === "run") &&
                    label.toLowerCase() === action
                )
                    button.setAttribute("data-oncyber-movement", action);
                else movementOnly = false;
                const held = new Set<number>();
                resetTouch.push(() => {
                    held.clear();
                    button.removeAttribute("data-oncyber-down");
                    send("touch", { [action]: 0 });
                });
                on(button, "pointerdown", (event: PointerEvent) => {
                    if (!active()) return;
                    held.add(event.pointerId);
                    button.setAttribute("data-oncyber-down", "");
                    try {
                        button.setPointerCapture(event.pointerId);
                    } catch {
                        /* already gone */
                    }
                    send("touch", { [action]: 1 });
                });
                const up = (event: PointerEvent) => {
                    if (!held.delete(event.pointerId) || held.size) return;
                    button.removeAttribute("data-oncyber-down");
                    send("touch", { [action]: 0 });
                };
                for (const type of [
                    "pointerup",
                    "pointercancel",
                    "lostpointercapture",
                ])
                    on(button, type, up);
                group.append(button);
            }
            if (movementOnly)
                group.setAttribute("data-oncyber-movement-row", "");
            container.append(group);
        }
        (options.root ?? document.body).append(container);
    };
    // Touch screens get the controls at once; anything else on its first touch.
    if (
        typeof matchMedia === "function" &&
        matchMedia("(pointer: coarse)").matches
    )
        showTouch();
    const firstTouch = (event: PointerEvent) => {
        if (event.pointerType === "touch") showTouch();
    };
    window.addEventListener("pointerdown", firstTouch, {
        capture: true,
        passive: true,
    });

    // -------------------------------------------------------------- gamepad
    let frame = 0,
        alive = true,
        padsAllowed =
            pads.length > 0 &&
            typeof navigator !== "undefined" &&
            "getGamepads" in navigator;
    const poll = () => {
        if (!alive || !padsAllowed) return;
        frame = requestAnimationFrame(poll);
        let list: ReadonlyArray<PadState | null>;
        // A frame without the gamepad permission throws; stop asking.
        try {
            list = navigator.getGamepads() as any;
        } catch {
            padsAllowed = false;
            return;
        }
        const merged: Record<string, number> = {};
        for (const pad of list) {
            if (!pad || (pad as any).connected === false) continue;
            for (const [action, value] of Object.entries(
                readGamepad(pads, pad, options.deadZone)
            ))
                if (
                    Math.abs(value) > Math.abs(merged[action] ?? 0) ||
                    !(action in merged)
                )
                    merged[action] = value;
        }
        // No pad connected: let go of anything a pad was holding.
        if (Object.keys(merged).length) send("gamepad", merged);
        else release("gamepad");
    };
    if (padsAllowed) frame = requestAnimationFrame(poll);

    const blur = () => {
        for (const reset of resetTouch) reset();
        sent.touch = {};
        sent.gamepad = {};
    };
    window.addEventListener("blur", blur);
    // For the check and for debugging: what the devices last sent.
    const debug = {
        log,
        layout,
        pads: pads.map((pad) => pad.action),
        reach: TOUCH.stickRadius,
        showTouch,
    };
    (window as any).__oncyberDevices = debug;
    return {
        showTouch,
        touchTurn(seconds, dragging = false) {
            return !dragging && active() && alive
                ? touchFollowTurn(tilt.strafe, tilt.forward, seconds)
                : 0;
        },
        dispose() {
            blur();
            alive = false;
            cancelAnimationFrame(frame);
            window.removeEventListener("pointerdown", firstTouch, {
                capture: true,
            });
            window.removeEventListener("blur", blur);
            for (const cleanup of cleanups.splice(0)) cleanup();
            container?.remove();
            style?.remove();
            container = style = undefined;
            if ((window as any).__oncyberDevices === debug)
                delete (window as any).__oncyberDevices;
        },
    };
}
