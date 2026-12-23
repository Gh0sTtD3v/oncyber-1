/** @jest-environment jsdom */
import { pressedPanelLayer } from "./panelLayers";

function page(html: string) {
    document.body.innerHTML = html;
    return (id: string) => document.getElementById(id);
}

test("a press in a dropdown, colour picker or dialog is on the panel's own layer", () => {
    const el = page(`
        <canvas id="world"></canvas>
        <div class="m-dropdown"><div><span id="swatch"></span></div></div>
        <div role="dialog" aria-modal="true"><button id="confirm">Yes</button></div>
        <ul role="listbox"><li id="option">Polygon</li></ul>
    `);
    expect(pressedPanelLayer(el("swatch"))).toBe(true);
    expect(pressedPanelLayer(el("confirm"))).toBe(true);
    expect(pressedPanelLayer(el("option"))).toBe(true);
});

test("a press on the world or with no target is not", () => {
    const el = page(`<canvas id="world"></canvas>`);
    expect(pressedPanelLayer(el("world"))).toBe(false);
    expect(pressedPanelLayer(null)).toBe(false);
    expect(pressedPanelLayer(document)).toBe(false);
});
