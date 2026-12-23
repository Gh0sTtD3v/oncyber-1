/**
 * What a tool panel opens over the page: dropdown menus, colour pickers and
 * dialogs. They are drawn outside the panel but belong to it, so a press on
 * one is not a press away from the panel.
 */
const PANEL_LAYERS =
    '.m-dropdown, [aria-modal="true"], [role="dialog"], [role="menu"], [role="listbox"]';

/** Whether a press landed on a menu or dialog and not on the world. */
export function pressedPanelLayer(target: EventTarget | null) {
    return !!(target as Element | null)?.closest?.(PANEL_LAYERS);
}
