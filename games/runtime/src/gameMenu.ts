import { GAME_MESSAGE_PREFIX } from "./contract.ts";
import { pageOrigin } from "./pageOrigin.ts";

export type GameMenuItem = { id: string; label: string };

/** Offer game actions after the page handshake. Keep a local entry point
 * until the page confirms the complete list (old pages will never reply). */
export function connectGameMenu(options: {
    items: readonly GameMenuItem[];
    /** A page may offer one reply port for a requested photo. */
    onAction(id: string, reply?: MessagePort): void;
    onReady?(ids: string[]): void;
    window?: Window;
}) {
    const win = options.window ?? window;
    const origin = pageOrigin(win.location);
    const items = options.items.map(({ id, label }) => ({ id, label }));
    const ids = items.map(({ id }) => id);
    let active = false;
    let disposed = false;
    const post = (items: GameMenuItem[]) =>
        win.parent.postMessage(
            { type: GAME_MESSAGE_PREFIX + "menu", items },
            origin
        );
    const receive = (event: MessageEvent) => {
        if (disposed || event.source !== win.parent || event.origin !== origin)
            return;
        const data = event.data;
        if (data?.type === GAME_MESSAGE_PREFIX + "menu-ready") {
            if (
                active ||
                !Array.isArray(data.ids) ||
                data.ids.length !== ids.length ||
                !ids.every((id, i) => id === data.ids[i])
            )
                return;
            active = true;
            options.onReady?.([...ids]);
        } else if (
            active &&
            data?.type === GAME_MESSAGE_PREFIX + "menu-action" &&
            ids.includes(data.id)
        )
            options.onAction(data.id, event.ports?.[0]);
    };
    if (win.parent !== win) {
        win.addEventListener("message", receive);
        post(items);
    }
    return {
        dispose() {
            if (disposed || win.parent === win) return;
            disposed = true;
            win.removeEventListener("message", receive);
            post([]);
        },
    };
}
